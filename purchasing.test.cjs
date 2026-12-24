// Reads files written by Purchasing Manager's own code (fixtures/purchasing) and files built here,
// and checks that a connected desk plans with them and never with altered ones.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {createHash}=require("node:crypto");
const {once}=require("node:events");
const Ops=require("./core/operations.js");
const {reader,select}=require("./purchasing.cjs");
const start=require("./server.cjs");
const site=JSON.parse(fs.readFileSync(path.join(__dirname,"docs","alignment","site.example.json"),"utf8"));
const sample=path.join(__dirname,"fixtures","purchasing");
const config={name:"Bikes",unit:"bike",profile:"manufacture",stocked:true,currency:"USD",observed:4,threshold:1.5,
  weekStart:"2027-01-04",timeZone:"America/Chicago",strategy:"MTS",approved:false,budget:1e7,rate:6000,
  forecast:[0,0,0,0,100,0],capacity:{Shop:10000},
  items:[{name:"Bike",id:"BIKE",lead:0,minutes:10,center:"Shop",parts:{Wheel:2,Bell:1}},
    {name:"Wheel",id:"WHEEL-26",lead:1,cost:2500},{name:"Bell",id:"BELL",lead:1,cost:300}]};
const folder=t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"desk-purchasing-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
};
// Publishes batches the way the shared rules describe.
function publisher(dir){
  fs.mkdirSync(dir,{recursive:true});
  const files=[],revs=new Map(),counts={};
  return (type,...records)=>{
    const seq=counts[type]=(counts[type]??0)+1;
    const body=records.map(r=>{
      const key=type+r.id,rev=(revs.get(key)??0)+1;revs.set(key,rev);
      return JSON.stringify({spec:"0.2.0",site:site.site,module:"purchasing",type,id:r.id,rev,at:"2027-01-04T12:00:00Z",by:"u-1",
        record:{...r,updated_at:"2027-01-04T12:00:00Z",updated_by:"u-1"}})+"\n";
    }).join("");
    const name=`purchasing.${type}.${String(seq).padStart(6,"0")}.jsonl`;
    fs.writeFileSync(path.join(dir,name),body);
    files.push({name,bytes:Buffer.byteLength(body),sha256:createHash("sha256").update(body).digest("hex"),records:records.length});
    fs.writeFileSync(path.join(dir,"manifest.json"),JSON.stringify({spec:"0.2.0",site:site.site,module:"purchasing",files}));
    return name;
  };
}
const vendor={id:"VEN-0001",status:"active",name:"Example Rim Co.",terms_days:30};
const wheel={id:"WHEEL-26",status:"active",name:"26 inch wheel",base_unit:"ea",tracking:"quantity",default_vendor:null,standard_cost:2500,currency:"USD"};
const stock=(qty,available=qty,bin="A")=>({id:"WHEEL-26@MAIN/"+bin,status:"active",item:"WHEEL-26",warehouse:"MAIN",bin,qty,available});
const order=(id,status,due_date,qty,received_qty=0,line={})=>({id,status,vendor:"VEN-0001",requisition:null,author:"u-1",approvers:[],due_date,
  lines:[{line:1,item:"WHEEL-26",qty,price:2500,currency:"USD",mr:null,received_qty,...line}]});
const connect=(data,records)=>Ops.change(data,{type:"purchasing",shared:select(records,data,site)});
const need=(data,name)=>Ops.analyze(data).result.rows.filter(r=>r.name===name&&r.net).map(r=>[r.week,r.net]);

test("files written by Purchasing Manager give the desk its stock and open orders",()=>{
  const {items}=select(reader(sample,site)(),Ops.create(config),site);
  assert.deepEqual(Object.keys(items),["WHEEL-26"]);
  const {name,unit,stock,held,orders}=items["WHEEL-26"];
  // 40 on hand, then 50 and 5 received.
  assert.deepEqual([name,unit,stock,held],["26 inch wheel","ea",95,0]);
  assert.deepEqual(orders.map(o=>[o.vendor,o.status,o.due,o.qty,o.received,o.price]),
    [["Example Rim Co.","partially_received","2027-01-25",80,50,2500],["Example Rim Co.","closed_short","2027-01-25",20,5,2500]]);
});

