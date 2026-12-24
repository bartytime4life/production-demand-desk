// Reads the files the other apps share, as described in docs/alignment/outbox.md, and keeps
// the stock and orders of a desk connected to Purchasing Manager up to date. Nothing here writes to that folder.
// A file that breaks a rule is refused, and the desk then keeps the last figures it could trust.
const fs=require("node:fs");
const path=require("node:path");
const {createHash}=require("node:crypto");
const {readSite}=require("./dataroot.cjs");
const Ops=require("./core/operations.js");

const spec=name=>JSON.parse(fs.readFileSync(path.join(__dirname,"docs","alignment",name+".json"),"utf8"));
const shapes=spec("records"),statuses=spec("statuses").records,ids=spec("ids");
const number=new RegExp(ids.pattern),sku=new RegExp(ids.other_formats.item.pattern);
const sources={
  purchasing:{name:"Purchasing Manager",kinds:["vendor","item","stock_balance","purchase_order"]},
  shipping:{name:"Shipping & Receiving",kinds:["shipment","arrival"]},
  ledger:{name:"Ledger",kinds:["customer"]}
};
const whole=n=>Number.isSafeInteger(n)&&n>=0;
const text=s=>typeof s==="string"&&s.length>0&&s.length<=500;
const object=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
class Refused extends Error{}
const need=(ok,reason)=>{if(!ok)throw new Refused(reason)};
const reason=e=>e instanceof Refused?e.message:"it could not be read";

// Refuse a record this version of the desk could misread.
function check(kind,r){
  need([...shapes.common,...shapes.records[kind]].every(f=>Object.hasOwn(r,f)),"a required field is missing");
  // Stock balances and budgets have no status list of their own. They use the item's.
  need(statuses[["stock_balance","budget"].includes(kind)?"item":kind].includes(r.status),"its status is not one of the shared ones");
  if(kind==="customer")need(text(r.name)&&typeof r.address==="string"&&r.address.length<=500,"the customer has no name or address");
  if(kind==="budget"){
    need(typeof r.account==="string"&&RegExp(ids.other_formats.account.pattern).test(r.account),"its account is not valid");
    need([r.period_start,r.period_end].every(v=>typeof v==="string"&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v)))&&
      r.period_start<=r.period_end,"its period is not valid");
    need(whole(r.amount),"its amount is not valid");
  }
  if(kind==="shipment"){
    need(Array.isArray(r.lines)&&r.lines.length,"it has no lines");
    for(const l of r.lines){
      need(object(l)&&shapes.records.shipment_line.every(f=>Object.hasOwn(l,f)),"a line is missing a field");
      need(whole(l.line)&&whole(l.qty)&&l.qty,"a quantity is not a whole number");
      need(sku.test(l.item)&&(l.demand_signal===null||number.test(l.demand_signal)),"a line has no valid number");
    }
    need(new Set(r.lines.map(l=>l.line)).size===r.lines.length,"two lines have the same number");
  }
  if(kind==="arrival"){
    need(typeof r.arrived_date==="string"&&/^\d{4}-\d\d-\d\d$/.test(r.arrived_date),"the arrival date is not valid");
    if(r.kind==="customer_return"){
      need(r.purchase_order===null&&/^SH-\d{4,9}$/.test(r.shipment),"the original shipment is missing or invalid");
      need(Ops.validReturnLines(r.lines),"use each return and shipment line once, with positive whole line numbers");
    }
    need(Array.isArray(r.lines)&&r.lines.length,"it has no lines");
    for(const l of r.lines){
      need(object(l)&&shapes.records.arrival_line.every(f=>Object.hasOwn(l,f)),"a line is missing a field");
      need(whole(l.qty)&&l.qty&&whole(l.damaged_qty)&&l.damaged_qty<=l.qty,"a quantity is not a whole number");
      need(r.kind!=="customer_return"||(sku.test(l.item)&&number.test(l.demand_signal)),"a line has no valid item or sale number");
    }
  }
  if(kind==="vendor")need(text(r.name),"the vendor has no name");
  if(kind==="item"){
    need(text(r.name)&&text(r.base_unit),"the item has no name or unit");
    need(whole(r.standard_cost)&&r.standard_cost<=1e9,"the item's cost is not valid");
  }
  if(kind==="stock_balance")need(sku.test(r.item)&&whole(r.qty)&&whole(r.available)&&r.available<=r.qty,"a quantity is not valid");
  if(kind!=="purchase_order")return;
  need(number.test(r.vendor),"the vendor's number is not valid");
  need(/^\d{4}-\d\d-\d\d$/.test(r.due_date)&&Number.isFinite(Date.parse(r.due_date)),"the due date is not valid");
  need(Array.isArray(r.lines)&&r.lines.length,"it has no lines");
  for(const l of r.lines){
    need(object(l)&&shapes.records.purchase_order_line.every(f=>Object.hasOwn(l,f)),"a line is missing a field");
    need([l.line,l.qty,l.price,l.received_qty].every(whole),"a quantity or price is not a whole number");
    need(l.item===null||sku.test(l.item),"an item ID is not valid");
  }
}

