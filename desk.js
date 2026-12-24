const $=id=>document.getElementById(id);
const online=location.protocol==="http:", key="pdd.desks.v1";
// The section of help.html for each page, in the same order.
const helpTopics=["overview","inventory","purchasing","sales","bullwhip","financials","settings","calendar","people"];
const pages=["Overview","Inventory","Purchasing","Sales & POS","Bullwhip","Financials","Settings","Shift calendar","People & changes"];
let records=[],active=localStorage.getItem("deskId")||"",page=0,d,c,x,dirty=false,seq=0;
let weeks=[],now=1,selected='';
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const n=v=>v.toLocaleString(), cash=v=>new Intl.NumberFormat("en",{style:"currency",currency:c.currency}).format(v/100);
function node(parent,tag,text="",cls=""){
  const child=document.createElement(tag);child.textContent=text;child.className=cls;parent.append(child);return child;
}
function button(parent,title,fn){
  const b=node(parent,"button",title);b.type="button";b.onclick=fn;return b;
}
function select(parent,values,value){
  const s=node(parent,"select");for(const v of values)s.add(new Option(v,v));
  if(value!==undefined)s.value=value;
  return s;
}
function card(title,desc){
  const a=node($("content"),"article");node(a,"h2",title);if(desc)node(a,"p",desc);return a;
}
function table(parent,headers,rows){
  if(!rows.length){node(parent,"p","No entries yet.");return}
  const t=node(node(parent,"div","","scroll"),"table"),head=node(t,"tr");
  headers.forEach(h=>node(head,"th",h));
  for(const row of rows){
    const tr=node(t,"tr");
    for(const v of row){
      const td=node(tr,"td");
      if(typeof v==="function")v(td);else td.textContent=typeof v==="number"?n(v):v;
    }
  }
}
function metrics(data){
  const grid=node($("content"),"div","","grid");
  for(const [title,value] of Object.entries(data)){
    const div=node(grid,"div","","metric");node(div,"small",title);node(div,"strong",value);
  }
}
function form(parent,fields,title,fn){
  const f=node(parent,"form"),inputs={};
  for(const [name,[text,choices,value]] of Object.entries(fields)){
    const label=node(f,"label",text);
    const input=Array.isArray(choices)?select(label,choices,value):node(label,"input");
    input.setAttribute("aria-label",text);
    input.required=true;
    if(!Array.isArray(choices)){
      input.type=choices||"text";
      // Money is stored in hundredths and typed in whole units, such as 49.99.
      if(choices==="money"){input.type="number";input.step=".01";input.dataset.money="1";}
      if(input.type==="number")input.min=0;
      input.value=value==null?"":input.dataset.money?(value/100).toFixed(2):value;
    }
    inputs[name]=input;
  }
  node(f,"button",title).type="submit";
  f.onsubmit=e=>{
    e.preventDefault();
    const values=Object.fromEntries(Object.entries(inputs).map(([k,i])=>[k,i.dataset.money?Math.round(Number(i.value)*100):i.type==="number"?Number(i.value):i.value.trim()]));
    try{fn(values)}catch(err){notice(err.message);window.scrollTo(0,0)}
  };
  return inputs;
}
function notice(text,ok=false){$("notice").textContent=text;$("notice").className=ok?"ok":""}
function go(i){page=i;dirty=false;notice("");render();sync()}
function openPlan(){
  sessionStorage.setItem("deskPlan",JSON.stringify({...x.input,name:c.name,selected,deskId:active,version:records.find(r=>r.id===active).version}));
}
$("planner").onclick=()=>{if(d)openPlan()};
$("new").onclick=()=>go(-1);
$("desk").onchange=()=>{active=$("desk").value;go(0)};
$("content").oninput=()=>{dirty=true};
async function refresh(force=false){
  if(signedOut())return;
  const ticket=++seq;
  const list=online?await answer(await api("/api/desks")):JSON.parse(localStorage.getItem(key)||"[]");
  if(ticket!==seq)return;
  if(!force&&JSON.stringify(list)===JSON.stringify(records))return;
  if(!force&&dirty){notice("New data available. Finish or discard edits, then reload before saving.");return}
  records=list;
  if(!records.some(r=>r.id===active))active=records[0]?.id||"";
  render();
}
async function save(action,id=active){
  try{
    const version=records.find(r=>r.id===id)?.version??0;
    if(action.type==="create"&&version)throw Error("Choose a different desk ID");
    let duplicate;
    if(online){
      const response=await api("/api/desks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,version,action})});
      const result=await response.json();
      if(!response.ok)throw Error(result);
      duplicate=result.duplicate;
    }else{
      const list=JSON.parse(localStorage.getItem(key)||"[]"),old=list.find(r=>r.id===id);
      if((old?.version??0)!==version)throw Error("Reload before saving changes.");
      const data=old?Ops.change(old.data,action):Ops.create(action.config);
      duplicate=old&&data===old.data;
      if(old)Object.assign(old,{data,version:version+1});else list.push({id,data,version:1});
      localStorage.setItem(key,JSON.stringify(list));
    }
    if(action.type==="config"&&action.config.products?.length===c.products.length+1)
      selected=action.config.products.at(-1).name;
    globalThis.suiteDrafts?.discard();
    dirty=false;active=id;
    if(action.type==="create")page=0;
    await refresh(true);notice(action.editors?"Editor list saved. Check the OneDrive status under Suppliers.":duplicate?"Already recorded. No extra demand added.":"Saved · Plan recalculated",true);
    window.scrollTo(0,0);
  }catch(e){notice(e.message);window.scrollTo(0,0)}
}
function localMonday(){
  const d=new Date();
  d.setDate(d.getDate()-(d.getDay()+6)%7);
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
}
function zoneField(input){
  if(!$("zone-list")){
    const list=node(document.body,"datalist");list.id="zone-list";
    for(const zone of ["UTC",...Intl.supportedValuesOf("timeZone")])node(list,"option").value=zone;
  }
  input.setAttribute("list","zone-list");
}
// A new desk starts with the person's own product and no parts.
function template(p,name,{product=p.output,unit=p.unit,center=p.resource}={}){
  const physical=["manufacture","process","source","distribute"].includes(p.id);
  const items=[{name:product,center,minutes:10,lead:0}];
  return {name,profile:p.id,unit,stocked:physical,currency:"USD",strategy:physical?"MTS":"MTO",
    weekStart:localMonday(),timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,
    approved:false,forecast:[0,0,0,0],observed:4,threshold:1.5,rate:3000,budget:100000,capacity:{[center]:2400},items};
}
function setup(){
  const a=card("Start a business desk","Name your first product and where it is made. You add its parts, times, costs and forecast next, in Settings. Plan further ahead than your longest supplier lead time plus the time to build.");
  const f=form(a,{name:["Business name"],id:["Desk ID"],profile:["Template",profiles.map(p=>p.name)],product:["First product"],
    unit:["Unit",null,profiles[0].unit],center:["Work center",null,profiles[0].resource],horizon:["Planning weeks","number",12]},"Create desk",v=>{
    if(!/^[-a-z0-9_]{1,60}$/.test(v.id))throw Error("Use lowercase letters, numbers, hyphens or underscores for the desk ID.");
    save({type:"create",config:Ops.resize(Ops.normalize(template(profiles.find(p=>p.name===v.profile),v.name,v)),v.horizon)},v.id);
  });
  const example=p=>f.product.placeholder="Such as "+p.output;
  example(profiles[0]);
  f.profile.onchange=()=>{
    const p=profiles.find(p=>p.name===f.profile.value);
    f.unit.value=p.unit;f.center.value=p.resource;example(p);
  };
  // Suggest an ID until the person types one.
  let typed=false;
  f.id.oninput=()=>typed=true;
  f.name.oninput=()=>{if(!typed)f.id.value=f.name.value.toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,60).replace(/^-+|-+$/g,"")};
  const b=card("Bicycle example","Start with 1,000 units due in Week 4, four purchased components and a 12,000-minute assembly center.");
  button(b,"Create bicycle example",()=>{
    const config=template(profiles[0],"Bicycle Works");
    Object.assign(config,{unit:"bicycle",forecast:[0,0,0,1000],budget:15000000,capacity:{Assembly:12000},items:[
      {name:"Bicycle",center:"Assembly",lead:1,minutes:12,parts:{Wheel:2,Frame:1,Pedal:2,Chain:1}},
      {name:"Wheel",lead:2,cost:2500},{name:"Frame",lead:1,cost:5000},{name:"Pedal",lead:1,cost:500},{name:"Chain",lead:1,cost:1000}]});
    save({type:"create",config},"bikes");
  });
}
function chart(parent,first,second){
  const grid=node(node(parent,"div","","scroll"),"div","","chart");
  grid.style.gridTemplateColumns="repeat("+weeks.length+",minmax(108px,1fr))";
  const max=Math.max(1,...first,...second);
  weeks.forEach((w,i)=>{
    const col=node(grid,"div"),bars=node(col,"div","","bars");
    for(const value of [first[i],second[i]]){
      const bar=node(bars,"span");bar.style.height=(value/max*100)+"%";bar.title=n(value);
    }
    node(col,"small","W"+w+" · "+n(first[i])+" / "+n(second[i]));
  });
}
function chooseProduct(parent){
  const label=node(parent,"label","Product");
  const box=select(label,c.products.map(p=>p.name),selected);
  box.setAttribute("aria-label","Product");
  box.onchange=()=>{selected=box.value;go(page)};
  return c.products.find(p=>p.name===selected);
}
const ranking={due:"Earliest due first",orders:"Confirmed orders first",priority:"Product priority first",review:"Review only"};
const sourcing={planned:"Allow proposed purchases",firm:"Stock and confirmed receipts only"};
function scheduleReview(){
  const {allocations,originalOverloads}=x.result;
  const policy=c.policy??{};
  const a=card("Production schedule",ranking[policy.rule??"due"]+" · "+
    (allocations?sourcing[policy.supply??"planned"]:"Capacity and lead times are not enforced."));
  showConflicts(a);
  if(allocations){
    const changes=allocations.filter(r=>r.status!=="On time");
    const delayed=changes.filter(r=>r.status!=="Early");
    node(a,"p",originalOverloads+" overloaded center-weeks before scheduling · "+changes.filter(r=>r.status==="Early").length+
      " batches moved earlier · "+delayed.length+" late or unscheduled",delayed.length?"warn":"");
    if(changes.length)table(a,["Item","Type","Units","Due","Completion","Status","Constraint"],changes.map(r=>[
      r.name,r.kind,r.qty,r.due<1?"Before W1":"W"+r.due,r.finish?"W"+r.finish:"—",r.status,r.reason]));
    if(delayed.length)node(a,"p","Review receipts, capacity and priority before committing. Unscheduled quantities are excluded from releases and planned costs.");
  }
  button(a,"Review shift loads",()=>go(pages.indexOf("Shift calendar")));
  button(a,"Scheduling settings",()=>go(pages.indexOf("Settings")));
}
// An item Purchasing Manager keeps for this desk, or null.
const shared=name=>Ops.linked(d,c.items.find(i=>i.name===name));
const ownOrders=()=>d.purchases.filter(p=>!shared(p.item));
function deliverySummary(){
  const tracked=ownOrders().filter(p=>!p.cancelled&&p.received<p.qty&&(p.updates?.length||p.tracking));
  if(!tracked.length)return;
  const clock=deskClock(c);
  const a=card("Inbound shipments",c.policy?.rule==="review"?"Review only is active. Select automatic scheduling to enforce material timing.":"The plan updates when shipment times change. Confirm physical receipts in Purchasing.");
  table(a,["PO","Item","Open units","Status","Expected at desk","Last change"],tracked.map(p=>{
    const last=p.updates?.at(-1),delta=last?.after==null?0:last.after-last.before;
    return [p.id,p.item,p.qty-p.received,p.shippingStatus??"Awaiting update",
      p.pendingETA?"ETA unknown":p.arrivalMinute==null?"W"+p.due:clock.local(p.arrivalMinute),
      p.due>c.horizon?"Outside horizon":delta?Math.abs(delta)+" min "+(delta>0?"later":"earlier"):"—"];
  }));
}
const monday=w=>c.weekStart?deskClock(c).date(w):"";
const dated=w=>"W"+w+(c.weekStart?" · "+monday(w):"");
const itemId=name=>c.items.find(i=>i.name===name)?.id??"—";
function calendarNeeded(){
  if(c.weekStart)return;
  const a=card("Set the planning calendar","This desk still counts weeks from an unnamed start. Choose the Monday of Week 1 so its demand and material requirements carry real dates that other systems can use.");
  button(a,"Set Week 1 Monday",()=>go(pages.indexOf("Settings")));
}
function currentWeek(){
  const late=ownOrders().filter(p=>!p.cancelled&&p.received<p.qty&&!p.pendingETA&&p.due<now);
  const overdue=[...new Set(c.items.flatMap(i=>shared(i.name)?.orders??[]).filter(o=>Ops.inbound.includes(o.status)&&
    o.received<o.qty&&deskClock(c).weekOf(o.due)<now).map(o=>o.id+" ("+o.due+")"))];
  const today=c.weekStart?deskClock(c).locate(Math.floor(Date.now()/60000)).week:now;
  if(today<=now&&!late.length&&!overdue.length)return;
  const a=card("Current week","The plan starts in Week "+now+".");
  if(today>now){
    node(a,"p","Your planning calendar is in Week "+today+". Until you move the plan, it can schedule work and purchases in weeks that have passed.","warn");
    if(today>c.horizon){
      node(a,"p","Week "+today+" is beyond the "+c.horizon+"-week horizon. Extend the horizon in Settings first.");
      button(a,"Open Settings",()=>go(pages.indexOf("Settings")));
    }else{
      node(a,"p","First record finished output, receipts and fulfilled sales from past weeks. Unsold forecast from those weeks will lapse. Open orders stay due.");
      button(a,"Plan from Week "+today,()=>save({type:"week",week:today}));
    }
  }
  if(late.length)node(a,"p","Overdue purchase orders · "+late.map(p=>"PO "+p.id+" (W"+p.due+")").join(", ")+
    ". The plan expects them in Week "+now+". Receive them, update their arrival or cancel the remainder in Purchasing.","warn");
  if(overdue.length)node(a,"p","Overdue in Purchasing Manager · "+overdue.join(", ")+
    ". The plan expects them in Week "+now+". Receive them, change their due date or close them there.","warn");
}
const waiting=o=>["draft","pending_approval"].includes(o.status);
const left=(orders,match)=>sum(orders.filter(match).map(o=>o.qty-o.received));
function sharedWarning(){
  if(!online||!d.shared)return;
  const host=node($("content"),"div");
  api("/api/purchasing").then(r=>r.json()).then(({connected,error})=>{
    if(connected===active&&error&&host.isConnected)
      node(host,"p","Purchasing Manager's files could not be used · "+error+" The plan keeps the last figures it read.","warn");
  }).catch(()=>{});
}
// Runs once Purchasing Manager's items and vendors are here, if this desk is connected and the page is still open.
function fromPurchasing(show){
  if(!online||!d.shared||viewOnly())return;
  const host=node($("content"),"div");
  api("/api/purchasing").then(r=>r.json()).then(found=>{
    if(host.isConnected&&found.connected===active)show(found);
  }).catch(()=>{});
}
function purchasingManager(){
  if(!online)return;
  const a=card("Purchasing Manager",d.shared?"Stock, orders and costs for the items below come from Purchasing Manager and update within 15 seconds. Order, receive, count and price them there.":
    "This desk can plan with the stock, purchase orders and costs kept in Purchasing Manager, so they are entered once.");
  const bought=c.items.filter(i=>!i.center);
  if(!d.shared){
    const host=node(a,"p","Checking for shared files…");
    api("/api/purchasing").then(r=>r.json()).then(({connected,ready,error})=>{
      if(!host.isConnected)return;
      host.textContent=connected?"Desk "+connected+" already uses Purchasing Manager. Only one desk can.":ready?
        "Items are matched by item ID, such as "+(bought[0]?.id??"WHEEL-26")+". Check the IDs under Settings → Item policies first.":"Not available yet · "+error;
      if(ready&&!viewOnly())button(a,"Use Purchasing Manager",()=>{
        if(confirm("Use Purchasing Manager's stock, orders and costs for every purchased item whose ID matches? The desk's own stock and orders for those items are kept but no longer counted. Costs set there replace the desk's. You can stop at any time."))
          save({type:"purchasing",connect:true});
      });
    }).catch(()=>{if(host.isConnected)host.textContent="Could not check for shared files."});
    return;
  }
  const found=bought.filter(i=>shared(i.name)),missing=bought.filter(i=>!shared(i.name));
  table(a,["Item","Item ID","Name there","Unit","Unit cost","Free stock","On hold","On order","Awaiting approval"],found.map(i=>{
    const s=shared(i.name);
    return [i.name,i.id,s.name,s.unit,s.cost?cash(s.cost):cash(i.cost)+" · set here",s.stock,s.held,left(s.orders,o=>Ops.inbound.includes(o.status)),left(s.orders,waiting)];
  }));
  if(missing.length)node(a,"p","Not in Purchasing Manager · "+missing.map(i=>i.name+" ("+i.id+")").join(", ")+
    ". These still use the desk's own stock and orders. To match one, give it the same item ID under Settings → Item policies.");
  const orders=found.flatMap(i=>shared(i.name).orders.map(o=>({...o,item:i.name}))).filter(o=>o.received<o.qty&&(waiting(o)||Ops.inbound.includes(o.status)));
  if(orders.length){
    node(a,"strong","Open orders");
    table(a,["Order","Vendor","Item","Due","Received / ordered","Unit cost","Status"],orders.map(o=>[
      o.id,o.vendor,o.item,o.due,o.received+" / "+o.qty,cash(o.price),
      ({draft:"Draft · not counted",pending_approval:"Awaiting approval or issue · not counted",issued:"Issued",in_transit:"In transit",partially_received:"Partly received"})[o.status]]));
  }
  const ignored=d.purchases.filter(p=>shared(p.item)&&!p.cancelled&&p.received<p.qty);
  if(ignored.length)node(a,"p","No longer counted · desk orders "+ignored.map(p=>"PO "+p.id).join(", ")+
    ". If they are still expected, enter them in Purchasing Manager.","warn");
  if(!viewOnly())button(a,"Stop using Purchasing Manager",()=>{
    if(confirm("Go back to the stock and orders recorded in this desk? Costs stay as they are now. Purchasing Manager is not changed."))save({type:"purchasing",connect:false});
  });
}
const size=bytes=>bytes<1048576?Math.max(1,Math.round(bytes/1024))+" KB":(bytes/1048576).toFixed(1)+" MB";
async function backupCommand(body){
  const response=await api("/api/backups",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const result=await response.json();
  if(!response.ok)throw Error(result);
  return result;
}
function backupWarning(){
  if(!online)return;
  const host=node($("content"),"div");
  api("/api/backups").then(r=>r.json()).then(({error})=>{
    if(error&&host.isConnected)node(host,"p","Automatic backup failed · "+error+". See Backups in Settings.","warn");
  }).catch(()=>{});
}
async function outboxCommand(body){
  return answer(await api("/api/outbox",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}));
}
function outboxWarning(){
  if(!online)return;
  const host=node($("content"),"div");
  api("/api/outbox").then(r=>r.json()).then(({error,desk})=>{
    if(error&&desk===active&&host.isConnected)node(host,"p","Export files are not up to date · "+error,"warn");
  }).catch(()=>{});
}
function outbox(){
  if(!online)return;
  const a=card("Export files","Shares demand and material requirements with Purchasing Manager as files in the shared data folder. Changes are published within a minute.");
  const host=node(a,"div");
  const run=async(work,done)=>{
    try{await work();if(host.isConnected)await show();notice(done,true)}catch(e){notice(e.message)}
    window.scrollTo(0,0);
  };
  async function show(){
    const s=await (await api("/api/outbox?desk="+encodeURIComponent(active))).json();
    if(!host.isConnected)return;
    host.replaceChildren();
    if(!s.available){node(host,"p","Off. To use export files, set up the shared data folder first. Choose Help, then Connect your other apps.");return}
    if(!s.desk){
      if(s.blocked){node(host,"p",s.blocked,"warn");return}
      node(host,"p","Off. Only one desk can publish for a site, and it cannot be switched later.");
      button(host,"Turn on for "+c.name,()=>{
        if(confirm("Publish "+c.name+" to Purchasing Manager and Ledger? Another desk cannot take its place later."))
          run(()=>outboxCommand({command:"enable",id:active}),"Export files are on.");
      });
      return;
    }
    if(s.desk!==active){node(host,"p","On for another desk · "+(records.find(r=>r.id===s.desk)?.data.config.name??s.desk));return}
    if(s.error)node(host,"p","Not up to date · "+s.error,"warn");
    node(host,"p","On for site "+s.site+" · "+s.files+" files"+(s.latest?" · latest "+new Date(s.latest.at).toLocaleString():"")+(s.waiting?" · "+s.waiting+" changes waiting":""));
    node(host,"p",s.folder,"supplierPath");
    button(host,"Publish now",()=>run(()=>outboxCommand({command:"publish"}),"Export files are up to date."));
  }
  show().catch(()=>{if(host.isConnected)host.textContent="Export status unavailable."});
}
function backups(){
  if(!online)return;
  const a=card("Backups","The server saves a checked copy when it starts and every hour if a desk has changed. It keeps the newest 24 copies and the last copy from each of the 30 most recent days with a backup.");
  const host=node(a,"div");
  const run=async work=>{
    try{await work();window.scrollTo(0,0)}catch(e){notice(e.message);window.scrollTo(0,0)}
  };
  async function show(){
    const {enabled,directory,error,files,pausedUntil}=await (await api("/api/backups")).json();
    if(!host.isConnected)return;
    host.replaceChildren();
    if(pausedUntil)node(host,"p","Paused while backup software copies the desk. Changes can be saved again by "+new Date(pausedUntil).toLocaleTimeString()+".","warn");
    if(!enabled){node(host,"p","Backups are off for this server.");return}
    if(error)node(host,"p","Last backup failed · "+error,"warn");
    node(host,"p",files.length?"Latest · "+new Date(files[0].at).toLocaleString()+" · "+size(files[0].size)+" · "+files.length+" saved":"No backups yet.");
    node(host,"p",directory,"supplierPath");
    button(host,"Back up now",()=>run(async()=>{
      const {name}=await backupCommand({command:"create"});
      await show();notice(name?"Backup saved and checked.":"No desk has changed since the last backup.",true);
    }));
    if(!files.length)return;
    const labels=files.map((f,i)=>(i+1)+" · "+new Date(f.at).toLocaleString());
    form(host,{backup:["Restore from",labels]},"Restore this desk",v=>{
      const file=files[labels.indexOf(v.backup)];
      if(!confirm("Replace "+c.name+" with the backup from "+new Date(file.at).toLocaleString()+"? Later changes to this desk will be removed. The current version is backed up first."))return;
      run(async()=>{
        await backupCommand({command:"restore",name:file.name,id:active,version:records.find(r=>r.id===active).version});
        dirty=false;await refresh(true);notice("Desk restored. The replaced version was backed up first.",true);
      });
    });
  }
  show().catch(()=>{if(host.isConnected)host.textContent="Backup status unavailable."});
  node(a,"p","Download records saves everything this desk holds, with its change history, as a text file that other programs can read. It has no passwords and cannot be restored from.");
  button(a,"Download records",()=>run(async()=>{
    const response=await api("/api/export?desk="+active);
    if(!response.ok)throw Error(await response.json());
    const link=document.createElement("a"),url=URL.createObjectURL(await response.blob());
    link.href=url;link.download=active+"-records.jsonl";link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }));
}
// Shown until the first forecast or sale gives the desk something to plan.
function setupNeeded(){
  if(d.sales.length||c.products.some(p=>p.forecast.some(Boolean)))return;
  const a=card("Finish setting up","The plan is empty until a product has a forecast or a sale.");
  const list=node(a,"ol");
  for(const step of ["Bill of materials · add each part, how many one "+c.products[0].unit+" uses, its cost and its supplier lead time.",
    "Item policies · set the minutes and weeks it takes to build "+c.products[0].name+".",
    "Weekly capacity · set the minutes available each week. Then set the hourly labor cost and purchasing budget in Financials.",
    "Product settings · enter the units you expect to sell each week.",
    "Inventory · count what you already have and post it in."])node(list,"li",step);
  button(a,"Open Settings",()=>go(pages.indexOf("Settings")));
}
function overview(){
  backupWarning();
  sharedWarning();shippingWarning();budgetWarning();
  outboxWarning();
  setupNeeded();
  calendarNeeded();
  currentWeek();
  metrics({"Products":c.products.length,"Open PO value":cash(x.outstanding),"Sales booked":cash(x.revenue),"Signal alerts":x.signals.filter(s=>s.alert).length});
  const totals=card("Product demand","Planning covers "+c.horizon+" weeks. Inventory, supplier orders and production minutes are shared across this desk.");
  table(totals,["Product","Unit","Policy","Open orders","New builds"],x.result.schedules.map(p=>[
    p.name,p.unit,p.hold?"On hold":p.strategy,sum(p.orders),sum(x.result.rows.filter(r=>r.name===p.name).map(r=>r.net))]));
  scheduleReview();
  deliverySummary();
  const a=card("Weekly demand","Green shows the original forecast. Gold shows booked sales.");
  const product=chooseProduct(a), stats=x.stats.find(p=>p.name===selected), schedule=x.result.schedules.find(p=>p.name===selected);
  chart(a,product.forecast,stats.sold);
  table(a,[product.unit,...weeks.map(w=>"W"+w)],[["Open orders",...schedule.orders],["Planned demand",...schedule.demand],["New completions",...weeks.map(w=>x.result.rows.find(r=>r.name===selected&&r.week===w)?.net??0)]]);
  const b=card("Execution review","Combined requirements for all products.");
  const late=x.result.rows.filter(r=>r.net&&r.release<now).length;
  const over=x.result.loads.filter(l=>l.overload||l.minutes>l.limit).length;
  if(late||over)node(b,"p",late+" early releases · "+over+" overloaded work-center weeks","warn");
  if(x.budgetLeft<0)node(b,"p","Purchasing exceeds budget by "+cash(-x.budgetLeft),"warn");
  table(b,["Center","Start week","Load by item (min)","Setup + switch","OT used","Total min","Available min","Shift overload"],x.result.loads.map(l=>[
    l.center,l.week,l.contributions.map(v=>v.name+" · "+v.minutes).join(", "),(l.setup??0)+(l.change??0),l.overtime??0,l.minutes,l.limit,l.overload??Math.max(0,l.minutes-l.limit)]));
  button(b,"Review weekly plan ↗",()=>{openPlan();location.href="planning.html#desk"});
  button(b,"Review purchasing",()=>go(2));
}
function buildForm(made){
  const a=card("Record a build","Record completed units and issue their parts at the same location. Only stock on hand counts.");
  const f=form(a,{item:["Built item",made.map(i=>i.name)],location:["Build location",d.locations],qty:["Units built","number",1]},"Record build",v=>save({...v,type:"build"}));
  f.qty.min=1;f.qty.max=1e9;
  const submit=f.qty.form.querySelector("button[type=submit]");
  const preview=node(a,"div","","buildPreview");
  preview.setAttribute("aria-live","polite");
  function show(){
    preview.replaceChildren();
    submit.disabled=true;
    const qty=f.qty.valueAsNumber,location=f.location.value;
    if(!f.qty.validity.valid){
      node(preview,"p","Enter a whole number of units between 1 and "+n(1e9)+".","warn");
      return;
    }
    let result;
    try{result=Ops.buildPreview(d,{item:f.item.value,location,qty})}
    catch(e){node(preview,"p",e.message,"warn");return}
    const {hold,parts,localLimit}=result;
    const short=localLimit!==null&&qty>localLimit,external=parts.some(p=>p.shared);
    submit.disabled=viewOnly()||hold||short;
    if(hold)node(preview,"p","Engineering approval pending. Review the product in Settings before recording this build.","warn");
    if(!parts.length){node(preview,"p","This item has no parts.");return}
    if(localLimit!==null){
      const summary=node(preview,"div","","buildSummary"+(short?" short":""));
      node(summary,"strong",location+" · Local parts cover "+n(localLimit)+(localLimit===1?" unit":" units"));
      if(short&&localLimit&&!hold&&!viewOnly())button(summary,"Use "+n(localLimit),()=>{
        f.qty.value=localLimit;dirty=true;show();f.qty.focus();
      });
    }
    if(external)node(preview,"p","Check and record usage in Purchasing Manager for its parts. The last reported free stock is shown for reference.","warn");
    const list=node(preview,"ul");
    for(const p of parts){
      const row=node(list,"li");
      node(row,"strong",p.name);
      node(row,"span",n(p.needed)+" needed · "+n(p.available)+(p.shared?" free in Purchasing Manager":" on hand"));
      node(row,"strong",p.short?n(p.short)+" short":p.shared?"Verify there":n(p.available-p.needed)+" left",p.short?"short":"");
      if(p.short&&p.elsewhere)node(row,"small",n(p.elsewhere)+" at other locations. Transfer stock here before recording the build.");
    }
  }
  f.item.onchange=f.location.onchange=f.qty.oninput=show;
  show();
}
function inventory(){
  sharedWarning();
  const a=card("Stock by location","All locations contribute to planning. Use Record a build for finished work, and Stock movement for counts and other changes.");
  table(a,["Item","Item ID",...d.locations,"Total","Safety"],x.input.items.map(i=>[i.name+(i.spare?" · Not used":""),i.id,...d.locations.map(l=>shared(i.name)?"—":Ops.balance(d,i.name,l)),i.stock,i.safety??0]));
  if(c.items.some(i=>shared(i.name)))node(a,"p","A dash means the stock is kept in Purchasing Manager. Its total is what is free to use there.");
  if(x.input.items.some(i=>i.spare))node(a,"p","Not used means no product has the item on its bill of materials. Its stock counts toward inventory value but the plan leaves it out.");
  form(a,{name:["Warehouse or location"]},"Add location",v=>save({...v,type:"location"}));
  const fields={item:["Item",c.items.filter(i=>!shared(i.name)).map(i=>i.name)],location:["Location",d.locations],qty:["Units","number",1]};
  const unused=Ops.spares(c);
  const made=c.items.filter(i=>i.center&&!unused.has(i.name)&&c.products.find(p=>p.name===i.name)?.stocked!==false);
  if(made.length)buildForm(made);
  form(card("Stock movement"),{...fields,direction:["Direction",["in","out"]],reason:["Reason"]},"Post movement",v=>save({...v,type:"adjust"}));
  if(d.locations.length>1)form(card("Transfer stock"),{...fields,to:["Destination",d.locations,d.locations[1]]},"Transfer",v=>save({...v,type:"transfer"}));
  table(card("Movement history"),["Time","Item","Location","Change","Reason"],d.moves.slice().reverse().map(m=>[new Date(m.time).toLocaleString(),m.item,m.location,m.qty,m.reason]));
}
function feedStatus(){
  const host=$("feedHealth");
  if(!host||!online)return;
  sharingStatus();
  api("/api/feeds").then(r=>r.json()).then(data=>{
    if(!host.isConnected)return;
    const {enabled,checks,files=[]}=data.connectors;
    const list=$("supplierFile");
    list.replaceChildren();
    if(!d.suppliers.length)list.textContent="Add a supplier to create its shipment folder.";
    for(const supplier of d.suppliers){
      const drive=Ops.supplierDrive(d,supplier);
      const file=files.find(f=>f.desk===active&&f.supplier===supplier&&f.drive===drive);
      node(list,"p",[supplier,drive,file?.state??"Waiting for supplier folder",file?.file].filter(Boolean).join(" · "));
    }
    $("directStatus").textContent="DHL · "+(enabled.dhl?"Key configured":"Needs DESK_DHL_KEY")+
      " / Google Sheets · "+(enabled.sheets?"Credentials configured":"Needs DESK_GOOGLE_CREDENTIALS")+
      " / Synced CSV · "+(enabled.csv?"Enabled":"Not configured");
    const log=$("connectorChecks");
    log.replaceChildren();
    const links=checks.filter(r=>r.desk===active&&d.purchases.some(p=>p.id===r.po&&!p.cancelled&&p.received<p.qty&&p.connectors?.[r.source]?.provider===r.provider));
    if(links.length)table(log,["PO","Connector","Last check","Result"],links.map(r=>[r.po,r.provider,new Date(r.checked).toLocaleString(),r.message]));
    host.textContent=[...Object.entries(data.sources).map(([name,s])=>name+" · "+s.state+(s.error?" ("+s.error+")":"")),
      "Local push · "+(data.push?"enabled":"disabled")].join("   /   ");
  }).catch(()=>host.textContent="Could not check feed status");
}
function tracking(open,clock){
  const a=card("Carrier tracking & supplier ETAs",online?
    "Link an open PO to its tracking number or supplier shipment reference. Both feeds can update the same order. Use desk ID "+active+" in your connector.":
    "Open the local server to connect shipment feeds.");
  if(!online)return;
  node(a,"strong","Synced supplier file");
  node(a,"p","Ready means the CSV is readable locally. Check cloud permissions under Suppliers.");
  node(a,"div","","supplierPath").id="supplierFile";
  node(a,"p","Checking connectors…").id="directStatus";
  node(a,"div").id="connectorChecks";
  const legacy=node(a,"details");node(legacy,"summary","Other feeds and local push");
  node(legacy,"p","Checking connections…").id="feedHealth";feedStatus();
  if(!c.weekStart){node(a,"p","Set the planning Monday and time zone in Settings first.");return}
  if(open.length){
    const providers={"Supplier · synced CSV":"csv","DHL Express / Parcel":"dhl","Supplier · Google Sheets":"sheets",
      "Existing carrier feed":"feed","Existing supplier feed":"feed"};
    const fields=form(a,{id:["Tracking PO",open.map(p=>p.id)],connection:["Connector",Object.keys(providers)],
      reference:["Shipment reference"],sheet:["Spreadsheet URL or ID"]},
      "Link shipment",v=>save({...v,id:+v.id,source:v.connection.toLowerCase().includes("supplier")?"supplier":"carrier",
        provider:providers[v.connection],type:"tracking"}));
    const help=node(a,"p");
    fields.connection.onchange=()=>{
      const provider=providers[fields.connection.value];
      fields.sheet.required=provider==="sheets";
      fields.sheet.parentElement.style.display=fields.sheet.required?"":"none";
      help.textContent=({dhl:"Use your DHL tracking number. The server checks one tracking number every six minutes across all desks.",
        sheets:"Use a private sheet with a Shipments tab. Share it with your configured reader account. Checked every minute.",
        csv:"Use the synced supplier file shown above. Checked every five seconds. Ready means the local header is valid.",
        feed:"Use this for the existing JSON or push connector."})[provider];
      if(provider==="sheets"||provider==="csv"){
        node(help,"br");
        node(help,"span","Use one reference per shipment. Format observedAt and eta as text with a UTC offset, such as 2026-03-02T10:00:00-06:00. ");
        const link=node(help,"a","Download supplier template");
        link.href="data:text/csv;charset=utf-8,"+encodeURIComponent("reference,status,observedAt,eta\r\n");
        link.download=active+".csv";
      }
    };
    fields.connection.onchange();
    node(a,"p","While linked, this material uses stock and confirmed receipts only. The feed covers the entire outstanding quantity.");
    const links=open.flatMap(p=>Object.entries(p.tracking??{}).map(([source,ref])=>[p.id,p.supplier,p.connectors?.[source]?.provider==="feed"?source:p.connectors?.[source]?.provider??source,ref,td=>
      button(td,"Unlink",()=>save({type:"tracking",id:p.id,source,remove:true}))]));
    if(links.length)table(a,["PO","Supplier","Source","Reference",""],links);
  }
  deliverySummary();
  const history=d.purchases.flatMap(p=>(p.updates??[]).map(u=>({...u,po:p.id}))).sort((a,b)=>b.at-a.at);
  if(history.length)table(card("Latest delivery updates"),["PO","Source","Reference","Status","Observed","Previous arrival","New arrival"],
    history.slice(0,50).map(u=>[u.po,u.source,u.reference,u.status,clock.local(Math.floor(u.at/60000)),clock.local(u.before),u.after==null?"Pending":clock.local(u.after)]));
}
async function sharingCommand(command,name){
  try{
    const response=await api("/api/sharing",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({command,id:active,name})});
    const result=await response.json();
    if(!response.ok)throw Error(result);
    sharingStatus();
  }catch(err){notice(err.message)}
}
let sharingTicket=0;