test("a connected desk plans with shared stock and orders and its own for other items",t=>{
  const dir=folder(t),put=publisher(dir),read=reader(dir,site);
  put("vendor",vendor);put("item",wheel);put("stock_balance",stock(40),stock(9,0,"HOLD"));
  put("purchase_order",order("PO-0001","issued","2027-01-20",50),order("PO-0002","pending_approval","2027-01-20",500),
    order("PO-0003","cancelled","2027-01-20",70),order("PO-0004","received","2026-12-01",10,10));
  let d=Ops.create(config);
  d=Ops.change(d,{type:"adjust",item:"Wheel",qty:7,location:"Main",direction:"in",reason:"Count"});
  d=Ops.change(d,{type:"adjust",item:"Bell",qty:30,location:"Main",direction:"in",reason:"Count"});
  assert.deepEqual(need(d,"Wheel"),[[5,193]]);
  const on=connect(d,read());
  // 200 needed, 40 free and 50 on the way. Held stock, unapproved and cancelled orders do not count.
  assert.deepEqual(need(on,"Wheel"),[[5,110]]);
  assert.deepEqual(need(on,"Bell"),[[5,70]]);
  const x=Ops.analyze(on),item=x.input.items[1];
  assert.deepEqual([item.stock,item.receipts,item.arrivals],[40,{3:50},[{week:3,at:2880,qty:50}]]);
  // The order received before Week 1 is outside this desk's budget.
  assert.deepEqual([x.outstanding,x.committed],[125000,125000]);
  assert.equal(x.signals.find(s=>s.name==="Wheel").linked,true);
  assert.equal(Ops.change(on,{type:"purchasing",shared:select(read(),on,site)}),on);
  const off=Ops.change(on,{type:"purchasing",shared:null});
  assert.deepEqual(need(off,"Wheel"),[[5,193]]);
});

test("late and distant orders, and one due later in the week",t=>{
  const dir=folder(t),put=publisher(dir),read=reader(dir,site);
  put("vendor",vendor);put("item",wheel);put("stock_balance",stock(0));
  put("purchase_order",order("PO-0001","in_transit","2026-12-20",5),order("PO-0002","issued","2027-06-01",6),order("PO-0003","issued","2027-01-29",7));
  const item=Ops.analyze(connect(Ops.create(config),read())).input.items[1];
  assert.deepEqual(item.receipts,{1:5,4:7});
  assert.deepEqual(item.arrivals,[{week:4,at:4*1440,qty:7}]);
});

test("stock and orders kept in Purchasing Manager cannot be recorded in the desk",t=>{
  const dir=folder(t),put=publisher(dir),read=reader(dir,site);
  put("item",wheel);
  let d=Ops.create(config);
  d=Ops.change(d,{type:"supplier",name:"Rims"});
  const buy={type:"purchase",supplier:"Rims",placed:1,due:3,qty:5,price:2500};
  d=Ops.change(d,{...buy,item:"Wheel"});
  d=connect(d,read());
  const refused=a=>assert.throws(()=>Ops.change(d,a),/kept in Purchasing Manager/);
  refused({...buy,item:"Wheel"});
  refused({type:"receive",id:1,qty:1,location:"Main"});
  refused({type:"arrival",id:1,arrival:"2027-01-20T09:00"});
  refused({type:"tracking",id:1,source:"supplier",reference:"R",provider:"csv"});
  refused({type:"adjust",item:"Wheel",qty:1,location:"Main",direction:"in",reason:"Count"});
  assert.equal(Ops.analyze(d).outstanding,0);
  assert.equal(Ops.change(d,{type:"cancel",id:1}).purchases[0].cancelled,true);
  Ops.change(d,{...buy,item:"Bell"});
  assert.throws(()=>Ops.change(d,{type:"config",config:{...d.config,currency:"EUR"}}),/Preserve recorded/);
});

