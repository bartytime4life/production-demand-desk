const Ops = (() => {
  const supplierDrive=(data,name)=>data?.supplierAccess?.find(e=>e.name===name)?.drive??"OneDrive";
  const schedule = typeof require === "function" ? require("./plan.js") : plan;
  const clockFor = typeof require === "function" ? require("./time.js") : deskClock;
  function instant(value){
    check(typeof value==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(value)&&
      Number.isFinite(Date.parse(value)),"Supply an ISO timestamp with UTC offset.");
    return Date.parse(value);
  }
  function applyDelivery(po,event,c){
    const {source,reference,eventId,status}=event;
    check(["carrier","supplier"].includes(source)&&po.tracking?.[source]===label(reference),"Shipment reference does not match PO");
    check((po.connectors?.[source]?.provider??"feed")===(event.provider??"feed"),"Shipment connector changed");
    if(event.provider==="sheets")check(po.connectors[source].sheet===event.sheet,"Sheet changed");
    label(eventId);
    check(["scheduled","in_transit","out_for_delivery","delayed","exception","delivered"].includes(status),"Unknown delivery status");
    const at=instant(event.observedAt);
    const history=po.updates??=[];
    if(history.some(u=>u.source===source&&u.eventId===eventId)||at<=(po.lastUpdate??-Infinity)||
       po.cancelled||po.received===po.qty||po.shippingStatus==="delivered")return false;
    const before=po.arrivalMinute??clockFor(c).base(po.due);
    const eta=status==="delivered"?at:event.eta?instant(event.eta):null;
    if(eta!==null){
      const minute=Math.ceil(eta/60000);
      const {week}=clockFor(c).locate(minute);
      check(week>=po.placed,"Delivery precedes order placement");
      po.arrivalMinute=minute;
      po.arrivalZone="UTC";
      po.due=week;
      po.pendingETA=false;
    }else if(["delayed","exception"].includes(status))po.pendingETA=true;
    po.lastUpdate=at;
    po.shippingStatus=status;
    history.push({source,reference,eventId,status,at,provider:event.provider??"feed",before,after:po.pendingETA?null:po.arrivalMinute??before});
    if(history.length>100)history.shift();
    return true;
  }
  function setArrival(po,a,c){
    if(!a.arrival)return;
    const zone=a.arrivalZone||c.timeZone||"UTC";
    const t=clockFor({weekStart:c.weekStart,timeZone:zone}).arrival(a.arrival,a.fold);
    po.arrivalMinute=t;
    po.arrivalZone=zone;
    po.due=clockFor(c).locate(t).week;
    check(po.due>=po.placed&&po.due<=c.horizon,"Arrival must be within the desk horizon and no earlier than placement week.");
  }
  // Legacy records are upgraded on read and persisted on the next successful write.
  function normalize(config){
    if(config.products)return config;
    const {unit,stocked,strategy,approved,forecast,...desk}=config;
    return {...desk,horizon:forecast.length,products:[{name:desk.items[0].name,unit,stocked,strategy,approved,forecast}]};
  }
  function resize(c,horizon){
    num(horizon,1,520);
    return {...structuredClone(c),horizon,observed:Math.min(c.observed,horizon),products:c.products.map(p=>{
      check(!p.forecast.slice(horizon).some(Boolean),"Clear later forecasts before shortening the horizon.");
      return {...p,forecast:Array.from({length:horizon},(_,i)=>p.forecast[i]??0)};
    })};
  }
  function uses(c,name,target){
    const pending=[name], seen=new Set();
    while(pending.length){
      const next=pending.pop();
      if(next===target)return true;
      if(seen.has(next))continue;
      seen.add(next);
      pending.push(...Object.keys(c.items.find(i=>i.name===next).parts??{}));
    }
    return false;
  }
  // Every item reached from these through the bills of materials, themselves included.
  function reach(items,names){
    const index=new Map(items.map(i=>[i.name,i])),found=new Set(names);
    for(const name of found)for(const part of Object.keys(index.get(name)?.parts??{}))found.add(part);
    return found;
  }
  // Items that no product uses any more. They stay for their stock or history, outside the plan.
  function spares(c){
    const used=reach(c.items,c.products.map(p=>p.name));
    return new Set(c.items.map(i=>i.name).filter(name=>!used.has(name)));
  }
  // A shared component can still be made or bought for another approved product.
  function approvedFor(c,name){
    return c.products.some(p=>(p.strategy!=="ETO"||p.approved)&&uses(c,p.name,name));
  }
  function inUse(c,name){
    check(!spares(c).has(name),name+" is not used by any product. Add it to a bill of materials in Settings first.");
  }
  function needed(c,name){
    inUse(c,name);
    check(approvedFor(c,name),"Engineering approval pending");
  }
  // An item with any of these keeps its name and stays on the desk. Orders in Purchasing Manager
  // count toward the desk's budget. Stock there is not the desk's to lose.
  function recorded(d,name){
    return [d.moves,d.purchases,d.sales,d.locks??[]].some(list=>list.some(r=>r.item===name))||
      !!linked(d,d.config.items.find(i=>i.name===name))?.orders.length;
  }
  function renameItem(c,from,to){
    const name=v=>v===from?to:v;
    return {...c,products:c.products.map(p=>({...p,name:name(p.name)})),
      items:c.items.map(i=>({...i,name:name(i.name),...i.parts&&{parts:Object.fromEntries(Object.entries(i.parts).map(([k,n])=>[name(k),n]))}})),
      ...c.calendars&&{calendars:c.calendars.map(v=>v.transitions?{...v,transitions:v.transitions.map(t=>({...t,from:name(t.from),to:name(t.to)}))}:v)}};
  }
  // Removing an item also removes the parts that only it used, except those with anything recorded.
  function removeItem(d,gone){
    const c=d.config,products=c.products.filter(p=>p.name!==gone);
    check(products.length,"Keep at least one product. Rename this one, or add its replacement first.");
    const items=c.items.filter(i=>i.name!==gone).map(i=>i.parts?{...i,parts:Object.fromEntries(Object.entries(i.parts).filter(([k])=>k!==gone))}:i);
    check(!recorded(d,gone),gone+" has stock, orders or sales recorded, so it stays on the desk.");
    const under=reach(c.items,[gone]),before=spares(c);
    const names=reach(items,[...products.map(p=>p.name),
      ...items.map(i=>i.name).filter(name=>recorded(d,name)||before.has(name)&&!under.has(name))]);
    const kept=items.filter(i=>names.has(i.name));
    return {...c,products,items:kept,
      ...c.calendars&&{calendars:c.calendars.map(v=>v.transitions?{...v,transitions:v.transitions.filter(t=>names.has(t.from)&&names.has(t.to))}:v)}};
  }
  const sum = xs => xs.reduce((a,b)=>a+b,0);
  function check(ok,msg){ if(!ok) throw Error(msg); }
  function num(n,min=0,max=1e9){
    check(Number.isSafeInteger(n)&&n>=min&&n<=max,"Expected an integer from "+min+" to "+max);
    return n;
  }
  function label(s){
    check(typeof s==="string"&&s.trim()===s&&s.length>0&&s.length<=120,"Enter a name or ID without surrounding spaces.");
    return s;
  }
  function create(config){
    const d={config:structuredClone(normalize(config)),locations:["Main"],moves:[],suppliers:[],purchases:[],sales:[]};
    const [loose]=spares(d.config);
    check(loose===undefined,"Connect every item to a finished product. Nothing uses "+loose+".");
    return number(d,analyze(d));
  }
  // Purchase orders in these states are on their way. Earlier states still need approval.
  const inbound=["issued","in_transit","partially_received"];
  // What Purchasing Manager holds for a purchased item, when this desk is connected and the
  // item IDs match. Its stock and orders then replace the desk's own for that item.
  function linked(d,item){
    return item&&!item.center&&d.shared&&Object.hasOwn(d.shared.items,item.id)?d.shared.items[item.id]:null;
  }
  // Ledger sets the budget chosen from it. Purchasing Manager sets the cost of its items, and an item
  // it has not priced yet keeps the desk's cost.
  function price(d){
    for(const i of d.config.items){
      const cost=linked(d,i)?.cost;
      if(cost)i.cost=cost;
    }
    if(d.ledgerBudget)d.config.budget=d.ledgerBudget.amount;
  }
  // Permanent IDs shared with Purchasing Manager and Ledger, as set out in
  // docs/alignment/ids.json. A number is never reused, even after a cancellation.
  function number(d,x){
    d.counters??={DS:0,MR:0};
    const issue=prefix=>prefix+"-"+String(++d.counters[prefix]).padStart(4,"0");
    const items=d.config.items,used=new Set();
    for(const i of items)if(i.id!==undefined){
      check(typeof i.id==="string"&&/^[A-Z0-9_-]{1,20}$/.test(i.id),"Item IDs use 1 to 20 capital letters, numbers, hyphens or underscores.");
      check(!used.has(i.id),"Item ID "+i.id+" is already used.");
      used.add(i.id);
    }
    for(const i of items)if(i.id===undefined){
      const stem=i.name.normalize("NFKD").replace(/\p{M}/gu,"").toUpperCase().replace(/[^A-Z0-9_]+/g,"-").slice(0,20).replace(/^-+|-+$/g,"")||"ITEM";
      let id=stem;
      for(let n=2;used.has(id);n++)id=stem.slice(0,19-String(n).length)+"-"+n;
      used.add(i.id=id);
    }
    // One demand signal per sale, and one per product and week of forecast.
    for(const s of d.sales)s.signal??=issue("DS");
    const key=(item,week)=>JSON.stringify([item,week]);
    d.forecastSignals??=[];
    const known=new Set(d.forecastSignals.map(f=>key(f.item,f.week)));
    for(const p of d.config.products)p.forecast.forEach((qty,i)=>{
      if(qty&&!known.has(key(p.name,i+1)))d.forecastSignals.push({id:issue("DS"),item:p.name,week:i+1});
    });
    // One material requirement per purchased item and need week. The plan is rebuilt
    // on every change, so a need that returns to the same week keeps its number.
    d.requirements??=[];
    const rows=new Map(x.result.rows.filter(r=>!r.make).map(r=>[key(r.name,r.week),r]));
    const blocked=new Map(),carried=new Map(),loose=spares(d.config);
    for(const m of d.requirements){
      const k=key(m.item,m.week),r=rows.get(k);
      if(r?.net){
        Object.assign(m,{qty:r.net,release:r.release,status:"open"});
        rows.delete(k);
      }else if(m.status==="open"&&r?.end<0){
        blocked.set(k,m);
      }else if(m.status==="open"){
        // Stock and open purchase orders now meet the need, or the need itself is gone.
        m.status=r?.qty||!loose.has(m.item)&&items.find(i=>i.name===m.item)?.safety?"covered":"cancelled";
      }
    }
    for(const [k,r] of rows){
      if(r.net)d.requirements.push({id:issue("MR"),item:r.name,week:r.week,release:r.release,qty:r.net,status:"open"});
      // Tracking or firm supply can leave a deficit without a proposal.
      // Cap existing requests in week order. The closing balance includes
      // earlier deficits, so subtract units already requested for them.
      const m=blocked.get(k);
      if(!m)continue;
      const prior=carried.get(r.name)??0,safety=items.find(i=>i.name===r.name).safety??0;
      const qty=Math.min(m.qty,safety-r.end-prior);
      if(qty>0){
        m.qty=qty;
        carried.set(r.name,prior+qty);
      }else m.status=r.qty||safety?"covered":"cancelled";
    }
    return d;
  }
  // Give a desk saved before IDs existed its numbers. Returns the same object when
  // there is nothing to add. After a restore, counters continue from the replaced
  // desk so numbers issued since the backup are not handed out again.
  function upgrade(saved,counters){
    const behind=Object.entries(counters??{}).some(([k,n])=>n>(saved.counters?.[k]??0));
    if(saved.counters&&!behind)return saved;
    const d=structuredClone(saved);
    d.config=normalize(d.config);
    d.counters??={DS:0,MR:0};
    for(const [k,n] of Object.entries(counters??{}))d.counters[k]=Math.max(n,d.counters[k]??0);
    return number(d,analyze(d));
  }
  // Earlier versions could count both a locked build and its full ATO
  // forecast. Reconcile stored requirements on open or restore, before
  // publishing, without changing the revision of a desk already in sync.
  function openDesk(saved,counters){
    const d=upgrade(saved,counters);
    if(d!==saved||!d.locks?.some(l=>d.config.products?.some(p=>
      p.strategy==="ATO"&&p.name===l.item&&p.forecast[l.finish-1])))return d;
    const next=number(structuredClone(d),analyze(d));
    return JSON.stringify(next.requirements)===JSON.stringify(d.requirements)?d:next;
  }
  // The ordered quantity is kept for receipt matching. Every total uses this.
  const saleUnits=s=>s.qty-(s.cancelled??0);
  // One row per original shipment line on a customer return. A different
  // arrival may return more units from the same line later.
  function validReturnLines(lines){
    return Array.isArray(lines)&&lines.length>0&&["line","po_line"].every(key=>
      lines.every(l=>Number.isSafeInteger(l?.[key])&&l[key]>0)&&new Set(lines.map(l=>l[key])).size===lines.length);
  }
  // Older desks kept the sale and quantity, but no link from a return to a
  // shipment. Even a matching total can hide a later replacement.
  const unassigned=(s,l)=>l.line==null&&s.changes?.some(e=>e.type==="returnSale"&&e.shipment===undefined);
  const stillOut=l=>(l.manual??l.qty)-(l.returned??0);
  function unmatchedReturns(d,ship,source){
    let left=source.returned??0;
    for(const r of d.returns??[])if(r.shipment===ship.id)for(const l of r.lines){
      if(l.signal!==source.signal)continue;
      if(l.line==null)return 0; // An older acknowledgement has no line number.
      if(l.line===source.line)left-=l.manual??l.qty;
    }
    return Math.max(0,left);
  }
  // Earlier versions saved shipment lines in file order. Restore the number
  // only when the file agrees with the saved sale and quantity.
  function shipmentLine(ship,s,line,original){
    const source=ship.lines.find(l=>l.line===line);
    if(source||!original)return source;
    const index=original.findIndex(l=>l.line===line),saved=ship.lines[index],sent=original[index];
    if(!saved||saved.line!=null||saved.signal!==s.signal||sent.demand_signal!==s.signal||saved.qty!==sent.qty)return;
    check(!unassigned(s,saved),"Check earlier returns by hand before recording this shipment line.");
    return Object.assign(saved,{line,item:sent.item});
  }
  function returnSources(d,s){
    const sources=[];
    let manual=s.filled,review=false;
    for(const ship of d.shipments??[])for(const l of ship.lines){
      if(l.signal!==s.signal||!stillOut(l))continue;
      if(unassigned(s,l)){review=true;continue}
      const qty=stillOut(l);
      sources.push({shipment:ship.id,line:l.line??null,qty});
      manual-=qty;
    }
    if(manual>0)sources.push({shipment:null,line:null,qty:manual,review});
    return sources;
  }
  function takeReturn(d,s,qty,shipment,line){
    const sources=returnSources(d,s);
    if(shipment===undefined)check(sources.length===1,"Choose which fulfillment these units came from.");
    const from=shipment===undefined?sources[0]:sources.find(v=>v.shipment===shipment&&v.line===(line??null));
    check(from,"Check the shipment and line. There are no matching units left on "+s.signal+".");
    check(qty<=from.qty,"Only "+from.qty+" of "+qty+" are still out on this fulfillment.");
    if(from.shipment){
      const ship=d.shipments.find(v=>v.id===from.shipment);
      const matches=ship.lines.filter(l=>l.signal===s.signal&&(l.line??null)===from.line);
      check(matches.length===1,"Review the original shipment lines before returning these units.");
      const l=matches[0];
      l.returned=(l.returned??0)+qty;
    }
    s.filled-=qty;
    return {shipment:from.shipment,line:from.line};
  }
  // Who a sale is for. Shipping & Receiving groups sales with the same customer and order.
  function buyer(s,a){
    const text=(v,max)=>{
      check(v===undefined||v===null||(typeof v==="string"&&v.trim().length<=max),"Use up to "+max+" characters.");
      return v?.trim()||undefined;
    };
    const customer=text(a.customer,14);
    check(!customer||/^CUS-\d{4,9}$/.test(customer),"Choose a customer from Ledger.");
    const next={customer,shipTo:text(a.shipTo,300),orderReference:text(a.orderReference,60)};
    for(const [k,v] of Object.entries(next))if(v)s[k]=v;else delete s[k];
  }
  // The reference the Sales app gives an order, such as SO-1001-78080cec. Sales, Shipping & Receiving
  // and Operations all find the order by it. Null for sales that came from anywhere else.
  const salesOrder=s=>s.source==="Sales"&&/^SO-\d{4,9}-[0-9a-f]{8}$/.test(s.orderReference??"")?s.orderReference:null;
  // Sales numbers its lines with a long key, so show the order number people know instead.
  function receiptName(s){
    const line=salesOrder(s)&&/-(\d+)$/.exec(s.id)?.[1];
    return line?s.orderReference.slice(0,-9)+" line "+line:s.id;
  }
  function balance(d,item,location){
    return sum(d.moves.filter(m=>m.item===item&&(!location||m.location===location)).map(m=>m.qty));
  }
  // Only stock already at this location can be issued. Purchasing Manager's
  // balances are advisory because its parts are issued outside the desk.
  function buildPreview(d,{item:name,location,qty}){
    const c=normalize(d.config),items=new Map(c.items.map(i=>[i.name,i])),item=items.get(name);
    check(item?.center,"Choose a made item");
    check(c.products.find(p=>p.name===name)?.stocked!==false,name+" is not kept in stock.");
    check(d.locations.includes(location),"Unknown location");
    num(qty,1);
    const parts=new Map();
    for(const [part,per] of Object.entries(item.parts??{})){
      const shared=linked(d,items.get(part));
      const needed=num(qty*per,1,shared?Number.MAX_SAFE_INTEGER:1e9);
      parts.set(part,{name:part,per,needed,shared:!!shared,available:shared?.stock??0,elsewhere:0});
    }
    for(const m of d.moves){
      const p=parts.get(m.item);
      if(p&&!p.shared)p[m.location===location?"available":"elsewhere"]+=m.qty;
    }
    let localLimit=null;
    for(const p of parts.values()){
      p.short=Math.max(0,p.needed-p.available);
      if(!p.shared)localLimit=Math.min(localLimit??Infinity,Math.floor(p.available/p.per));
    }
    const spare=spares(c).has(name);
    return {...spare&&{spare},hold:!spare&&!approvedFor(c,name),localLimit,parts:[...parts.values()]};
  }
  function change(original,a){
    const d=structuredClone(upgrade(original)), c=d.config=normalize(d.config);
    const item=c.items.find(i=>i.name===a.item);
    const week=n=>num(n,1,c.horizon);
    const own=name=>check(!linked(d,c.items.find(i=>i.name===name)),
      name+" is kept in Purchasing Manager. Record its stock and orders there.");
    function move(name,qty,location,reason){
      check(d.locations.includes(location),"Unknown location");
      check(balance(d,name,location)+qty>=0,"Insufficient stock of "+name+" at "+location+". It has "+balance(d,name,location)+".");
      d.moves.push({item:name,qty,location,reason,time:new Date().toISOString()});
    }
    switch(a.type){
      case "lock":{
        check(item?.center,"Choose a made item");
        inUse(c,item.name);
        const shift=c.calendars?.find(v=>v.center===item.center)?.shifts?.find(v=>v.name===a.shift);
        (d.locks??=[]).push({id:label(a.id),item:item.name,center:item.center,shift:label(a.shift),
          start:week(a.start),finish:a.start+item.lead,qty:num(a.qty,1),at:a.at||undefined,
          pinnedDay:a.at&&shift?.start?shift.day+Number(a.at<shift.start):undefined});
        break;
      }
      case "unlock":{
        check(d.locks?.some(l=>l.id===a.id),"Unknown production order");
        d.locks=d.locks.filter(l=>l.id!==a.id);
        break;
      }
      case "config":{
        const next=structuredClone(normalize(a.config));
        check(!c.weekStart||next.weekStart,"Keep the Week 1 Monday. Shared dates depend on it.");
        for(const i of next.items)i.id??=c.items.find(j=>j.name===i.name)?.id;
        if(d.sales.length||d.moves.length||d.purchases.length||d.shared){
          const used=name=>recorded(d,name);
          check(c.currency===next.currency&&
            c.items.every(i=>!used(i.name)||next.items.some(j=>i.name===j.name&&!!i.center===!!j.center))&&
            c.products.every(p=>!used(p.name)||next.products.some(q=>p.name===q.name&&p.unit===q.unit&&p.stocked===q.stocked)),
            "Preserve recorded products, items, units, fulfillment type and currency.");
        }
        // A part can leave its last bill of materials once something is recorded for it. Its own parts stay with it.
        const before=spares(c),loose=spares(next);
        const kept=reach(next.items,[...loose].filter(name=>before.has(name)||c.items.some(i=>i.name===name)&&recorded(d,name)));
        for(const name of loose)check(kept.has(name),"Connect every item to a finished product. Nothing uses "+name+
          ". To take it off the desk, use Remove under Item policies.");
        const lock=d.locks?.find(l=>loose.has(l.item));
        check(!lock,"Unlock "+lock?.id+" before taking "+lock?.item+" off its last bill of materials.");
        if(next.horizon<c.horizon)resize(c,next.horizon);
        for(const po of d.purchases)if(po.arrivalMinute!=null){
          po.due=clockFor(next).locate(po.arrivalMinute).week;
          check(po.due>=po.placed,"The new calendar puts a delivery before its placement week.");
        }
        d.config=next;
        break;
      }
      case "week":
        c.currentWeek=week(a.week);
        break;
      case "purchasing":
        if(!a.shared){
          check(d.shared,"This desk does not use Purchasing Manager.");
          delete d.shared;
          break;
        }
        check(c.weekStart,"Set the Week 1 Monday in Settings first.");
        if(JSON.stringify(d.shared)===JSON.stringify(a.shared))return original;
        d.shared=structuredClone(a.shared);
        break;
      case "budget":
        if(!a.budget){
          check(d.ledgerBudget,"This desk does not use a budget from Ledger.");
          delete d.ledgerBudget;
          break;
        }
        if(JSON.stringify(d.ledgerBudget)===JSON.stringify(a.budget))return original;
        d.ledgerBudget=structuredClone(a.budget);
        break;
      case "location":
        check(!d.locations.includes(label(a.name)),"Location already exists");
        d.locations.push(a.name); break;
      case "adjust": case "transfer":{
        check(item,"Unknown item");
        own(item.name);
        const qty=num(a.qty,1);
        if(a.type==="transfer"){
          check(a.location!==a.to,"Choose different locations");
          move(a.item,-qty,a.location,"To "+a.to);
          move(a.item,qty,a.to,"From "+a.location);
        }else{
          check(["in","out"].includes(a.direction),"Select in or out");
          move(a.item,a.direction==="in"?qty:-qty,a.location,label(a.reason));
        }
        break;
      }
      // Finished output goes in and its parts come out together, or nothing is posted.
      case "build":{
        const {parts}=buildPreview(d,a);
        needed(c,item.name);
        const reason="Built "+a.qty+" "+item.name;
        for(const p of parts)if(!p.shared)move(p.name,-p.needed,a.location,reason);
        move(item.name,a.qty,a.location,reason);
        break;
      }
      case "supplier": case "supplierAccess":{
        const name=label(a.name);
        if(a.type==="supplier"){
          check(!d.suppliers.includes(name),"Supplier already exists");
          d.suppliers.push(name);
        }else check(d.suppliers.includes(name),"Unknown supplier");
        const drive=a.drive===undefined?supplierDrive(d,name):a.drive;
        check(["OneDrive","Google Drive"].includes(drive),"Choose OneDrive or Google Drive");
        const roster=a.editors===undefined&&a.type==="supplier"?[]:a.editors;
        if(a.type==="supplier"&&!a.editors&&drive==="OneDrive")break;
        check(Array.isArray(roster)&&roster.length<=50,"Use up to 50 editor addresses");
        const editors=roster.map(value=>{
          const email=typeof value==="string"?value.trim().toLowerCase():"";
          check(email.length<=254&&/^[a-z0-9_+'%-]+(?:\.[a-z0-9_+'%-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(email),"Enter valid email addresses separated by commas");
          return email;
        });
        check(new Set(editors).size===editors.length,"Remove duplicate email addresses");
        d.supplierAccess=(d.supplierAccess??[]).filter(e=>e.name!==name);
        d.supplierAccess.push({name,editors,drive});
        break;
      }
      case "tracking":{
        const po=d.purchases.find(p=>p.id===a.id);
        check(po&&!po.cancelled&&po.received<po.qty,"Choose an open purchase order.");
        check(c.weekStart,"Set a planning Monday and time zone in Settings first.");
        if(!a.remove)own(po.item);
        const source=a.source;
        check(["supplier","carrier"].includes(source),"Choose a feed type.");
        if(!po.tracking)po.tracking={};
        po.connectors??={};
        if(a.remove){
          delete po.tracking[source];
          delete po.connectors[source];
        }
        else {
          const ref=label(a.reference);
          const provider=a.provider??"feed";
          check((source==="carrier"?["feed","dhl"]:["feed","sheets","csv"]).includes(provider),"Unknown tracking connector");
          const connection={provider};
          if(provider==="sheets"){
            const id=String(a.sheet??"").trim();
            connection.sheet=id.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/)?.[1]??id;
            check(/^[\w-]{10,160}$/.test(connection.sheet),"Enter a Google Sheets spreadsheet URL or ID.");
          }
          po.connectors[source]=connection;
          if(po.tracking[source]!==ref&&po.shippingStatus==="delivered"){
            po.shippingStatus="scheduled";
            po.pendingETA=true;
          }
          po.tracking[source]=ref;
        }
        break;
      }
      case "delivery":{
        const po=d.purchases.find(p=>p.id===a.id);
        check(po,"Unknown purchase order");
        if(!applyDelivery(po,a,c))return original;
        break;
      }
      case "arrival":{
        const po=d.purchases.find(p=>p.id===a.id);
        check(po&&!po.cancelled&&po.received<po.qty&&a.arrival,"Choose an open order and delivery time.");
        own(po.item);
        setArrival(po,a,c);
        po.pendingETA=false;
        if(po.tracking)po.lastUpdate=Date.now();
        break;
      }
      case "purchase":
        const vendor=d.shared?.vendors?.some(v=>v.name===a.supplier);
        check(item&&!item.center&&(vendor||d.suppliers.includes(a.supplier)),"Choose a purchased item and supplier");
        own(item.name);
        week(a.placed);
        if(!a.arrival)check(a.placed<=week(a.due),"Delivery cannot precede placement");
        needed(c,item.name);
        // A vendor from Purchasing Manager joins the desk's suppliers with its first order.
        if(!d.suppliers.includes(a.supplier))d.suppliers.push(label(a.supplier));
        d.purchases.push({id:d.purchases.length+1,item:a.item,supplier:a.supplier,placed:a.placed,due:a.due,
          qty:num(a.qty,1),price:num(a.price),received:0,cancelled:false});
        setArrival(d.purchases.at(-1),a,c);
        if(a.supplierReference){
          check(c.weekStart,"Set a planning Monday and time zone in Settings first.");
          const ref=label(a.supplierReference);
          Object.assign(d.purchases.at(-1),{tracking:{supplier:ref},connectors:{supplier:{provider:"csv"}}});
        }
        break;
      case "cancel": case "receive":{
        const po=d.purchases.find(p=>p.id===a.id);
        check(po&&!po.cancelled&&po.received<po.qty,"No open order");
        if(a.type==="cancel") po.cancelled=true;
        else{
          own(po.item);
          po.received+=num(a.qty,1,po.qty-po.received);
          move(po.item,a.qty,a.location,"PO "+po.id);
        }
        break;
      }
      case "sale":{
        const sale={source:label(a.source),id:label(a.id),item:label(a.item),week:num(a.date===undefined?a.week:clockFor(c).weekOf(a.date),1),qty:num(a.qty,1),price:num(a.price)};
        if(a.date!==undefined)sale.date=a.date;
        const old=d.sales.find(s=>s.source===sale.source&&s.id===sale.id);
        if(old){
          // A register may resend a receipt after it was corrected here.
          const booked={...old,...old.booked};
          // Moving the planning calendar renumbers weeks but not dates.
          check(Object.keys(sale).every(k=>booked[k]===sale[k]||(k==="week"&&sale.date&&booked.date===sale.date)||
            (k==="date"&&!booked.date)),"Conflicting sale ID");
          return original;
        }
        // Only new sales must fit today's horizon and catalog.
        week(sale.week);
        check(c.products.some(p=>p.name===sale.item),"Sale must match a finished product");
        d.sales.push({...sale,filled:0});
        buyer(d.sales.at(-1),a);
        break;
      }
      case "saleBuyer":{
        const s=d.sales.find(s=>s.id===a.id&&s.source===a.source);
        check(s,"Unknown sale");
        const {customer,orderReference:reference}=s,order=salesOrder(s);
        check(!order||a.orderReference===undefined||a.orderReference===order,
          "Keep the customer order "+order+". Sales and Shipping & Receiving find the order by it.");
        buyer(s,order?{...a,orderReference:order}:a);
        // Shipping & Receiving packs the lines of one order together, for one customer and address.
        if(reference&&s.orderReference===reference)for(const l of d.sales)
          if(l!==s&&l.customer===customer&&l.orderReference===reference&&l.filled<saleUnits(l))
            buyer(l,{customer:s.customer,shipTo:s.shipTo,orderReference:reference});
        break;
      }
      // Something Shipping & Receiving sent. It is counted once, and undone if it is cancelled there.
      case "shipment":{
        const {id,status,lines}=a.shipment,known=d.shipments?.find(s=>s.id===id);
        if(status==="cancelled"){
          if(!known)return original;
          const pending=d.returns?.find(r=>r.shipment===id&&r.lines.some(l=>l.qty));
          check(!pending,"Settle return "+pending?.id+" before cancelling this shipment.");
          if(!a.recorded)for(const l of known.lines)if(l.qty){
            const s=d.sales.find(s=>s.signal===l.signal),qty=stillOut(l);
            if(!qty)continue;
            check(s&&!unassigned(s,l)&&qty<=s.filled,"Check earlier returns on "+l.signal+" and correct stock and fulfillment by hand.");
            s.filled-=qty;
            if(l.location)move(s.item,qty,l.location,id+" cancelled");
          }
          d.shipments=d.shipments.filter(s=>s!==known);
          break;
        }
        check(["shipped","delivered"].includes(status),"This has not left yet.");
        if(known){
          if(!known.lines.some(Ops.unverifiedShipmentLine))return original;
          check(!a.automatic,"Earlier confirmation has no matching fulfillment. Check the sale before counting the unmatched units.");
          check(known.lines.length===lines.length,"The shipment has changed. Review the original lines.");
        }
        const manualLeft=new Map();
        const counted=lines.map(l=>{
          const s=d.sales.find(s=>s.signal===l.demand_signal);
          check(s,l.demand_signal+" is not a sale on this desk.");
          const source={signal:s.signal,line:num(l.line,1),item:l.item};
          num(l.qty,1);
          if(known){
            const old=known.lines.find(v=>v.line===l.line);
            check(old?.signal===s.signal&&old.item===l.item,"The shipment has changed. Review the original lines.");
            if(!Ops.unverifiedShipmentLine(old)){
              check((old.manual??old.qty)===l.qty,"The shipment quantity has changed.");
              return old;
            }
          }
          check(l.item===c.items.find(i=>i.name===s.item).id,s.signal+" is now for another product.");
          if((a.automatic||a.recorded)&&!manualLeft.has(s)){
            const separate=returnSources(d,s).find(v=>!v.shipment);
            check(!a.automatic||!separate,s.signal+" has "+separate?.qty+" units fulfilled separately. Count this shipment only if it is additional.");
            manualLeft.set(s,separate?.review?0:separate?.qty??0);
          }
          // Fulfill already moved these units. Link only available manual units
          // for returns. Cancelling this acknowledgement never moves stock.
          if(a.recorded){
            const available=manualLeft.get(s);
            check(l.qty<=available,"Only "+available+" of "+l.qty+" units on "+s.signal+" match an unlinked manual fulfillment.");
            manualLeft.set(s,available-l.qty);
            return {...source,qty:0,manual:l.qty};
          }
          check(l.qty<=saleUnits(s)-s.filled,"Only "+(saleUnits(s)-s.filled)+" of "+l.qty+" are still open on "+s.signal+".");
          s.filled+=l.qty;
          if(!c.products.find(p=>p.name===s.item).stocked)return {...source,qty:l.qty};
          const from=a.location?[a.location]:d.locations.filter(p=>balance(d,s.item,p)>=l.qty);
          check(from.length,"No location holds "+l.qty+" of "+s.item+".");
          check(from.length===1,"Choose where "+s.item+" was taken from.");
          move(s.item,-l.qty,from[0],id);
          return {...source,qty:l.qty,location:from[0]};
        });
        if(known)known.lines=counted;
        else (d.shipments??=[]).push({id,lines:counted});
        break;
      }
      // Units a customer sent back through Shipping & Receiving. A person says whether they are refunded or still owed.
      case "return":{
        const {id,status,lines,shipment}=a.arrival,known=d.returns?.find(r=>r.id===id);
        if(status==="cancelled"){
          if(!known)return original;
          // When recorded is set, someone corrects the sale and stock by hand.
          if(!a.recorded)for(const l of known.lines)if(l.qty){
            const s=d.sales.find(s=>s.signal===l.signal);
            const source=d.shipments?.find(v=>v.id===known.shipment)?.lines.find(v=>v.line===l.line&&v.signal===l.signal);
            check(source&&source.returned>=l.qty&&source.item===c.items.find(i=>i.name===s?.item)?.id,
              "Check the original shipment and product. Correct this return by hand.");
            const open=saleUnits(s)-s.filled+(l.refund?l.qty:0);
            check(l.qty<=open,"Its units on "+s.signal+" were shipped again.");
            source.returned-=l.qty;
            s.filled+=l.qty;
            if(l.refund)s.cancelled-=l.qty;
            if(l.location)move(s.item,-l.stocked,l.location,id+" cancelled");
            (s.changes??=[]).push({type:"returnCancelled",time:new Date().toISOString(),reason:id+" was cancelled in Shipping & Receiving",qty:l.qty,shipment:known.shipment,line:l.line});
          }
          d.returns=d.returns.filter(r=>r!==known);
          break;
        }
        check(status==="recorded","This return is not valid.");
        if(known)return original;
        check(validReturnLines(lines),"Use each return and shipment line once, with positive whole line numbers.");
        const ship=d.shipments?.find(v=>v.id===shipment);
        const counted=lines.map(l=>{
          const s=d.sales.find(s=>s.signal===l.demand_signal);
          check(s,l.demand_signal+" is not a sale on this desk.");
          check(ship,"Check the original shipment. Count it before recording this return.");
          num(l.qty,1);num(l.damaged_qty,0,l.qty);
          const line=num(l.po_line,1);
          const source=shipmentLine(ship,s,line,a.original);
          check(source?.signal===s.signal&&source.item===l.item,"Check the original shipment line, sale and product.");
          check(l.item===c.items.find(i=>i.name===s.item).id,s.signal+" is now for another product.");
          if(a.recorded){
            const available=unmatchedReturns(d,ship,source);
            check(l.qty<=available,"Only "+available+" of "+l.qty+" units match a manual return on "+shipment+" line "+line+".");
            return {signal:s.signal,line,qty:0,manual:l.qty};
          }
          check(typeof a.refund==="boolean","Choose whether the units are refunded or still owed");
          check(l.qty<=s.filled,"Only "+s.filled+" of "+l.qty+" are counted as fulfilled on "+s.signal+".");
          takeReturn(d,s,l.qty,shipment,line);
          if(a.refund)s.cancelled=(s.cancelled??0)+l.qty;
          const entry={qty:l.qty,refund:a.refund,line};
          (s.changes??=[]).push({type:"returnSale",time:new Date().toISOString(),reason:id+" in Shipping & Receiving",shipment,...entry});
          // Damaged units never go back into stock.
          const stocked=l.qty-l.damaged_qty;
          if(!stocked||!c.products.find(p=>p.name===s.item).stocked)return {signal:s.signal,...entry};
          move(s.item,stocked,a.location,id);
          return {signal:s.signal,...entry,stocked,location:a.location};
        });
        (d.returns??=[]).push({id,shipment,lines:counted});
        break;
      }
      case "fill":{
        const s=d.sales.find(s=>s.id===a.id&&s.source===a.source);
        check(s,"Unknown sale");
        check(saleUnits(s)>s.filled,"No open units on this sale");
        s.filled+=num(a.qty,1,saleUnits(s)-s.filled);
        if(c.products.find(p=>p.name===s.item).stocked) move(s.item,-a.qty,a.location,s.source+" "+s.id);
        break;
      }
      case "cancelSale": case "returnSale": case "correctSale":{
        const s=d.sales.find(s=>s.id===a.id&&s.source===a.source);
        check(s,"Unknown sale");
        const entry={type:a.type,time:new Date().toISOString(),reason:label(a.reason)};
        if(a.type==="cancelSale"){
          check(saleUnits(s)>s.filled,"No open units to cancel. Record a return for fulfilled units.");
          entry.qty=num(a.qty,1,saleUnits(s)-s.filled);
          s.cancelled=(s.cancelled??0)+entry.qty;
        }else if(a.type==="returnSale"){
          check(s.filled>0,"No fulfilled units to return");
          check(typeof a.refund==="boolean","Choose whether the units are refunded or still owed");
          entry.qty=num(a.qty,1,s.filled);
          entry.refund=a.refund;
          Object.assign(entry,takeReturn(d,s,entry.qty,a.shipment,a.line));
          if(a.refund)s.cancelled=(s.cancelled??0)+entry.qty;
          if(c.products.find(p=>p.name===s.item).stocked)move(s.item,entry.qty,a.location,"Return "+s.source+" "+s.id);
        }else{
          const before={item:s.item,week:s.week,qty:saleUnits(s),price:s.price};
          const after={item:label(a.item),week:week(a.week),qty:num(a.qty,before.qty?Math.max(1,s.filled):0),price:num(a.price)};
          check(c.products.some(p=>p.name===after.item),"Sale must match a finished product");
          check(after.item===s.item||!s.filled,"Return the fulfilled units before changing the product.");
          check(Object.keys(after).some(k=>after[k]!==before[k]),"Change at least one value");
          s.booked??={item:s.item,week:s.week,qty:s.qty,price:s.price};
          Object.assign(s,after,{qty:num(after.qty+(s.cancelled??0))});
          Object.assign(entry,{before,after});
        }
        (s.changes??=[]).push(entry);
        break;
      }
      default: throw Error("Unknown operation");
    }
    price(d);
    return number(d,analyze(d));
  }
  function analyze(d){
    const c=normalize(d.config);
    const horizon=num(c.horizon,1,520);
    const weeks=Array.from({length:horizon},(_,i)=>i+1);
    const current=num(c.currentWeek??1,1,horizon);
    for(const field of ["name","profile"]) label(c[field]);
    check(/^[A-Z]{3}$/.test(c.currency),"Check currency");
    num(c.budget);num(c.rate);num(c.observed,1,horizon);
    check(Number.isFinite(c.threshold)&&c.threshold>0,"Threshold must be positive");
    check(d.sales.every(s=>s.week<=horizon)&&d.purchases.every(p=>p.due<=horizon||p.updates?.length),
      "The horizon must include every recorded sale and purchase order.");
    const stats=c.products.map(p=>{
      label(p.unit);
      check(typeof p.stocked==="boolean"&&typeof p.approved==="boolean","Check product fulfillment and approval");
      check(p.forecast.length===horizon,"Forecast length must match the horizon");
      p.forecast.forEach(n=>num(n));
      const sales=d.sales.filter(s=>s.item===p.name);
      const sold=weeks.map(()=>0),filled=weeks.map(()=>0);
      for(const s of sales){sold[s.week-1]+=saleUnits(s);filled[s.week-1]+=s.filled}
      const orders=sold.map((v,i)=>v-filled[i]);
      // Unsold forecast lapses once its week has passed. Booked orders stay due.
      const forecast=p.forecast.map((v,i)=>i+1<current?0:Math.max(0,v-filled[i]));
      return {name:p.name,sold,filled,revenue:sum(sales.map(s=>saleUnits(s)*s.price)),input:{...p,orders,forecast}};
    });
    const open=p=>p.cancelled?0:p.qty-p.received;
    const clock=clockFor(c);
    // Orders the plan and budget count: Purchasing Manager's for its items, the desk's for the rest.
    const sharedOrders=c.items.flatMap(i=>linked(d,i)?.orders??[]);
    const isLinked=new Set(c.items.filter(i=>linked(d,i)).map(i=>i.name));
    const purchases=d.purchases.filter(p=>!isLinked.has(p.item));
    const loose=spares(c);
    const items=c.items.map(i=>{
      label(i.name);
      check(!("stock" in i||"receipts" in i),"Use inventory movements and purchase orders for supply");
      if(!i.center) num(i.cost);
      const receipts={},arrivals=[];
      let tracked=false;
      const shared=linked(d,i);
      for(const o of shared?.orders??[]){
        const qty=o.qty-o.received,week=clock.weekOf(o.due);
        if(!inbound.includes(o.status)||qty<=0||week>horizon)continue;
        const due=Math.max(week,current);
        receipts[due]=(receipts[due]??0)+qty;
        // Expected from the start of its due date, unless that week has passed.
        if(week>=current)arrivals.push({week,at:clock.elapsed(week,(Date.parse(o.due)-Date.parse(clock.date(week)))/60000),qty});
      }
      for(const p of purchases){
        if(p.item===i.name&&open(p)){
          if(Object.keys(p.tracking??{}).length||p.pendingETA)tracked=true;
          if(p.pendingETA||p.due>horizon)continue;
          // An overdue delivery cannot arrive before the current week.
          const due=Math.max(p.due,current);
          receipts[due]=(receipts[due]??0)+open(p);
          if(p.arrivalMinute!=null&&p.due>=current)arrivals.push({...clock.locate(p.arrivalMinute),qty:open(p)});
        }
      }
      return {...i,stock:shared?shared.stock:balance(d,i.name),receipts,arrivals,tracked,...loose.has(i.name)&&{spare:true}};
    });
    const input={items,capacity:c.capacity,horizon,policy:c.policy??{},products:stats.map(s=>s.input),
      calendars:c.calendars??[],locks:d.locks??[],timeZone:c.timeZone,weekStart:c.weekStart,currentWeek:current};
    if(stats.length===1) Object.assign(input,{orders:stats[0].input.orders,forecast:stats[0].input.forecast,
      strategy:stats[0].input.strategy,approved:stats[0].input.approved});
    const result=schedule(input);
    const costs=new Map();
    function cost(i){
      if(!costs.has(i.name)) costs.set(i.name,!i.center?i.cost:
        i.minutes*c.rate/60+sum(Object.entries(i.parts??{}).map(([key,n])=>n*cost(items.find(j=>j.name===key)))));
      return costs.get(i.name);
    }
    // Stock of an item no product uses still counts toward inventory value.
    items.forEach(cost);
    for(const product of stats){
      product.standard=cost(items.find(i=>i.name===product.name));
      product.margin=product.revenue-product.standard*sum(product.sold);
    }
    const revenue=sum(d.sales.map(s=>s.price*saleUnits(s)));
    const due=o=>inbound.includes(o.status)?Math.max(0,o.qty-o.received):0;
    const committed=sum(purchases.map(p=>(open(p)+p.received)*p.price))+sum(sharedOrders.map(o=>(due(o)+o.received)*o.price));
    const outstanding=sum(purchases.map(p=>open(p)*p.price))+sum(sharedOrders.map(o=>due(o)*o.price));
    const proposals=sum(result.rows.filter(r=>!r.make).map(r=>r.net*costs.get(r.name)));
    const overtimeMinutes=sum(result.loads.map(l=>l.overtime??0));
    const overtimeRate=num(c.overtimeRate??c.rate);
    const labor=((sum(result.loads.map(l=>l.minutes))-overtimeMinutes)*c.rate+overtimeMinutes*overtimeRate)/60;
    const inventory=sum(items.map(i=>i.stock*costs.get(i.name)));
    const margin=sum(stats.map(p=>p.margin));
    for(const value of [...costs.values(),revenue,committed,outstanding,proposals,labor,inventory,margin,committed+proposals])
      check(Number.isSafeInteger(Math.round(value)),"Totals exceed supported precision");
    const variance=xs=>{
      const sample=xs.slice(0,c.observed), mean=sum(sample)/sample.length;
      return sum(sample.map(x=>(x-mean)**2))/sample.length;
    };
    const signals=items.filter(i=>!i.center&&!i.spare).map(i=>{
      // Scale sales into component units through every path in the BOM.
      const memo=new Map();
      function usage(node){
        if(!memo.has(node.name)) memo.set(node.name,node===i?1:
          sum(Object.entries(node.parts??{}).map(([k,n])=>n*usage(items.find(j=>j.name===k)))));
        return memo.get(node.name);
      }
      const factors=stats.map(p=>usage(items.find(j=>j.name===p.name)));
      const downstream=weeks.map((_,w)=>sum(stats.map((p,j)=>p.sold[w]*factors[j])));
      const upstream=weeks.map(()=>0);
      for(const p of d.purchases)if(p.item===i.name)upstream[p.placed-1]+=p.received+open(p);
      // The shared files give due dates but not the week an order was placed.
      if(isLinked.has(i.name))return {name:i.name,downstream,upstream:weeks.map(()=>0),ratio:null,alert:false,linked:true};
      const base=variance(downstream), actual=variance(upstream);
      const ratio=base?actual/base:null;
      return {name:i.name,downstream,upstream,ratio,alert:ratio===null?actual>0:ratio>=c.threshold};
    });
    return {input,result,stats,signals,revenue,margin,inventory,committed,outstanding,proposals,labor,overtimeMinutes,
      budgetLeft:c.budget-committed-proposals};
  }
  return {inbound,linked,recorded,renameItem,removeItem,spares,create,change,upgrade,openDesk,analyze,balance,buildPreview,normalize,resize,supplierDrive,saleUnits,salesOrder,receiptName,returnSources,validReturnLines};
})();
// A previous version could acknowledge a line even with no manual units.
// Keep its record for review, but don't tell Shipping that it was fulfilled.
Ops.unverifiedShipmentLine=l=>l.qty===0&&l.manual===0;
if(typeof module!=="undefined") module.exports=Ops;