async function sharingStatus(){
  const host=$("driveSession");
  if(!host)return;
  const ticket=++sharingTicket;
  try{
    const {google,account,error,connecting,page:loginPage,results,privateOnly,resumeVerified,audit=[],auditing,native,desktopAudit,lastProbe,pausedUntil,intervalMinutes}=await (await api("/api/sharing")).json();
    if(!host.isConnected||ticket!==sharingTicket)return;
    host.replaceChildren();
    node(host,"strong",account?"OneDrive · "+account:connecting?"Waiting for Microsoft authorization":native?"OneDrive desktop · Windows status only":"OneDrive cloud monitoring offline");
    if(connecting&&loginPage){
      const link=node(host,"a","Continue to Microsoft ↗");
      link.href=loginPage;link.target="_blank";link.rel="noopener noreferrer";link.style.color="#12634d";
      node(host,"small","Sign in through rclone using the account that syncs this folder. No device code is needed.");
    }
    if(error)node(host,"p",error);
    if(!connecting&&account){
      if(privateOnly)node(host,"span","Private mode · permission changes paused");
      if(pausedUntil)node(host,"span","Automatic checks paused until "+new Date(pausedUntil).toLocaleTimeString());
      else if(intervalMinutes)node(host,"span","Automatic checks every "+intervalMinutes+" min");
      if(resumeVerified)node(host,"span","Session restore verified");
      button(host,"Check all profiles",()=>sharingCommand("audit")).disabled=auditing;
      button(host,"Disconnect",()=>sharingCommand("disconnect")).disabled=auditing;
      if(lastProbe)node(host,"small","Drive checked "+new Date(lastProbe).toLocaleString());
    }
    if(audit.length){
      const panel=node(host,"div");panel.style.width="100%";
      node(panel,"strong",(desktopAudit?audit.filter(r=>r.message==="Windows reports unshared").length+" / "+audit.length+" unshared in Windows":audit.filter(r=>r.verified).length+" / "+audit.length+" private folders and CSVs verified")+(auditing?" · Checking…":""));
      table(panel,["Test profile","OneDrive access"],audit.map(r=>[r.name,r.message]));
    }
    if(!connecting&&!account){
      button(host,"Connect OneDrive in browser",()=>sharingCommand("private")).disabled=auditing;
      if(native)button(host,"Check Windows status",()=>sharingCommand("desktop")).disabled=auditing;
      node(host,"small","Cloud monitoring checks Microsoft sharing permissions. Windows status alone cannot confirm who has access.");
    }
    const g=$("googleSession");
    g.replaceChildren();
    if(google){
      node(g,"strong","Google Drive · "+(google.busy?"Checking…":google.overdue?"Overdue":google.connected?"Connected":"Offline"));
      const control=(title,action)=>{button(g,title,()=>sharingCommand("google-"+action)).disabled=google.busy||!!pausedUntil};
      if(!google.connected){
        control("Connect Google Drive","authorize");
        control("Retry saved connection",google.configured?"probe":"connect");
        if(google.page){
          const signIn=node(g,"a","Continue to Google ↗");
          signIn.href=google.page;signIn.target="_blank";signIn.rel="noopener noreferrer";
        }
        node(g,"small","Use the desktop account. Approve read-only metadata access only. A ten-profile audit runs after sign-in.");
      }else{
        control("Check Google Drive now","probe");
        control("Check all Google Drive profiles","audit");
        node(g,"small","Last connection check · "+new Date(google.lastProbe).toLocaleString());
        if(google.expiresAt)node(g,"small","Automatic renewal enabled · Current access token expires "+new Date(google.expiresAt).toLocaleString());
        if(google.lastRenewal)node(g,"small","Automatic renewal observed · "+new Date(google.lastRenewal).toLocaleString());
      }
      if(google.configured)control("Disconnect Google Drive","disconnect");
      if(google.error)node(g,"small",google.error);
      if(google.audit.length){
        const panel=node(g,"div");panel.style.width="100%";
        node(panel,"strong",google.audit.filter(r=>r.verified).length+" / "+google.audit.length+" Google Drive profiles verified");
        table(panel,["Test profile","Google Drive access"],google.audit.map(r=>[r.name,r.message]));
      }
    }
    for(const [i,name] of d.suppliers.entries()){
      const entry=d.supplierAccess?.find(e=>e.name===name);
      const r=results.find(v=>v.id===active&&v.name===name);
      const line=$("access"+i);
      if($("verify"+i).hidden)continue;
      if(Ops.supplierDrive(d,name)==="Google Drive"){
        const item=google?.results.find(v=>v.id===active&&v.name===name);
        line.className=google?.connected&&item?.verified?"verified":"";
        line.textContent=!google?.connected?"Connect Google Drive to verify access.":item?
          item.message+(item.checked?" · "+new Date(item.checked).toLocaleString():""):"Awaiting Google Drive check";
        $("verify"+i).disabled=!google?.connected||google.busy||!!pausedUntil;
        continue;
      }
      line.className=account&&r?.verified?"verified":"";
      line.textContent=!account&&!native?"Saved locally · Connect for cloud monitoring":!r?"Awaiting verification":!account&&!r.desktop?"Cloud verification offline":r.message+
        (r?.checked?" · "+new Date(r.checked).toLocaleString():"");
      $("verify"+i).disabled=(!account&&!native)||auditing||connecting;
    }
  }catch{
    if(!host.isConnected||ticket!==sharingTicket)return;
    host.textContent="Drive status unavailable.";
    $("googleSession").replaceChildren();
    d.suppliers.forEach((name,i)=>{
      $("access"+i).textContent="Verification unavailable";
      $("access"+i).className="";
      $("verify"+i).disabled=true;
    });
  }
}
function suppliers(){
  const drives=["OneDrive","Google Drive"];
  const a=card("Suppliers",online?"Each supplier gets a separate shipment folder. Enter authorized editor emails separated by commas, or leave blank to add a supplier without sharing.":"Start the local server to manage OneDrive access.");
  if(!online){
    node(a,"p",d.suppliers.join(" · "));
    form(a,{name:["Supplier name"]},"Add supplier",v=>save({...v,type:"supplier"}));
    return;
  }
  node(a,"div","","driveSession").id="driveSession";
  node(a,"div","","driveSession").id="googleSession";
  node(a,"small","Monitoring is read-only. Editor addresses stay on the roster. The desk never sends invitations or grants access.");
  const parse=text=>text?text.split(",").map(s=>s.trim()):[];
  const add=form(a,{name:["Supplier name"],drive:["Shipment folder",drives],emails:["Authorized emails (optional)"]},"Add supplier",v=>
    save({type:"supplier",name:v.name,drive:v.drive,...(v.emails?{editors:parse(v.emails)}:{})}));
  add.emails.required=false;
  add.emails.placeholder="buyer@example.com";
  // Offers the vendors' own spelling. Someone Purchasing Manager doesn't know can still be typed.
  fromPurchasing(({vendors})=>{
    const names=node(add.name.form,"datalist");names.id="vendorNames";
    for(const v of vendors)if(!d.suppliers.includes(v.name))names.append(new Option(v.name));
    add.name.setAttribute("list",names.id);
  });
  node(a,"p","Switching drives changes the active CSV. Existing files and permissions stay in place. Review access in both drives before switching.");
  d.suppliers.forEach((name,i)=>{
    const entry=d.supplierAccess?.find(e=>e.name===name);
    const panel=node(a,"section","","editorPanel");
    node(panel,"strong",name);
    if(d.shared?.vendors){
      const vendor=d.shared.vendors.find(v=>v.name===name);
      node(panel,"small",vendor?vendor.id+" in Purchasing Manager":"Not an active vendor in Purchasing Manager");
    }
    const drive=Ops.supplierDrive(d,name);
    const line=node(panel,"p","Checking access…");
    line.id="access"+i;line.setAttribute("role","status");
    const fields=form(panel,{drive:["Shipment folder for "+name,drives,drive],emails:["Editors for "+name,"text",entry?.editors.join(", ")??""]},"Save supplier",
      v=>save({type:"supplierAccess",name,drive:v.drive,editors:parse(v.emails)}));
    fields.emails.required=false;
    fields.emails.placeholder="No authorized editors";
    const retry=button(fields.emails.form,"Check access",()=>sharingCommand(drive==="Google Drive"?"google-probe":"verify",name));
    retry.id="verify"+i;retry.disabled=true;
    fields.drive.onchange=()=>{
      retry.hidden=true;
      line.textContent="Save to use "+fields.drive.value+". The previous file will stay in place.";
      line.className="";
    };
    fields.emails.addEventListener("input",()=>{retry.hidden=true;line.textContent="Unsaved changes";line.className=""});
  });
}
function purchasing(){
  const clock=deskClock(c);
  const timing=c.weekStart?{arrival:["Arrival","datetime-local"],arrivalZone:["Arrival zone",null,c.timeZone??"UTC"],
    fold:["Repeated hour",["first","second"]]}:{};
  const unused=Ops.spares(c);
  const items=c.items.filter(i=>!i.center&&!shared(i.name)&&!unused.has(i.name));
  const vendors=(d.shared?.vendors??[]).map(v=>v.name).filter(name=>!d.suppliers.includes(name));
  const sellers=[...new Set([...d.suppliers,...vendors])];
  sharedWarning();
  purchasingManager();
  suppliers();
  const b=card("Purchase proposals",d.shared?"Choose a supplier or one of Purchasing Manager's vendors to prepare orders. Early requirements may need expedited delivery.":
    "Add a supplier and purchased inputs to prepare orders. Early requirements may need expedited delivery.");
  let f;
  const requirement=r=>d.requirements.find(m=>m.item===r.name&&m.week===r.week)?.id??"—";
  table(b,["Requirement","Item ID","Component","Release week","Need week","Units",""],x.result.rows.filter(r=>r.net&&!r.make).map(r=>[
    requirement(r),itemId(r.name),r.name,r.release<now?"Overdue":dated(r.release),r.week<now?"Overdue":dated(r.week),r.net,td=>{
      if(shared(r.name))td.textContent="Order in Purchasing Manager";
      else if(sellers.length)button(td,"Prepare",()=>{
        f.item.value=r.name;f.item.onchange();f.qty.value=r.net;f.due.value=Math.max(now,r.week);f.placed.value=Math.max(now,r.release);
        dirty=true;f.supplier.focus();
      })
    }]));
  if(items.length&&sellers.length){
    f=form(card("New purchase order",(c.weekStart?"Optional arrival overrides Due week. The desk converts it to "+c.timeZone+".":"Set a Monday and time zone in Settings to enable exact arrivals.")),
      {supplier:["Supplier",sellers],item:["Item",items.map(i=>i.name)],placed:["Placed week",weeks,now],due:["Due week",weeks,now],
      qty:["Units","number",1],price:["Unit cost ("+c.currency+")","money",items[0].cost],...timing,
      ...(online&&c.weekStart?{supplierReference:["Synced CSV reference (optional)"]}:{})},"Record PO",v=>save({...v,placed:+v.placed,due:+v.due,type:"purchase"}));
    if(f.supplierReference)f.supplierReference.required=false;
    if(f.arrival){f.arrival.required=false;zoneField(f.arrivalZone)}
    f.item.onchange=()=>f.price.value=(items.find(i=>i.name===f.item.value).cost/100).toFixed(2);
  }
  const log=card("Purchase register","Receiving posts to current stock immediately. Cancelling closes only the unreceived balance.");
  table(log,["PO","Supplier","Item","Due","Desk arrival","Received / ordered","Unit cost","Status"],d.purchases.map(p=>[
    p.id,p.supplier,p.item,p.pendingETA?"Pending":"W"+p.due+(!p.cancelled&&p.received<p.qty&&p.due<now?" · Overdue":""),p.pendingETA?"Unknown":p.arrivalMinute==null?"Week start":clock.local(p.arrivalMinute),p.received+" / "+p.qty,cash(p.price),td=>{
      if(shared(p.item)&&!p.cancelled&&p.received<p.qty)node(td,"span","Not counted ");
      if(p.cancelled)td.textContent="Closed";
      else if(p.received===p.qty)td.textContent="Received";
      else button(td,"Cancel remainder",()=>{if(confirm("Close remaining quantity on PO "+p.id+"?"))save({type:"cancel",id:p.id})});
    }]));
  const open=ownOrders().filter(p=>!p.cancelled&&p.received<p.qty);
  tracking(open,clock);
  if(open.length&&c.weekStart){
    const edit=form(card("Update delivery","Apply a new arrival time to the remaining units."),
      {id:["Open PO",open.map(p=>p.id)],...timing},"Update arrival",v=>save({...v,id:+v.id,type:"arrival"}));
    zoneField(edit.arrivalZone);
  }
  if(open.length)form(log,{id:["PO number",open.map(p=>p.id)],location:["Receive at",d.locations],qty:["Units","number",1]},"Receive",v=>save({...v,id:+v.id,type:"receive"}));
}
const saleName=s=>s.source+" / "+Ops.receiptName(s);
function saleChanges(open){
  if(!d.sales.length)return;
  const names=list=>list.map((s,i)=>(i+1)+" · "+s.item+" · "+saleName(s));
  const a=card("Change a sale","The plan recalculates after each change. No payment is refunded and nothing is sent to the register.");
  if(open.length){
    node(a,"strong","Cancel open units");
    const list=names(open),left=s=>Ops.saleUnits(s)-s.filled;
    const f=form(a,{sale:["Sale to cancel",list],qty:["Units to cancel","number",left(open[0])],reason:["Cancellation reason"]},"Cancel units",v=>{
      const s=open[list.indexOf(v.sale)];
      save({type:"cancelSale",source:s.source,id:s.id,qty:v.qty,reason:v.reason});
    });
    f.sale.onchange=()=>f.qty.value=left(open[list.indexOf(f.sale.value)]);
  }
  const filled=d.sales.filter(s=>s.filled);
  if(filled.length){
    node(a,"strong","Return fulfilled units");
    node(a,"p","Stocked products go back to the location you choose. Post a stock movement out for damaged units.");
    const list=names(filled),outcomes=["Refunded","Still owed to customer"];
    let sources;
    const pick=form(a,{sale:["Sale to return",list],from:["Fulfillment source",[]],qty:["Units returned","number",1],outcome:["Outcome",outcomes],
      ...(filled.some(s=>c.products.find(p=>p.name===s.item).stocked)?{location:["Return to",d.locations]}:{}),reason:["Return reason"]},"Record return",v=>{
      const s=filled[list.indexOf(v.sale)],{shipment,line}=sources[v.from];
      save({type:"returnSale",source:s.source,id:s.id,shipment,line,qty:v.qty,refund:v.outcome===outcomes[0],location:v.location,reason:v.reason});
    });
    const hint=node(a,"p");
    pick.qty.min=1;
    pick.from.onchange=()=>pick.qty.max=sources[pick.from.value]?.qty??"";
    pick.sale.onchange=()=>{
      sources=Ops.returnSources(d,filled[list.indexOf(pick.sale.value)]);
      pick.from.replaceChildren();
      if(sources.length>1)pick.from.add(new Option("Choose a source",""));
      sources.forEach(({shipment,line,qty,review},i)=>{
        const name=shipment?(shipment+(line?" · line "+line:"")):review?"Earlier fulfillment":"Manual fulfillment";
        pick.from.add(new Option(name+" · "+n(qty)+(qty===1?" unit":" units"),i));
      });
      hint.textContent=sources.some(v=>v.review)?"Check earlier returns against your records before adjusting this sale.":
        sources.length>1?"For goods from different shipments, record one return per source.":"";
      pick.qty.value=1;
      pick.from.onchange();
    };
    pick.sale.onchange();
  }
  node(a,"strong","Correct a mistake");
  const all=d.sales.slice().reverse(),list=names(all);
  const f=form(a,{sale:["Sale to correct",list],item:["Correct product",c.products.map(p=>p.name)],week:["Correct week",weeks],
    qty:["Correct units","number"],price:["Correct price ("+c.currency+")","money"],reason:["Correction reason"]},"Save correction",v=>{
    const s=all[list.indexOf(v.sale)];
    save({type:"correctSale",source:s.source,id:s.id,item:v.item,week:+v.week,qty:v.qty,price:v.price,reason:v.reason});
  });
  f.sale.onchange=()=>{
    const s=all[list.indexOf(f.sale.value)];
    f.item.value=s.item;f.week.value=s.week;f.qty.value=Ops.saleUnits(s);f.price.value=(s.price/100).toFixed(2);
  };
  f.sale.onchange();
  const history=d.sales.flatMap(s=>(s.changes??[]).map(e=>({...e,sale:saleName(s)}))).sort((p,q)=>q.time.localeCompare(p.time));
  const describe=e=>e.type==="cancelSale"?"Cancelled "+n(e.qty):e.type==="returnSale"?"Returned "+n(e.qty)+(e.refund?" · Refunded":" · Still owed"):e.type==="returnCancelled"?"Return of "+n(e.qty)+" undone":
    Object.keys(e.after).filter(k=>e.after[k]!==e.before[k]).map(k=>{
      const show=v=>k==="price"?cash(v):k==="week"?"W"+v:typeof v==="number"?n(v):v;
      return ({item:"Product",week:"Week",qty:"Units",price:"Price"})[k]+" "+show(e.before[k])+" → "+show(e.after[k]);
    }).join(", ");
  if(history.length)table(card("Sale changes"),["Time","Sale","Change","Reason"],history.map(e=>[new Date(e.time).toLocaleString(),e.sale,
    describe(e)+(e.shipment?" · "+e.shipment+(e.line?" · line "+e.line:""):""),e.reason]));
}
let shipping={customers:[],waiting:[],problems:[]};
const buyerLabel=v=>v.id+" · "+v.name;
// Optional details that Shipping & Receiving and Ledger use.
function buyerFields(s={}){
  const known=shipping.customers,mine=known.find(v=>v.id===s.customer);
  return {...(known.length||s.customer?{customer:["Customer (optional)",["None",...known.map(buyerLabel),...(s.customer&&!mine?[s.customer]:[])],mine?buyerLabel(mine):s.customer??"None"]}:{}),
    shipTo:["Ship to (optional)",null,s.shipTo??""],orderReference:["Customer order (optional)",null,s.orderReference??""]};
}
const buyerValues=v=>({customer:v.customer&&v.customer!=="None"?v.customer.split(" · ")[0]:undefined,shipTo:v.shipTo,orderReference:v.orderReference});
function optionalBuyer(f){
  f.shipTo.required=f.orderReference.required=false;
  f.shipTo.maxLength=300;f.orderReference.maxLength=60;
  if(!f.customer)return;
  let filled="";
  f.customer.addEventListener("change",()=>{
    const address=(shipping.customers.find(v=>buyerLabel(v)===f.customer.value)?.address??"").replace(/\s*\n\s*/g,", ");
    if(!f.shipTo.value||f.shipTo.value===filled)f.shipTo.value=filled=address;
  });
}
// Refresh on a visit or when the server reports a change to the review queue.
function shippingStatus(){
  if(!online)return;
  api("/api/shipping").then(r=>r.json()).then(found=>{
    if(JSON.stringify(found)===JSON.stringify(shipping))return;
    shipping=found;
    if(page===3&&!dirty)render();
  }).catch(()=>{});
}
function shippingWarning(){
  if(!online)return;
  const host=node($("content"),"div");
  api("/api/shipping").then(r=>r.json()).then(({desk,waiting})=>{
    if(desk===active&&waiting.length&&host.isConnected)
      node(host,"p","Waiting for Shipping & Receiving records to be settled · "+waiting.map(v=>v.id).join(", ")+". See Sales & POS.","warn");
  }).catch(()=>{});
}
function shipmentCards(){
  if(!online||shipping.desk!==active)return;
  for(const p of shipping.problems)node($("content"),"p","Shared files could not be used · "+p+" The desk keeps the last records it read.","warn");
  for(const v of shipping.waiting){
    if(v.kind==="return"){returnCard(v);continue}
    const names=v.lines.map(l=>n(l.qty)+" × "+(d.sales.find(s=>s.signal===l.signal)?.item??l.item)+" ("+l.signal+")");
    const a=card(v.cancelled?"Cancelled shipment "+v.id:"Shipment "+v.id+" is not counted yet",v.reason);
    node(a,"p","Shipped "+v.date+" · "+names.join(", "));
    if(viewOnly())continue;
    if(v.cancelled){
      if(v.review)button(a,"Corrected by hand",()=>{
        if(confirm("Have you reconciled "+v.id+"? Closing it leaves stock and fulfilled units unchanged."))save({type:"shipment",shipment:v.id,recorded:true,cancelled:true});
      });
      continue;
    }
    if(d.locations.length>1)form(a,{location:["Taken from",d.locations]},"Count shipment",f=>save({type:"shipment",shipment:v.id,location:f.location}));
    else button(a,"Count shipment",()=>save({type:"shipment",shipment:v.id}));
    button(a,"Already recorded here",()=>{
      if(confirm("Close "+v.id+" without changing stock or fulfilled units? Use this when someone already recorded these units with Fulfill."))save({type:"shipment",shipment:v.id,recorded:true});
    });
  }
}
function returnCard(v){
  const items=v.lines.map(l=>({...l,name:d.sales.find(s=>s.signal===l.signal)?.item??l.item}));
  const a=card((v.cancelled?"Cancelled return ":"Customer return ")+v.id,v.reason);
  node(a,"p","Returned "+v.date+" · "+v.shipment+" · "+items.map(l=>"line "+l.line+" · "+n(l.qty)+" × "+l.name+(l.damaged?", "+n(l.damaged)+" damaged":"")+" ("+l.signal+")").join(", "));
  if(viewOnly())return;
  if(!v.cancelled){
    const outcomes=["Refunded","Still owed to customer"];
    const good=items.some(l=>l.qty>l.damaged&&c.products.find(p=>p.name===l.name)?.stocked);
    if(items.some(l=>l.damaged))node(a,"p","Damaged units stay out of stock.");
    form(a,{outcome:["Outcome",outcomes],...(good?{location:["Return to",d.locations]}:{})},"Count return",
      f=>save({type:"return",arrival:v.id,refund:f.outcome===outcomes[0],location:f.location}));
  }
  button(a,v.cancelled?"Corrected by hand":"Already recorded here",()=>{
    if(confirm(v.cancelled?"Close "+v.id+" without changing stock or fulfilled units?":
      "Match "+v.id+" to a manual return on "+v.shipment+"? Stock and fulfilled units will stay the same."))save({type:"return",arrival:v.id,recorded:true});
  });
}
function sales(){
  shippingStatus();
  shipmentCards();
  const a=card("Record sale","Sales are confirmed demand until fulfilled. Use a unique receipt ID per source.");
  optionalBuyer(form(a,{item:["Product",c.products.map(p=>p.name),selected],source:["Channel",null,"Store"],id:["Receipt ID"],week:["Demand week",weeks,now],qty:["Units","number",1],price:["Unit price ("+c.currency+")","money"],...buyerFields()},"Book sale",v=>save({...v,...buyerValues(v),week:+v.week,type:"sale"})));
  const log=card("Sales register","Only stocked products draw inventory at fulfillment.");
  table(log,["Demand ID","Channel","Receipt","Product","Week","Units","Filled","Cancelled","Value"],d.sales.slice().reverse().map(s=>[s.signal,s.source,Ops.receiptName(s),s.item,dated(s.week),Ops.saleUnits(s),s.filled,s.cancelled??0,cash(s.price*Ops.saleUnits(s))]));
  const open=d.sales.filter(s=>s.filled<Ops.saleUnits(s));
  if(open.length){
    const names=open.map((s,i)=>(i+1)+" · "+s.item+" · "+saleName(s));
    form(log,{sale:["Sale",names],...(c.products.some(p=>p.stocked)?{location:["From",d.locations]}:{}),qty:["Units","number",1]},"Fulfill",v=>{
      const s=open[names.indexOf(v.sale)];save({type:"fill",id:s.id,source:s.source,qty:v.qty,location:v.location});
    });
  }
  if(open.length){
    const list=open.map((s,i)=>(i+1)+" · "+s.item+" · "+saleName(s)),b=card("Customer and delivery","Shipping & Receiving sends each open sale to this customer and address. Sales with the same customer and customer order are packed together, so saving updates every open line of that order.");
    const pick=form(b,{sale:["Sale to send",list],...buyerFields(open[0])},"Save details",v=>{
      const s=open[list.indexOf(v.sale)];save({...buyerValues(v),type:"saleBuyer",source:s.source,id:s.id});
    });
    optionalBuyer(pick);
    // Sales finds its order by this reference, so it can't be changed here.
    const lock=s=>{pick.orderReference.readOnly=!!Ops.salesOrder(s);pick.orderReference.title=pick.orderReference.readOnly?"Set by Sales":""};
    lock(open[0]);
    pick.sale.addEventListener("change",()=>{
      const s=open[list.indexOf(pick.sale.value)],known=shipping.customers.find(v=>v.id===s.customer),value=known?buyerLabel(known):s.customer??"None";
      if(pick.customer){
        if(![...pick.customer.options].some(o=>o.value===value))pick.customer.add(new Option(value,value));
        pick.customer.value=value;
      }
      pick.shipTo.value=s.shipTo??"";pick.orderReference.value=s.orderReference??"";
      lock(s);
    });
  }
  saleChanges(open);
  const b=card("POS adapter",online?"POST /api/pos with a configured bearer token. A local connector must map transactions to this format, with prices in hundredths.":"Start node server.cjs for live POS intake.");
  node(b,"p",JSON.stringify({id:active,action:{source:"Counter",id:"sale-001",item:selected,qty:1,price:1200,week:1}}));
}
function signals(){
  const a=card("Order amplification","Weeks 1–"+c.observed+" · Alert threshold "+c.threshold+"×. Compare net placed PO quantities with sales translated through the bill of materials. Only include observed weeks. Short windows and lead times can distort this indicator.");
  form(a,{observed:["Observed through",weeks,c.observed],threshold:["Alert ratio","number",c.threshold]},"Update",v=>save({type:"config",config:{...c,observed:+v.observed,threshold:v.threshold}})).threshold.step="any";
  if(!x.signals.length)node(a,"p","Add purchased components in Settings to monitor upstream demand.");
  for(const s of x.signals){
    if(s.linked){card(s.name+" · Not measured","Purchasing Manager's shared files do not say when an order was placed, so this comparison is not available.");continue}
    const b=card(s.name+" · "+(s.ratio===null?"No sales variance":s.ratio.toFixed(2)+"×"),"Green shows component demand from all sales. Gold shows net supplier orders placed.");
    if(s.alert)node(b,"p","Review order timing, safety stock and batch sizes against actual sales.","warn");
    chart(b,s.downstream,s.upstream);
  }
}
// What is wrong with the budget taken from Ledger, on Overview and Financials.
function budgetWarning(){
  const b=d.ledgerBudget;
  if(!b)return;
  const host=node($("content"),"div");
  const say=text=>node(host,"p",text,"warn");
  if(!b.active)say("Ledger no longer shares "+b.id+". The desk keeps its last amount. Choose another budget in Financials.");
  else if(c.weekStart&&monday(now)>b.end)say(b.id+" ended on "+b.end+". Choose the next budget in Financials.");
  if(online)api("/api/budgets").then(r=>r.json()).then(({problems})=>{
    if(problems[active]&&host.isConnected)say("The budget from Ledger could not be read · "+problems[active]+" The desk keeps the last amount.");
  }).catch(()=>{});
}
const budgetLabel=b=>b.id+" · "+b.account+(b.name?" "+b.name:"")+" · "+b.start+" to "+b.end;
function ledgerBudget(a){
  const b=d.ledgerBudget;
  if(b){
    node(a,"p","Budget from Ledger · "+budgetLabel(b)+" · "+cash(b.amount)+". Change the amount in Ledger.");
    // Purchases carry no account here, so the desk can't leave out those from before the period.
    if(c.weekStart&&monday(1)<b.start)node(a,"p","This desk also counts purchases from its Week 1, "+monday(1)+", which is before this budget starts.","warn");
    if(!viewOnly())button(a,"Stop using Ledger's budget",()=>{
      if(confirm("Set the budget in this desk again? The amount stays as it is now. Ledger is not changed."))save({type:"budget",id:null});
    });
  }
  if(!online||viewOnly())return;
  const host=node(a,"div");
  api("/api/budgets").then(r=>r.json()).then(({budgets})=>{
    if(!host.isConnected||!budgets.length)return;
    form(host,{budget:["Budget in Ledger",budgets.map(b=>budgetLabel(b)+" · "+cash(b.amount))]},"Use Ledger's budget",v=>
      save({type:"budget",id:v.budget.split(" · ")[0]}));
  }).catch(()=>{});
}
function finance(){
  budgetWarning();
  metrics({"Booked sales":cash(x.revenue),"Standard margin":cash(x.margin),"Stock value":cash(x.inventory),"Budget left":cash(x.budgetLeft)});
  const a=card("Purchasing budget","Budget covers received and open purchases plus outstanding MRP proposals. Labor is shown separately.");
  ledgerBudget(a);
  form(a,{...!d.ledgerBudget&&{budget:["Budget ("+c.currency+")","money",c.budget]},rate:["Hourly labor ("+c.currency+")","money",c.rate],overtimeRate:["OT hourly ("+c.currency+")","money",c.overtimeRate??c.rate]},"Update costs",v=>save({type:"config",config:{...c,...v}}));
  table(a,["Measure",c.currency],[["Total committed",cash(x.committed)],["Still open",cash(x.outstanding)],["Additional proposals",cash(x.proposals)],["Planned labor",cash(x.labor)],["Overtime minutes",x.overtimeMinutes]]);
  const ratio=(v,t)=>t?(100*v/t).toFixed(1)+"%":"—";
  table(card("Product economics"),["Product","Unit cost","Sales","Standard margin","Units fulfilled"],x.stats.map(p=>[
    p.name,cash(p.standard),cash(p.revenue),cash(p.margin),ratio(sum(p.filled),sum(p.sold))]));
  const b=card("Operational KPIs","Standard margin uses all booked units at current BOM and labor rates. Capacity includes loaded work-center weeks only. A dash means no denominator.");
  table(b,["Measure","Result"],[["Booked margin",ratio(x.margin,x.revenue)],["Loaded capacity",ratio(sum(x.result.loads.map(l=>l.minutes)),sum(x.result.loads.map(l=>l.limit)))],["Overloaded center-weeks",x.result.loads.filter(l=>l.overload||l.minutes>l.limit).length]]);
}
let calendarCenter="";
function shiftCalendar(){
  const choose=card("Work center",c.weekStart?"Week 1 begins "+c.weekStart+" · "+c.timeZone+". Shift durations reflect local clock changes.":"Relative weeks · Set a planning Monday and time zone in Settings for dated runs.");
  const centers=Object.keys(c.capacity);
  if(!centers.includes(calendarCenter))calendarCenter=centers[0];
  const picker=select(node(choose,"label","Calendar center"),centers,calendarCenter);
  picker.onchange=()=>{calendarCenter=picker.value;go(page)};
  const center=calendarCenter;
  const current=c.calendars?.find(v=>v.center===center)??{center};
  const {shifts=[],exceptions=[],transitions=[],intervals=[]}=current;
  const weekdays=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
  const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  const duration=s=>s.start?(minute(s.end)-minute(s.start)+1440)%1440:s.minutes;
  const pattern=shifts.length?shifts:[{name:"Standard",minutes:c.capacity[center]}];
  const names=pattern.map(s=>s.name);
  const made=c.items.filter(i=>i.center===center);
  const update=patch=>save({type:"config",config:{...c,calendars:[...(c.calendars??[]).filter(v=>v.center!==center),{...current,...patch}]}});
  const loads=x.result.loads.filter(l=>l.center===center);
  const rows=loads.flatMap(l=>(l.shifts??[]).map(b=>({week:l.week,...b})));
  metrics({"Recurring regular min":n(sum(pattern.map(duration))),"Overtime used":n(sum(rows.map(b=>b.overtimeUsed))),
    "Setup & changeover":n(sum(loads.map(l=>l.setup+l.change))),"Shift shortfall":n(sum(rows.map(b=>b.overload)))});
  const shiftsCard=card("Recurring shifts","Use local time. An earlier end means the next day. Overtime extends the shift. The first custom shift replaces the weekly default. Save the same name to update it.");
  table(shiftsCard,["Shift","Day","Start","End","Regular","Allowed overtime",""],pattern.map(s=>[s.name,weekdays[s.day-1]??"Legacy",s.start??"—",s.end??"—",duration(s),s.overtime??0,td=>{
    button(td,"Edit",()=>{
      shiftForm.name.value=s.name;shiftForm.day.value=weekdays[s.day-1]??weekdays[0];
      shiftForm.start.value=s.start??"08:00";shiftForm.end.value=s.end??"16:00";shiftForm.overtime.value=s.overtime??0;
      dirty=true;shiftForm.start.focus();
    });
    if(shifts.length)button(td,"Remove",()=>update({shifts:shifts.filter(v=>v!==s)}));
    else td.textContent="Weekly default";
  }]));
  const shiftForm=form(shiftsCard,{name:["Shift name"],day:["Weekday",weekdays],start:["Shift start","time","08:00"],end:["Shift end","time","16:00"],overtime:["Allowed overtime","number",0]},"Save shift",v=>{
    v.day=weekdays.indexOf(v.day)+1;
    update({shifts:shifts.some(s=>s.name===v.name)?shifts.map(s=>s.name===v.name?v:s):[...shifts,v]});
  });
  const timed=pattern.filter(s=>s.start).map(s=>s.name);
  if(timed.length){
    const breaks=card("Intrashift downtime","Add a recurring break or a one-week outage. Overlapping intervals count once. Each unit must fit between stops.");
    table(breaks,["Week","Shift","From","Until",""],intervals.map(i=>[i.week||"Every week",i.shift,i.start,i.end,td=>
      button(td,"Remove",()=>update({intervals:intervals.filter(v=>v!==i)}))]));
    form(breaks,{week:["Downtime week",["Every week",...weeks]],shift:["Downtime shift",timed],
      start:["Downtime start","time","12:00"],end:["Downtime end","time","12:30"]},"Add interval",v=>
      update({intervals:[...intervals,{...v,week:v.week==="Every week"?0:+v.week}]}));
  }
  const ex=card("Downtime & overtime","One exception per shift and week. Overtime replaces the recurring allowance. Downtime minutes block time from the shift start. Use intervals above for a stop later in the shift.");
  table(ex,["Week","Shift","Downtime","Overtime cap",""],exceptions.map(e=>[e.week,e.shift,e.downtime,e.overtime,td=>
    button(td,"Remove",()=>update({exceptions:exceptions.filter(v=>v!==e)}))]));
  const edit=form(ex,{week:["Exception week",weeks],shift:["Exception shift",names],downtime:["Downtime minutes","number",0],
    overtime:["Overtime cap","number",pattern[0].overtime??0]},"Save exception",v=>update({
      exceptions:[...exceptions.filter(e=>e.week!==+v.week||e.shift!==v.shift),{...v,week:+v.week}]
    }));
  edit.shift.onchange=()=>edit.overtime.value=pattern.find(s=>s.name===edit.shift.value).overtime??0;
  const setup=card("Setup & changeover","Setup applies at the start of each item run. Switching items within a shift also costs changeover minutes. Directional overrides replace the default.");
  form(setup,{changeover:["Default changeover","number",current.changeover??0]},"Save changeover",update);
  if(!made.length){node(setup,"p","Assign an item to this center in Settings to schedule work.");return}
  const items=made.map(i=>i.name);
  const setupForm=form(setup,{item:["Setup item",items],minutes:["Setup minutes","number",made[0].setup??0]},"Save setup",v=>
    save({type:"config",config:{...c,items:c.items.map(i=>i.name===v.item?{...i,setup:v.minutes}:i)}}));
  setupForm.item.onchange=()=>setupForm.minutes.value=made.find(i=>i.name===setupForm.item.value).setup??0;
  if(items.length>1){
    table(setup,["From","To","Minutes",""],transitions.map(t=>[t.from,t.to,t.minutes,td=>
      button(td,"Remove",()=>update({transitions:transitions.filter(v=>v!==t)}))]));
    form(setup,{from:["From item",items],to:["To item",items,items[1]],minutes:["Switch minutes","number",0]},"Save override",v=>
      update({transitions:[...transitions.filter(t=>t.from!==v.from||t.to!==v.to),v]}));
  }
  const locks=card("Locked production orders","Lock a quantity to its start week and shift. Fixed work reserves time before flexible production. Unlocking removes the reservation and recalculates demand.");
  showConflicts(locks);
  table(locks,["Order","Item","Units","Start","Shift","Pinned time","Finish",""],x.input.locks.filter(l=>l.center===center).map(l=>[
    l.id,l.item,l.qty,"W"+l.start,l.shift,l.at||"Automatic","W"+l.finish,td=>button(td,"Unlock",()=>save({type:"unlock",id:l.id}))]));
  const fields=form(locks,{id:["Production order ID"],item:["Order item",items],qty:["Order units","number",1],
    start:["Start week",weeks,now],shift:["Order shift",names],at:["Optional start","time"]},"Lock order",v=>save({...v,start:+v.start,type:"lock"}));
  fields.at.required=false;
  const details=card("Shift schedule","Active weeks only. Start includes changeover and setup. Processing begins at the next timestamp. Legacy blocks use consecutive minutes from Monday midnight.");
  table(details,["Week","Shift","Regular available","Downtime","OT used / available","Load","Shortfall"],rows.map(b=>[
    b.week,b.name,b.regular,b.downtime,b.overtimeUsed+" / "+(b.limit-b.regular),b.used,b.overload]));
  table(details,["Week","Shift","Item","Units","Start","Processing start","End","Setup","Switch","Processing","Order"],rows.flatMap(b=>b.runs.map(r=>[
    b.week,b.name,r.name,r.qty,...(r.times??[r.start,r.processingStart,r.end].map(clockLabel)),r.setup,r.change,r.run,td=>{
      if(r.lock)td.textContent=r.lock;
      else button(td,"Prepare lock",()=>{
        fields.item.value=r.name;fields.qty.value=r.qty;fields.start.value=b.week;fields.shift.value=b.name;
        fields.at.value=b.timed?(r.times?.[0].slice(11,16)??clockLabel(r.start).slice(-5)):"";fields.id.value="";fields.id.focus();dirty=true;
      });
    }])));
}
function showConflicts(parent){
  for(const issue of x.result.conflicts??[])node(parent,"p","Locked order "+issue.id+" · "+issue.reason,"warn");
  if(x.result.conflicts?.length)node(parent,"p","Locked output remains in the plan. Resolve these conflicts before relying on downstream dates.");
  if(!x.result.allocations&&x.input.locks.length)node(parent,"p","Review only shows fixed runs without checking material feasibility. Use automatic scheduling to check locks.","warn");
}
function settings(){
  const update=config=>save({type:"config",config});
  const dates=form(card("Planning calendar","Choose the Monday of Week 1 and an IANA zone. Shifts and locks follow local time. Exact deliveries retain their original instant."),
    {weekStart:["Week 1 Monday","date",c.weekStart??localMonday()],timeZone:["Desk time zone",null,c.timeZone??Intl.DateTimeFormat().resolvedOptions().timeZone]},
    "Save calendar",v=>update({...c,...v}));
  zoneField(dates.timeZone);
  form(card("Current week","New work and purchases start in this week or later. Record finished output and unlock completed orders before moving forward. Earlier forecasts lapse. Unfilled orders stay due."),
    {week:["Plan from week",weeks,now]},"Set current week",v=>save({type:"week",week:+v.week}));
  const policyOptions=card("Automatic rescheduling","The desk splits batches and tries earlier weeks before placing late work. Select Review only to compare the original requirements. Proposed purchases require enough supplier lead time.");
  const keys=(labels,label)=>Object.keys(labels).find(k=>labels[k]===label);
  form(policyOptions,{rule:["Scheduling rule",Object.values(ranking),ranking[c.policy?.rule??"due"]],
    supply:["Material availability",Object.values(sourcing),sourcing[c.policy?.supply??"planned"]]},
    "Save scheduling",v=>update({...c,policy:{rule:keys(ranking,v.rule),supply:keys(sourcing,v.supply)}}));
  form(card("Planning horizon","Choose 1–520 weeks. New weeks start at zero. Keep all recorded sales, purchases and nonzero forecasts inside the horizon."),
    {horizon:["Weeks","number",c.horizon]},"Resize horizon",v=>update(Ops.resize(c,v.horizon)));
  const policy=card("Product settings","Priority 1 is highest and 100 is lowest. The default is 50. Save one product at a time. Forecast quantities include fulfilled sales.");
  const p=chooseProduct(policy);
  const root=c.items.find(i=>i.name===p.name);
  const planFields={strategy:["Production strategy",["MTS","MTO","ATO","ETO"],p.strategy],
    priority:["Product priority","number",p.priority??50],
    approval:["Engineering",["Pending","Approved"],p.approved?"Approved":"Pending"],
    center:["Work center",Object.keys(c.capacity),root.center]};
  weeks.forEach(w=>planFields["w"+w]=["Forecast W"+w,"number",p.forecast[w-1]]);
  const controls=form(policy,planFields,"Save plan",v=>update({...c,
    items:c.items.map(i=>i===root?{...i,center:v.center}:i),
    products:c.products.map(q=>q!==p?q:{...p,priority:v.priority,strategy:v.strategy,approved:v.approval==="Approved",forecast:weeks.map(w=>v["w"+w])})}));
  controls.priority.min=1;controls.priority.max=100;
  const strip=node(policy,"div","","forecast");
  controls.w1.parentElement.before(strip);
  weeks.forEach(w=>strip.append(controls["w"+w].parentElement));
  const parts=c.items.filter(i=>!c.products.some(q=>q.name===i.name));
  const partFields=Object.fromEntries(parts.map((i,j)=>["part"+j,[i.name+" per unit","number",root.parts?.[i.name]??0]]));
  const bom=v=>Object.fromEntries(parts.map((i,j)=>[i.name,v["part"+j]]).filter(([,qty])=>qty>0));
  const materials=card("Bill of materials · "+p.name,"Use the same component on multiple products to share inventory and purchasing. A zero removes it here. A component no product uses stays on the desk if it has stock or orders. To take others off, use Remove under Item policies.");
  if(parts.length)form(materials,partFields,"Save materials",v=>update({...c,items:c.items.map(i=>i===root?{...i,parts:bom(v)}:i)}));
  const pick=node(materials,"div");
  fromPurchasing(({items})=>{
    const label=i=>i.id+" · "+i.name,free=items.filter(i=>!c.items.some(j=>j.id===i.id));
    if(!free.length)return;
    node(pick,"strong","From Purchasing Manager");
    form(pick,{item:["Item in Purchasing Manager",free.map(label)],qty:["Per unit","number",1],lead:["Lead weeks","number",1]},"Add from Purchasing Manager",v=>{
      const {id,name,cost}=free.find(i=>label(i)===v.item);
      if(c.items.some(i=>i.name===name))throw Error(name+" is already on this desk with another item ID. Set its ID to "+id+" under Item policies.");
      update({...c,items:[...c.items.map(i=>i===root?{...i,parts:{...i.parts,[name]:v.qty}}:i),{name,id,cost,lead:v.lead}]});
    });
    node(pick,"strong","Not in Purchasing Manager");
  });
  form(materials,{name:["New purchased item"],qty:["Per unit","number",1],cost:["Cost ("+c.currency+")","money",0],lead:["Lead weeks","number",1]},"Add component",v=>update({...c,
    items:[...c.items.map(i=>i===root?{...i,parts:{...i.parts,[v.name]:v.qty}}:i),{name:v.name,cost:v.cost,lead:v.lead}]}));
  const add=card("Add product","Starts with the selected product’s material quantities. Edit them below or set them to zero for a service.");
  form(add,{name:["Product name"],unit:["Unit",null,p.unit],mode:["Fulfillment",["Stock","Service"],p.stocked?"Stock":"Service"],
    strategy:["Strategy",["MTS","MTO","ATO","ETO"],p.strategy],center:["Center",Object.keys(c.capacity),root.center],
    minutes:["Minutes per unit","number",root.minutes],lead:["Lead weeks","number",root.lead],...partFields},
    "Add product",v=>{
      const product={name:v.name,unit:v.unit,stocked:v.mode==="Stock",forecast:weeks.map(()=>0),strategy:v.strategy,approved:false};
      const item={name:v.name,center:v.center,minutes:v.minutes,lead:v.lead,parts:bom(v)};
      update({...c,products:[...c.products,product],items:[...c.items,item]});
    });
  const supply=card("Item policies","Set lead times and safety levels. For made items, update minutes per unit. An item can be renamed or removed until it has stock, orders or sales. Set each item ID to the matching SKU in Purchasing Manager.");
  const unused=Ops.spares(c);
  for(const item of c.items){
    const panel=node(supply,"div");
    node(panel,"strong",item.name);
    if(unused.has(item.name))node(panel,"p","Not used by any product. The plan leaves it out.");
    const locked=Ops.recorded({...d,config:c},item.name);
    const fields={...!locked&&{name:["Item name",null,item.name]},id:["Item ID",null,item.id],lead:["Lead weeks","number",item.lead],safety:["Safety units","number",item.safety??0]};
    if(item.center)fields.minutes=["Minutes per unit","number",item.minutes];
    else if(shared(item.name)?.cost)node(panel,"p","Cost from Purchasing Manager · "+cash(item.cost));
    else fields.cost=["Unit cost ("+c.currency+")","money",item.cost];
    form(panel,fields,"Update item",({name=item.name,...v})=>{
      const next={...c,items:c.items.map(i=>i===item?{...i,...v}:i)};
      if(selected===item.name)selected=name;
      update(name===item.name?next:Ops.renameItem(next,item.name,name));
    });
    if(!locked&&!viewOnly())button(panel,"Remove "+item.name,()=>{
      let next;
      try{next=Ops.removeItem({...d,config:c},item.name)}catch(e){notice(e.message);window.scrollTo(0,0);return}
      const others=c.items.filter(i=>i!==item&&!next.items.some(j=>j.name===i.name));
      if(confirm("Remove "+item.name+(others.length?" and the parts only it uses ("+others.map(i=>i.name).join(", ")+")":"")+"?"))update(next);
    });
  }
  const centers=card("Weekly capacity","These are fallback minutes. Named recurring shifts in Shift calendar replace this capacity for their center.");
  for(const [center,minutes] of Object.entries(c.capacity)){
    form(centers,{minutes:[center+" · minutes","number",minutes]},"Update capacity",v=>save({type:"config",config:{...c,capacity:{...c.capacity,[center]:v.minutes}}}));
  }
  form(centers,{name:["New center"],minutes:["Weekly minutes","number",2400]},"Add center",v=>{
    if(!v.name||Object.hasOwn(c.capacity,v.name))throw Error("Choose a unique center name");
    update({...c,capacity:{...c.capacity,[v.name]:v.minutes}});
  });
  backups();
  outbox();
  const a=card("Desk configuration","Set profile, unit, MTS / MTO / ATO / ETO, forecast, approval, cost and capacity. Use integer hundredths for money, minutes for processing, and weeks for lead times. Stock and receipts come from the ledgers.");
  node(a,"p","Desk ID · "+active+"   |   Available profiles · "+profiles.map(p=>p.id).join(", "));
  const f=node(a,"form"),input=node(f,"textarea");input.value=JSON.stringify(c,null,2);input.setAttribute("aria-label","Configuration JSON");
  node(f,"button","Save settings").type="submit";
  f.onsubmit=e=>{e.preventDefault();try{save({type:"config",config:JSON.parse(input.value)})}catch(err){notice(err.message)}};
}
function render(){
  d=records.find(r=>r.id===active)?.data;
  if(d)d=online?Ops.upgrade(d):Ops.openDesk(d);
  if(!d)page=-1;
  if(d){
    localStorage.setItem("deskId",active);c=Ops.normalize(d.config);x=Ops.analyze(d);
    weeks=Array.from({length:c.horizon},(_,i)=>i+1);now=c.currentWeek??1;
    if(!c.products.some(p=>p.name===selected))selected=c.products[0].name;
    $("planner").href="planning.html#desk";
  }
  $("desk").replaceChildren();$("nav").replaceChildren();$("content").replaceChildren();
  records.forEach(r=>$("desk").add(new Option(r.data.config.name+" · "+r.id,r.id,false,r.id===active)));
  if(d)pages.forEach((title,i)=>{if(online||i<8)button($("nav"),title,()=>go(i)).className=i===page?"active":""});
  $("title").textContent=pages[page]||"New business";
  $("help").href="help.html#"+(helpTopics[page]??"start");
  $("context").textContent=page===-1?"WORKSPACE SETUP":c.name+" · "+c.profile+" · "+c.horizon+" weeks"+" · "+c.currency;
  if(page===-1)setup();else [overview,inventory,purchasing,sales,signals,finance,settings,shiftCalendar,people][page]();
  // The page behind this button needs a desk to show.
  if(online&&!session.required)$("account").hidden=!d;
  if(!signedOut()) {
    const owner=session.user?.id??"local";
    globalThis.suiteDrafts?.start(["Demand Desk",owner,active],{
      active:()=>!signedOut()&&(session.user?.id??"local")===owner,
      root:()=>$("content"),
      context:()=>page===8?null:{page,selected,version:records.find(r=>r.id===active)?.version},
      open(saved){
        if(saved.version!==records.find(r=>r.id===active)?.version||
           !Number.isInteger(saved.page)||saved.page < -1||saved.page>7)return false;
        page=saved.page;selected=saved.selected;render();return true;
      },
      after(){dirty=true}
    });
  }
  if(viewOnly()&&page!==8){
    for(const b of $("content").querySelectorAll("button[type=submit]")){b.disabled=true;b.title="Your role can view the desk but not change it."}
  }
}
function sync(){refresh().catch(e=>notice(e.message))}
$("connection").textContent=online?"Connecting…":"Browser storage only";
if(location.hash==="#suppliers")page=pages.indexOf("Purchasing");
startSession().then(()=>refresh(true)).then(()=>{
  if(online){
    setInterval(()=>{if(!document.hidden&&$("feedHealth"))feedStatus()},15000);
    let currentStream;
    listen=()=>{
      currentStream?.close();
      const stream=currentStream=new EventSource("/api/events");
      stream.addEventListener("shipping",()=>{
        if(page!==0&&page!==3)return;
        if(dirty){notice("Shipping records changed. Finish your edits, then reopen Sales & POS to review them.");return}
        if(page===3)shippingStatus();
        else render();
      });
      stream.onmessage=()=>{$("connection").textContent="Live · Local server";sync();feedStatus();window.refreshPermissions?.()};
      // A closed stream means the session ended. The next request asks the person to sign in.
      stream.onerror=()=>{$("connection").textContent="Reconnecting…";if(stream.readyState===2)sync()};
    };
    window.addEventListener("suite-reconnected",()=>{
      if(!signedOut()){listen();sync()}
    });
    listen();
  }else window.addEventListener("storage",sync);
}).catch(e=>notice(e.message));