test("altered, missing and foreign files are refused",t=>{
  const dir=folder(t),fresh=()=>{
    fs.rmSync(dir,{recursive:true,force:true});
    const put=publisher(dir);
    put("vendor",vendor);put("item",wheel);put("stock_balance",stock(1));
    return {put,last:put("stock_balance",stock(2))};
  };
  const bad=pattern=>assert.throws(()=>reader(dir,site)(),pattern);
  const manifest=change=>{
    const file=path.join(dir,"manifest.json"),m=JSON.parse(fs.readFileSync(file));change(m);fs.writeFileSync(file,JSON.stringify(m));
  };
  assert.throws(()=>reader(path.join(dir,"none"),site)(),/has not shared any files/);
  let {put,last}=fresh();
  const read=reader(dir,site);
  assert.equal(read().stock_balance[0].qty,2);
  fs.appendFileSync(path.join(dir,last)," ");
  assert.throws(read,/000002.*changed after it was written/);
  ({last}=fresh());fs.rmSync(path.join(dir,last));bad(/it is missing/);
  fresh();manifest(m=>m.files.splice(2,1));bad(/file 000001 is missing before it/);
  fresh();manifest(m=>{m.site="other"});bad(/another site/);
  fresh();manifest(m=>{m.spec="0.3.0"});bad(/cannot read its format/);
  fresh();manifest(m=>{m.files[0].name="../../secret"});bad(/an entry is not valid/);
  fresh();fs.writeFileSync(path.join(dir,"manifest.json"),"{");bad(/could not be read/);
  for(const [record,why] of [[stock(-1),/quantity is not valid/],[stock(1,2),/quantity is not valid/],[{...stock(1),status:"lost"},/status/]]){
    ({put}=fresh());put("stock_balance",record);bad(why);
  }
  ({put}=fresh());put("purchase_order",order("PO-0001","issued","2027-01-20",1.5));bad(/PO-0001: a quantity or price/);
  ({put}=fresh());put("purchase_order",order("PO-0001","issued","soon",1));bad(/due date/);
  // Kinds the desk does not use, and files still being written, are left alone.
  ({put}=fresh());put("receipt",{id:"GR-0001"});fs.writeFileSync(path.join(dir,"x.partial"),"half");
  assert.equal(reader(dir,site)().item.length,1);
});

test("another currency and a desk without a calendar are refused",t=>{
  const dir=folder(t),put=publisher(dir),read=reader(dir,site);
  put("item",wheel);
  assert.throws(()=>select(read(),Ops.create({...config,currency:"EUR"}),site),/uses EUR and Purchasing Manager uses USD/);
  const {weekStart,timeZone,...undated}=config;
  assert.throws(()=>select(read(),Ops.create(undated),site),/Week 1 Monday/);
});

test("the server connects one desk, follows new files and keeps the last figures on a problem",async t=>{
  const root=folder(t),dir=path.join(root,"outbox","purchasing");
  t.mock.method(console,"error",()=>{});
  const server=start(":memory:",0,"pos",{dataRoot:root});
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close()});
  const origin="http://127.0.0.1:"+server.address().port;
  const get=async url=>(await fetch(origin+url)).json();
  const desk=async id=>(await get("/api/desks")).find(r=>r.id===id);
  const post=async(id,action)=>{
    const r=await fetch(origin+"/api/desks",{method:"POST",headers:{"Content-Type":"application/json",origin},
      body:JSON.stringify({id,version:(await desk(id))?.version??0,action})});
    return [r.status,await r.json()];
  };
  await post("a",{type:"create",config});await post("b",{type:"create",config});
  assert.match((await get("/api/purchasing")).error,/site\.json/);
  fs.writeFileSync(path.join(root,"site.json"),JSON.stringify(site));
  assert.match((await get("/api/purchasing")).error,/not shared any files/);
  const put=publisher(dir);
  put("vendor",vendor);put("item",wheel);put("stock_balance",stock(40));
  assert.deepEqual(await get("/api/purchasing"),{connected:null,ready:true});
  // Figures sent by a page are ignored.
  const forged={items:{"WHEEL-26":{name:"x",unit:"ea",stock:999,held:0,orders:[]}}};
  assert.equal((await post("a",{type:"purchasing",connect:true,shared:forged}))[0],200);
  assert.equal((await desk("a")).data.shared.items["WHEEL-26"].stock,40);
  assert.match((await post("b",{type:"purchasing",connect:true}))[1],/Desk a already uses/);
  // A register cannot connect or disconnect a desk.
  const pos=await fetch(origin+"/api/pos",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer pos"},
    body:JSON.stringify({id:"a",action:{type:"purchasing",connect:false}})});
  assert.equal(pos.status,400);
  put("stock_balance",stock(12));
  const saved=await desk("a");
  await post("a",{type:"config",config:{...saved.data.config,budget:5}});
  assert.equal((await desk("a")).data.shared.items["WHEEL-26"].stock,12);
  const last=put("stock_balance",stock(3));
  fs.appendFileSync(path.join(dir,last),"x");
  await post("a",{type:"config",config:{...saved.data.config,budget:6}});
  assert.equal((await desk("a")).data.shared.items["WHEEL-26"].stock,12);
  assert.match((await get("/api/purchasing")).error,/changed after it was written/);
  // The change record says who connected the desk and which figures came from the files.
  const {changes}=await get("/api/changes?desk=a");
  const entries=changes.filter(e=>e.action==="purchasing");
  assert.deepEqual(entries.map(e=>[e.user_name,e.source.kind]),[["Purchasing Manager","import_file"],["Not signed in","screen"]]);
  assert.deepEqual(entries[0].after.shared.items,{"WHEEL-26":{stock:12}});
  // With export files on, new stock changes the requirement the desk publishes.
  const wanted=()=>{
    const out=path.join(root,"outbox","desk");
    return fs.readdirSync(out).filter(n=>n.includes("material_requirement")).sort()
      .flatMap(n=>fs.readFileSync(path.join(out,n),"utf8").trimEnd().split("\n").map(JSON.parse)).filter(r=>r.record.item==="WHEEL-26").at(-1).record;
  };
  const files=async command=>{
    const r=await fetch(origin+"/api/outbox",{method:"POST",headers:{"Content-Type":"application/json",origin},body:JSON.stringify({command,id:"a"})});
    assert.equal(r.status,200,await r.clone().text());
  };
  await files("enable");
  assert.equal(wanted().qty,188);
  // Purchasing Manager must know its stock was already subtracted.
  assert.equal(wanted().stock_from,"purchasing");
  fs.rmSync(dir,{recursive:true});
  const newer=publisher(dir);
  newer("item",wheel);newer("stock_balance",stock(30));
  await post("a",{type:"config",config:{...saved.data.config,budget:7}});
  await files("publish");
  assert.equal(wanted().qty,170);
  // A new item ID takes effect with the same save.
  fs.rmSync(dir,{recursive:true});
  const again=publisher(dir);
  again("item",wheel);again("stock_balance",stock(8));
  const config2=structuredClone((await desk("a")).data.config);
  config2.items[1].id="RIM";config2.items[2].id="WHEEL-26";
  await post("a",{type:"config",config:config2});
  const {data}=await desk("a");
  assert.deepEqual(Ops.analyze(data).input.items.map(i=>i.stock),[0,0,8]);
  assert.equal((await post("a",{type:"purchasing",connect:false}))[0],200);
  assert.equal((await desk("a")).data.shared,undefined);
  await files("publish");
  assert.equal(wanted().stock_from,"desk");
  assert.equal((await post("b",{type:"purchasing",connect:true}))[0],200);
});