// Returns a function giving the newest version of every record, or throwing the reason it cannot.
function reader(folder,site,source="purchasing",kinds=sources[source].kinds){
  const {name:app}=sources[source];
  const fileName=RegExp("^"+source+"\\.([a-z]+(?:_[a-z]+)*)\\.(\\d{6})\\.jsonl$");
  let seen=new Map();
  function manifest(){
    let data;
    try{data=JSON.parse(fs.readFileSync(path.join(folder,"manifest.json"),"utf8"))}
    catch(e){throw Object.assign(Error(e.code==="ENOENT"?app+" has not shared any files yet.":"manifest.json could not be read."),{absent:e.code==="ENOENT"})}
    try{
      need(object(data)&&Array.isArray(data.files),"it is not a list of files");
      need(data.module===source,"it belongs to another module");
      need(data.site===site.site,"it belongs to another site");
      // A later 0.2.x only adds. Anything else could mean something different.
      need(/^0\.2\.\d+$/.test(data.spec),"this version of the desk cannot read its format");
      return data.files.map(entry=>{
        const [,kind,seq]=fileName.exec(entry?.name)??[];
        need(kind&&whole(entry.bytes)&&typeof entry.sha256==="string","an entry is not valid");
        return {...entry,kind,seq:+seq};
      }).filter(f=>kinds.includes(f.kind)).sort((a,b)=>a.seq-b.seq);
    }catch(e){throw Error("manifest.json was refused: "+reason(e)+".")}
  }
  function rows({name,kind,bytes,sha256,records}){
    const file=path.join(folder,name);
    const stat=fs.statSync(file,{throwIfNoEntry:false});
    need(stat,"it is missing");
    const mark=[sha256,stat.size,stat.mtimeMs].join();
    if(seen.get(name)?.mark===mark)return seen.get(name).rows;
    const content=fs.readFileSync(file);
    need(content.length===bytes&&createHash("sha256").update(content).digest("hex")===sha256,"its contents changed after it was written");
    const rows=content.toString("utf8").replace(/\n$/,"").split("\n").map(line=>{
      const {site:from,module,type,id,rev,record}=JSON.parse(line)??{};
      need(from===site.site&&module===source&&type===kind,"a line belongs somewhere else");
      need(text(id)&&whole(rev)&&object(record)&&record.id===id,"a line has no valid number");
      need(kind==="stock_balance"||(kind==="item"?sku:number).test(id),"a line has no valid number");
      try{check(kind,record)}catch(e){throw new Refused(id+": "+reason(e))}
      return {id,rev,record};
    });
    need(rows.length===records,"it holds a different number of records than listed");
    seen.set(name,{mark,rows});
    return rows;
  }
  return ()=>{
    const found=Object.fromEntries(kinds.map(k=>[k,new Map()])),expected={},files=manifest();
    for(const f of files){
      expected[f.kind]=(expected[f.kind]??0)+1;
      try{
        need(f.seq===expected[f.kind],"file "+String(expected[f.kind]).padStart(6,"0")+" is missing before it");
        for(const row of rows(f))if(!(found[f.kind].get(row.id)?.rev>=row.rev))found[f.kind].set(row.id,row);
      }catch(e){throw Error(f.name+" was refused: "+reason(e)+".")}
    }
    const names=new Set(files.map(f=>f.name));
    seen=new Map([...seen].filter(([name])=>names.has(name)));
    return Object.fromEntries(kinds.map(k=>[k,[...found[k].values()].map(r=>r.record)]));
  };
}