test("a running server picks up new files by itself",async t=>{
  const dir=folder(t),{startPurchasing}=require("./purchasing.cjs");
  fs.writeFileSync(path.join(dir,"site.json"),JSON.stringify(site));
  const put=publisher(path.join(dir,"outbox","purchasing"));
  put("item",wheel);put("stock_balance",stock(1));
  const row={id:"a",version:1,data:Ops.create(config)};
  const watch=startPurchasing({root:dir,desks:()=>[row],write:(r,data)=>{r.data=data},every:10});
  t.after(watch.close);
  row.data=Ops.change(row.data,watch.action("a",row.data,true));
  put("stock_balance",stock(6));
  const keep=setInterval(()=>{},5);t.after(()=>clearInterval(keep));
  for(let i=0;i<200&&row.data.shared.items["WHEEL-26"].stock!==6;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(row.data.shared.items["WHEEL-26"].stock,6);
});

test("costs come from Purchasing Manager, and an item it has not priced keeps the desk's cost",t=>{
  const dir=folder(t),put=publisher(dir),read=reader(dir,site);
  put("item",{...wheel,standard_cost:3100},{...wheel,id:"BELL",name:"Brass bell",standard_cost:0});
  const costs=d=>d.config.items.slice(1).map(i=>i.cost);
  let d=connect(Ops.create(config),read());
  assert.deepEqual(costs(d),[3100,300]);
  // 200 wheels and 100 bells proposed.
  assert.equal(Ops.analyze(d).proposals,200*3100+100*300);
  // A cost typed over it does not stick, but the unpriced item can still be edited.
  const typed=structuredClone(d.config);
  typed.items[1].cost=1;typed.items[2].cost=350;
  d=Ops.change(d,{type:"config",config:typed});
  assert.deepEqual(costs(d),[3100,350]);
  put("item",{...wheel,standard_cost:3300});
  d=connect(d,read());
  assert.deepEqual(costs(d),[3300,350]);
  assert.deepEqual(costs(Ops.change(d,{type:"purchasing",shared:null})),[3300,350]);
  put("item",{...wheel,currency:"EUR"});
  assert.throws(()=>connect(d,read()),/WHEEL-26 is priced in EUR/);
  put("item",{...wheel,standard_cost:-1});
  assert.throws(read,/WHEEL-26: the item's cost is not valid/);
});

test("a part picked by mistake can be removed until Purchasing Manager has orders for it",t=>{
  const dir=folder(t),put=publisher(dir),read=reader(dir,site);
  put("item",wheel);put("stock_balance",stock(5));
  let d=connect(Ops.create(config),read());
  const without=Ops.removeItem(d,"Wheel");
  assert.deepEqual(Ops.change(d,{type:"config",config:without}).config.items.map(i=>i.name),["Bike","Bell"]);
  put("purchase_order",order("PO-0001","issued","2027-01-20",50));
  d=connect(d,read());
  assert.throws(()=>Ops.removeItem(d,"Wheel"),/stays on the desk/);
  assert.throws(()=>Ops.change(d,{type:"config",config:without}),/Preserve recorded/);
});

test("a vendor from Purchasing Manager can be ordered from without being added first",t=>{
  const dir=folder(t),put=publisher(dir),read=reader(dir,site);
  put("item",wheel);put("vendor",vendor,{...vendor,id:"VEN-0002",name:"Gone Ltd",status:"inactive"});
  const buy=supplier=>({type:"purchase",supplier,item:"Bell",placed:1,due:2,qty:5,price:300});
  const alone=Ops.create(config);
  assert.throws(()=>Ops.change(alone,buy(vendor.name)),/Choose a purchased item and supplier/);
  let d=connect(alone,read());
  assert.deepEqual(d.shared.vendors,[{id:"VEN-0001",name:"Example Rim Co."}]);
  assert.deepEqual(d.suppliers,[]);
  assert.throws(()=>Ops.change(d,buy("Gone Ltd")),/Choose a purchased item and supplier/);
  d=Ops.change(Ops.change(d,buy(vendor.name)),buy(vendor.name));
  assert.deepEqual(d.suppliers,["Example Rim Co."]);
  assert.deepEqual(d.purchases.map(p=>p.supplier),["Example Rim Co.","Example Rim Co."]);
  // The supplier stays for its orders when the desk goes back to working alone.
  assert.deepEqual(Ops.change(d,{type:"purchasing",shared:null}).suppliers,["Example Rim Co."]);
});

test("an order cancelled in Purchasing Manager does not stop an unused part's desk from updating",t=>{
  const dir=folder(t),put=publisher(dir),read=reader(dir,site);
  put("item",wheel);put("vendor",vendor);put("stock_balance",stock(5));
  put("purchase_order",order("PO-0001","issued","2027-01-20",50));
  let d=connect(Ops.create(config),read());
  d=Ops.change(d,{type:"config",config:{...d.config,items:d.config.items.map(i=>i.name==="Bike"?{...i,parts:{Bell:1}}:i)}});
  assert.deepEqual([...Ops.spares(d.config)],["Wheel"]);
  assert.equal(Ops.analyze(d).committed,50*order("PO-0001","issued","2027-01-20",50).lines[0].price);
  put("purchase_order",order("PO-0001","cancelled","2027-01-20",50));
  d=connect(d,read());
  assert.equal(Ops.recorded(d,"Wheel"),false);
  assert.equal(Ops.analyze(d).committed,0);
  assert.deepEqual(Ops.change(d,{type:"config",config:Ops.removeItem(d,"Wheel")}).config.items.map(i=>i.name),["Bike","Bell"]);
});

test("the connected desk is offered active items and vendors only",async t=>{
  const dir=folder(t),{startPurchasing}=require("./purchasing.cjs");
  fs.writeFileSync(path.join(dir,"site.json"),JSON.stringify(site));
  const put=publisher(path.join(dir,"outbox","purchasing"));
  put("item",wheel,{...wheel,id:"SEAT",name:"Saddle",standard_cost:1800},{...wheel,id:"OLD",status:"inactive"});
  put("vendor",vendor,{...vendor,id:"VEN-0002",name:"Gone Ltd",status:"inactive"});
  const row={id:"a",version:1,data:Ops.create(config)};
  const watch=startPurchasing({root:dir,desks:()=>[row],write:(r,data)=>{r.data=data}});
  t.after(watch.close);
  assert.equal(watch.status().items,undefined);
  row.data=Ops.change(row.data,watch.action("a",row.data,true));
  watch.refresh();
  const {items,vendors}=watch.status();
  assert.deepEqual(items,[{id:"WHEEL-26",name:"26 inch wheel",unit:"ea",cost:2500},{id:"SEAT",name:"Saddle",unit:"ea",cost:1800}]);
  assert.deepEqual(vendors,[{id:"VEN-0001",name:"Example Rim Co."}]);
});