// The part of the records that one desk plans with: its purchased items, matched by item ID.
function select(records,data,site){
  const c=Ops.normalize(data.config);
  if(c.currency!==site.currency)throw Error("This desk uses "+c.currency+" and Purchasing Manager uses "+site.currency+".");
  if(!c.weekStart)throw Error("Set the Week 1 Monday in Settings first.");
  const wanted=new Set(c.items.filter(i=>!i.center).map(i=>i.id));
  const vendors=new Map(records.vendor.map(v=>[v.id,v.name])),items={};
  for(const i of records.item)if(i.status==="active"&&wanted.has(i.id)){
    if(i.currency!==c.currency)throw Error(i.id+" is priced in "+i.currency+", and this desk uses "+c.currency+".");
    items[i.id]={name:i.name,unit:i.base_unit,cost:i.standard_cost,stock:0,held:0,orders:[]};
  }
  for(const b of records.stock_balance){
    const item=Object.hasOwn(items,b.item)?items[b.item]:null;
    if(item&&b.status==="active"){item.stock+=b.available;item.held+=b.qty-b.available}
  }
  for(const o of records.purchase_order)for(const l of o.lines){
    const item=l.item!==null&&Object.hasOwn(items,l.item)?items[l.item]:null;
    if(!item)continue;
    if(l.currency!==c.currency)throw Error(o.id+" is in "+l.currency+", and this desk uses "+c.currency+".");
    const waiting=[...Ops.inbound,"draft","pending_approval"].includes(o.status)&&l.qty>l.received_qty;
    // Purchases from before Week 1 are outside this desk's budget.
    if(waiting||(l.received_qty&&o.due_date>=c.weekStart))
      item.orders.push({id:o.id,line:l.line,vendor:vendors.get(o.vendor)??o.vendor,status:o.status,due:o.due_date,
        qty:l.qty,received:l.received_qty,price:l.price});
  }
  // A fixed order keeps an unchanged desk from being saved again.
  for(const item of Object.values(items))item.orders.sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id)||a.line-b.line);
  return {items:Object.fromEntries(Object.entries(items).sort(([a],[b])=>a<b?-1:1)),vendors:choices(records).vendors};
}

// What a person can pick from instead of typing it again.
function choices({item,vendor}){
  const active=rows=>rows.filter(r=>r.status==="active").sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
  return {items:active(item).map(({id,name,base_unit,standard_cost})=>({id,name,unit:base_unit,cost:standard_cost})),
    vendors:active(vendor).map(({id,name})=>({id,name}))};
}

function startPurchasing({root,desks,write,every=15000,paused=()=>false}){
  let error=null,checked=null,site=null,read=null,list={items:[],vendors:[]};
  function records(){
    if(!root)throw Error("Set DESK_DATA_ROOT to the folder Purchasing Manager uses first.");
    const now=readSite(root);
    if(!now)throw Error("Add site.json to the shared data folder first.");
    if(now.site!==site?.site)read=reader(path.join(root,"outbox","purchasing"),now);
    site=now;
    return read();
  }
  const connected=()=>desks().find(r=>r.data.shared);
  // Brings the connected desk up to date. On a problem it keeps its last figures.
  function refresh(){
    if(paused())return;
    const row=connected();
    if(!row){error=null;checked=null;return}
    try{
      const found=records(),shared=select(found,row.data,site);
      const next=Ops.change(row.data,{type:"purchasing",shared});
      if(next!==row.data)write(row,next);
      list=choices(found);
      error=null;checked=Date.now();
    }catch(e){
      if(error!==e.message)console.error("Purchasing Manager: "+e.message);
      error=e.message;
    }
  }
  // The action the desk applies. The figures come from the files, never from the page.
  function action(id,data,connect){
    if(!connect)return {type:"purchasing",shared:null};
    const other=desks().find(r=>r.data.shared&&r.id!==id);
    if(other)throw Error("Desk "+other.id+" already uses Purchasing Manager. Stop it there first.");
    const found=records();
    return {type:"purchasing",shared:select(found,Ops.upgrade(data),site)};
  }
  function status(){
    const row=connected();
    if(row)return {connected:row.id,error,checked,...list};
    try{records();return {connected:null,ready:true}}
    catch(e){return {connected:null,ready:false,error:e.message}}
  }
  refresh();
  const timer=root&&setInterval(refresh,every);
  if(timer)timer.unref();
  return {refresh,action,status,close:()=>{if(timer)clearInterval(timer)}};
}
module.exports={reader,select,startPurchasing};
