const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {createHash}=require("node:crypto");
const {once}=require("node:events");
const {DatabaseSync}=require("node:sqlite");
const Ops=require("./core/operations.js");
const {records}=require("./outbox.cjs");
const start=require("./server.cjs");
const spec=name=>JSON.parse(fs.readFileSync(path.join(__dirname,"docs","alignment",name),"utf8"));
const shapes=spec("records.json"),statuses=spec("statuses.json").records,ids=spec("ids.json"),site=spec("site.example.json");
const config={name:"Export",unit:"unit",profile:"manufacture",stocked:true,currency:"USD",observed:4,threshold:1.5,
  weekStart:"2027-01-04",timeZone:"America/Chicago",
  strategy:"MTO",approved:false,budget:1e6,rate:6000,forecast:[0,0,0,5],capacity:{Shop:1000},
  items:[{name:"Kit",lead:1,minutes:10,center:"Shop",parts:{Frame:1}},{name:"Frame",lead:1,minutes:5,center:"Shop",parts:{Tube:2}},
    {name:"Tube",lead:1,cost:100}]};
const sale=(id,args)=>({type:"sale",source:"Shop",id,item:"Kit",qty:10,week:4,price:2000,...args});
const make=(...actions)=>actions.reduce(Ops.change,Ops.create(config));
const of=(list,type)=>list.filter(r=>r.type===type).map(r=>({id:r.id,...r.record}));

test("records use dates, item IDs and shared statuses, and requirements name their demand",()=>{
  let d=make(sale("a"),sale("b",{qty:5}),sale("c",{week:3,qty:1}));
  let list=records(d);
  assert.deepEqual(of(list,"demand_signal").map(r=>[r.id,r.kind,r.item,r.qty,r.due_date,r.status]),[
    ["DS-0002","sale","KIT",10,"2027-01-25","confirmed"],["DS-0003","sale","KIT",5,"2027-01-25","confirmed"],
    ["DS-0004","sale","KIT",1,"2027-01-18","confirmed"],["DS-0001","forecast","KIT",5,"2027-01-25","draft"]]);
  // MTO ignores the forecast. The Week 3 sale is late: its tubes cannot arrive before Week 2.
  const needs=()=>of(records(d),"material_requirement");
  assert.deepEqual(needs(),[{id:"MR-0001",item:"TUBE",qty:32,need_date:"2027-01-11",release_date:"2027-01-04",
    sources:["DS-0002","DS-0003","DS-0004"],status:"open",stock_from:"desk"}]);
  for(const r of list)assert.ok(statuses[r.type].includes(r.record.status),r.record.status);
  const set=change=>{d=Ops.change(d,{type:"config",config:{...d.config,...change}})};
  // Shown without capacity limits, each week's tubes trace straight back from the due week.
  set({policy:{rule:"review"}});
  assert.deepEqual(needs().map(m=>[m.need_date,m.qty,m.sources]),
    [["2027-01-11",30,["DS-0002","DS-0003"]],["2027-01-04",2,["DS-0004"]]]);
  // A forecast is a source only for what it adds to booked sales.
  for(const [forecast,sources] of [[5,["DS-0002","DS-0003"]],[20,["DS-0001","DS-0002","DS-0003"]]])for(const rule of ["review","due"]){
    set({policy:{rule},products:d.config.products.map(p=>({...p,strategy:"MTS",forecast:[0,0,0,forecast]}))});
    const m=needs().find(m=>m.need_date==="2027-01-11");
    assert.deepEqual(m.sources.filter(id=>id!=="DS-0004"),sources,rule);
  }
});
test("parts bought ahead for a forecast name it, and safety stock names nothing",()=>{
  let d=Ops.create({...config,strategy:"ATO",items:config.items.map(i=>i.name==="Tube"?{...i,safety:3}:i)});
  const needs=()=>of(records(d),"material_requirement").map(m=>[m.qty,m.sources]);
  for(const rule of ["due","review"]){
    d=Ops.change(d,{type:"config",config:{...d.config,policy:{rule}}});
    assert.ok(needs().some(([,s])=>s.join()==="DS-0001"),rule+JSON.stringify(needs()));
  }
  d=Ops.change(d,{type:"config",config:{...d.config,policy:{rule:"due"},products:d.config.products.map(p=>({...p,forecast:[0,0,0,0]}))}});
  assert.ok(needs().length);
  for(const [qty,sources] of needs())assert.deepEqual([qty,sources],[3,[]]);
});
test("a sale's status and date follow what happens to it",()=>{
  let d=make({type:"adjust",item:"Kit",qty:20,location:"Main",direction:"in",reason:"Count"},sale("a",{week:undefined,date:"2027-01-27"}));
  const signal=()=>of(records(d),"demand_signal")[0];
  assert.equal(signal().due_date,"2027-01-27");
  d=Ops.change(d,{type:"cancelSale",source:"Shop",id:"a",qty:4,reason:"Fewer"});
  assert.deepEqual([signal().qty,signal().status],[6,"confirmed"]);
  d=Ops.change(d,{type:"correctSale",source:"Shop",id:"a",item:"Kit",week:3,qty:6,price:2000,reason:"Earlier"});
  assert.equal(signal().due_date,"2027-01-18");
  const filled=Ops.change(d,{type:"fill",source:"Shop",id:"a",qty:6,location:"Main"});
  assert.equal(of(records(filled),"demand_signal")[0].status,"fulfilled");
  d=Ops.change(d,{type:"cancelSale",source:"Shop",id:"a",qty:6,reason:"Off"});
  assert.deepEqual([signal().qty,signal().status],[10,"cancelled"]);
});
test("sales and forecasts say what still has to be built, and when",()=>{
  const plan=[sale("a"),sale("b",{qty:5}),sale("c",{week:3,qty:1})];
  const set=(d,change)=>Ops.change(d,{type:"config",config:{...d.config,...change}});
  const item=(d,change)=>set(d,{items:d.config.items.map(i=>i.name==="Kit"?{...i,...change}:i)});
  const product=(d,change)=>set(d,{products:d.config.products.map(p=>({...p,...change}))});
  const builds=d=>Object.fromEntries(of(records(d),"demand_signal").filter(r=>r.builds)
    .map(r=>[r.id,r.builds.map(b=>[b.qty,b.start_date?.slice(5)??null,b.finish_date?.slice(5)??null])]));
  const d=make(...plan),run=n=>[n,"01-18","01-25"];
  // The Week 3 sale is late, because its tubes cannot arrive before Week 2.
  assert.deepEqual(builds(d),{"DS-0002":[run(10)],"DS-0003":[run(5)],"DS-0004":[run(1)]});
  // Kits on the shelf go to the earliest sale first, but the safety stock stays.
  const stocked=Ops.change(d,{type:"adjust",item:"Kit",qty:6,location:"Main",direction:"in",reason:"Count"});
  assert.deepEqual(builds(stocked),{"DS-0002":[run(5)],"DS-0003":[run(5)]});
  assert.deepEqual(builds(item(stocked,{safety:4})),{"DS-0002":[run(9)],"DS-0003":[run(5)]});
  // Units without room in the plan, or on engineering hold, have no dates.
  assert.deepEqual(builds(set(d,{capacity:{Shop:60}})),
    {"DS-0002":[run(5),[5,null,null]],"DS-0003":[[5,null,null]],"DS-0004":[run(1)]});
  assert.deepEqual(builds(product(d,{strategy:"ETO"}))["DS-0002"],[[10,null,null]]);
  // A forecast is built only for what booked sales leave open.
  assert.deepEqual(builds(product(d,{strategy:"MTS",forecast:[0,0,0,20]}))["DS-0001"],[run(5)]);
  assert.deepEqual(builds(Ops.change(Ops.create({...config,stocked:false}),sale("a"))),{});
  assert.deepEqual(builds(Ops.change(stocked,{type:"adjust",item:"Kit",qty:10,location:"Main",direction:"in",reason:"Built"})),{});
});
test("a forecast lapses once its week has passed",()=>{
  let d=make();
  d=Ops.change(d,{type:"config",config:Ops.resize(d.config,8)});
  assert.equal(of(records(d),"demand_signal")[0].status,"draft");
  assert.equal(of(records(Ops.change(d,{type:"week",week:5})),"demand_signal")[0].status,"cancelled");
});

// A server with a shared data folder, and helpers to use it as a person would.
async function desk(t,{site:settings=site}={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"desk-outbox-")),folder=path.join(root,"outbox","desk");
  if(settings)fs.writeFileSync(path.join(root,"site.json"),JSON.stringify(settings));
  const file=path.join(root,"desk.sqlite");
  let server,origin;
  const u={root,folder,file,
    async open(){server=start(file,0,"token",{dataRoot:root});await once(server,"listening");origin="http://127.0.0.1:"+server.address().port},
    async stop(){if(!server)return;server.closeAllConnections();server.close();await once(server,"close");server=null},
    async post(url,body,headers={origin}){
      const r=await fetch(origin+"/api/"+url,{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
      return {code:r.status,body:await r.json(),cookie:r.headers.get("set-cookie")?.split(";")[0]};
    },
    async good(...args){const r=await u.post(...args);assert.equal(r.code,200,JSON.stringify(r.body));return r},
    origin:()=>origin,
    status:async()=>(await fetch(origin+"/api/outbox?desk=one")).json(),
    row:async(headers={})=>(await (await fetch(origin+"/api/desks",{headers})).json()).find(r=>r.id==="one"),
    async act(action,headers){return u.good("desks",{id:"one",version:(await u.row(headers))?.version??0,action},{origin,...headers})},
    names:()=>fs.readdirSync(folder).sort(),
    lines:name=>fs.readFileSync(path.join(folder,name),"utf8").trimEnd().split("\n").map(l=>JSON.parse(l)),
    // What a reader does: only trust files that match the manifest, in order, and keep the highest rev.
    read(){
      const m=JSON.parse(fs.readFileSync(path.join(folder,"manifest.json"),"utf8")),latest={},next={};
      assert.deepEqual([m.spec,m.site,m.module],[shapes.version,site.site,"desk"]);
      assert.deepEqual(u.names(),[...m.files.map(f=>f.name),"manifest.json"].sort());
      for(const f of m.files){
        const [,type,seq]=f.name.match(/^desk\.([a-z_]+)\.(\d{6})\.jsonl$/),text=fs.readFileSync(path.join(folder,f.name));
        assert.equal(Number(seq),next[type]=(next[type]??0)+1);
        assert.equal(text.length,f.bytes);
        assert.equal(createHash("sha256").update(text).digest("hex"),f.sha256);
        const lines=u.lines(f.name);
        assert.equal(lines.length,f.records);
        for(const l of lines){
          assert.deepEqual(Object.keys(l),["spec","site","module","type","id","rev","at","by","record"]);
          assert.match(l.id,new RegExp(ids.pattern));
          assert.equal(l.type,type);
          assert.equal(l.rev,(latest[l.id]?.rev??0)+1);
          for(const field of [...shapes.common,...shapes.records[type]])assert.ok(l.record[field]!==undefined,type+"."+field);
          latest[l.id]=l;
        }
      }
      return latest;
    }};
  t.after(async()=>{await u.stop();fs.rmSync(root,{recursive:true,force:true})});
  await u.open();
  return u;
}

test("published files follow the shared format and only grow",async t=>{
  const u=await desk(t);
  await u.act({type:"create",config});
  await u.act(sale("a"));
  assert.ok(!fs.existsSync(u.folder));
  assert.equal((await u.post("outbox",{command:"publish"})).code,400);
  await u.good("outbox",{command:"enable",id:"one"});
  assert.deepEqual(u.names(),["desk.demand_signal.000001.jsonl","desk.material_requirement.000001.jsonl","manifest.json"]);
  let latest=u.read();
  assert.deepEqual(latest["MR-0001"].record.sources,["DS-0002"]);
  const first=fs.readFileSync(path.join(u.folder,"desk.demand_signal.000001.jsonl"),"utf8");
  // Two changes before the next batch keep both versions, in one file.
  await u.act(sale("b",{qty:5}));
  await u.act({type:"cancelSale",source:"Shop",id:"b",qty:2,reason:"Fewer"});
  assert.equal((await u.status()).waiting,4);
  await u.good("outbox",{command:"publish"});
  latest=u.read();
  assert.deepEqual([latest["DS-0003"].rev,latest["DS-0003"].record.qty],[2,3]);
  assert.deepEqual([latest["MR-0001"].rev,latest["MR-0001"].record.qty],[3,26]);
  assert.equal(fs.readFileSync(path.join(u.folder,"desk.demand_signal.000001.jsonl"),"utf8"),first);
  // Nothing new, nothing written, also after a restart.
  await u.good("outbox",{command:"publish"});
  await u.stop();await u.open();
  assert.equal(u.names().length,5);
  // A change saved just before the server stopped goes out at the next start.
  await u.act(sale("c",{qty:1}));
  await u.stop();await u.open();
  assert.equal(u.read()["DS-0004"].record.qty,1);
  assert.equal((await u.status()).waiting,0);
});
test("opening an older ATO desk corrects the published requirement once and keeps its ID",async t=>{
  const u=await desk(t);
  await u.act({type:"create",config:{...config,strategy:"ATO"}});
  await u.act({type:"lock",id:"Run",item:"Kit",qty:5,start:3,shift:"Standard"});
  const {data,version}=await u.row();
  assert.equal(data.requirements[0].qty,10);
  await u.stop();
  // Simulate the old planner buying tubes for both the forecast and the lock.
  data.requirements[0].qty=20;
  const db=new DatabaseSync(u.file),box=require("./outbox.cjs").startOutbox({db,root:u.root});
  try{
    db.prepare("UPDATE desk SET data=? WHERE id='one'").run(JSON.stringify(data));
    box.enable("one");
  }finally{box.close();db.close()}
  assert.equal(u.read()["MR-0001"].record.qty,20);
  await u.open();
  const row=await u.row(),latest=u.read()["MR-0001"];
  assert.deepEqual([row.version,row.data.requirements[0].qty,latest.rev,latest.record.qty],[version+1,10,2,10]);
  assert.deepEqual(row.data.counters,data.counters);
  assert.deepEqual(row.data.locks,data.locks);
  await u.stop();await u.open();
  assert.deepEqual(await u.row(),row);
  assert.deepEqual(u.read()["MR-0001"],latest);
});
test("each version names the person who made the change, and only a site admin turns files on",async t=>{
  const u=await desk(t),origin=u.origin();
  await u.act({type:"create",config});
  const admin={origin,cookie:(await u.good("accounts",{command:"create",name:"Pat",password:"correct horse"})).cookie};
  await u.good("accounts",{command:"create",name:"Riley",password:"correct horse",roles:["planner"]},admin);
  await u.good("accounts",{command:"create",name:"Sam",password:"correct horse",roles:["buyer"]},admin);
  const as=async name=>({origin,cookie:(await u.good("session",{name,password:"correct horse"})).cookie});
  const riley=await as("Riley"),sam=await as("Sam");
  assert.equal((await u.post("outbox",{command:"enable",id:"one"},riley)).code,403);
  await u.good("outbox",{command:"enable",id:"one"},admin);
  await u.act(sale("a"),riley);
  await u.good("pos",{id:"one",action:sale("r1",{source:"Till"})},{authorization:"Bearer token"});
  assert.equal((await u.post("outbox",{command:"publish"},sam)).code,403);
  await u.good("outbox",{command:"publish"},admin);
  const latest=u.read();
  assert.deepEqual([latest["DS-0002"].by,latest["DS-0002"].record.updated_by],["u-2","u-2"]);
  assert.equal(latest["DS-0003"].by,"desk");
});
test("records a restore removes are withdrawn, and their numbers stay used",async t=>{
  const u=await desk(t);
  await u.stop();
  const {startOutbox}=require("./outbox.cjs");
  const db=new DatabaseSync(u.file),box=startOutbox({db,root:u.root});
  const before=make(sale("a")),after=Ops.change(before,sale("b"));
  db.prepare("INSERT INTO business VALUES('one','Export')").run();
  const save=data=>{db.prepare("INSERT OR REPLACE INTO desk VALUES('one',1,?)").run(JSON.stringify(data));box.stage("one",data)};
  save(after);
  box.enable("one");
  save(Ops.upgrade(before,after.counters));
  box.publish();
  assert.deepEqual([u.read()["DS-0003"].rev,u.read()["DS-0003"].record.status],[2,"cancelled"]);
  save(Ops.change(Ops.upgrade(before,after.counters),sale("c")));
  box.publish();
  assert.equal(u.read()["DS-0004"].rev,1);
  box.close();db.close();
});
test("a lost file is written again and a changed or unknown one stops publishing",async t=>{
  const u=await desk(t);
  await u.act({type:"create",config});
  await u.act(sale("a"));
  await u.good("outbox",{command:"enable",id:"one"});
  const name=path.join(u.folder,"desk.demand_signal.000001.jsonl"),text=fs.readFileSync(name,"utf8");
  fs.rmSync(name);fs.rmSync(path.join(u.folder,"manifest.json"));
  fs.writeFileSync(name+".partial","half a li");
  await u.good("outbox",{command:"publish"});
  assert.equal(fs.readFileSync(name,"utf8"),text);
  u.read();
  fs.appendFileSync(name,"{}\n");
  let r=await u.post("outbox",{command:"publish"});
  assert.equal(r.code,400);assert.match(r.body,/changed after it was published/);
  assert.match((await u.status()).error,/changed after/);
  fs.rmSync(name);
  await u.good("outbox",{command:"publish"});
  assert.equal((await u.status()).error,null);
  fs.writeFileSync(path.join(u.folder,"desk.demand_signal.000002.jsonl"),text);
  await u.act(sale("b"));
  r=await u.post("outbox",{command:"publish"});
  assert.match(r.body,/older copy/);
  assert.equal(fs.readFileSync(path.join(u.folder,"desk.demand_signal.000002.jsonl"),"utf8"),text);
  assert.ok((await u.status()).waiting>0);
});
test("a same-size edit stops every batch before repairs or new sequence numbers",async t=>{
  const u=await desk(t);
  await u.act({type:"create",config});
  await u.act(sale("a"));
  await u.good("outbox",{command:"enable",id:"one"});
  const demand=path.join(u.folder,"desk.demand_signal.000001.jsonl");
  const material=path.join(u.folder,"desk.material_requirement.000001.jsonl");
  const manifest=path.join(u.folder,"manifest.json");
  const first=fs.readFileSync(demand),original=fs.readFileSync(material,"utf8"),index=fs.readFileSync(manifest);
  const edited=original.replace('"qty":20','"qty":21');
  assert.notEqual(edited,original);
  assert.equal(Buffer.byteLength(edited),Buffer.byteLength(original));
  fs.writeFileSync(material,edited);
  fs.rmSync(demand);
  await u.act(sale("b",{qty:5}));
  const before=await u.status(),names=u.names();
  assert.ok(before.waiting>0);
  const r=await u.post("outbox",{command:"publish"});
  assert.equal(r.code,400);
  assert.match(r.body,/desk\.material_requirement\.000001\.jsonl was changed/);
  const blocked=await u.status();
  assert.equal(blocked.error,r.body);
  assert.equal(blocked.waiting,before.waiting);
  assert.equal(blocked.files,before.files);
  assert.deepEqual(u.names(),names);
  assert.deepEqual(fs.readFileSync(manifest),index);
  assert.equal(fs.readFileSync(material,"utf8"),edited);
  fs.rmSync(material);
  await u.good("outbox",{command:"publish"});
  assert.deepEqual(fs.readFileSync(demand),first);
  assert.equal(fs.readFileSync(material,"utf8"),original);
  const latest=u.read(),after=await u.status();
  assert.deepEqual([after.error,after.waiting],[null,0]);
  assert.deepEqual([latest["DS-0003"].rev,latest["DS-0003"].record.qty],[1,5]);
  assert.deepEqual([latest["MR-0001"].rev,latest["MR-0001"].record.qty],[2,30]);
});
test("export files need a matching site, and a later mismatch never blocks a save",async t=>{
  const u=await desk(t,{site:null}),settings=change=>fs.writeFileSync(path.join(u.root,"site.json"),JSON.stringify({...site,...change}));
  await u.act({type:"create",config});
  const refused=async pattern=>{
    const r=await u.post("outbox",{command:"enable",id:"one"});
    assert.equal(r.code,400);assert.match(r.body,pattern);assert.match((await u.status()).blocked,pattern);
  };
  await refused(/Add site\.json/);
  settings({time_zone:"America/Denver"});await refused(/time zone/);
  settings({});
  await u.good("outbox",{command:"enable",id:"one"});
  assert.equal((await u.post("outbox",{command:"enable",id:"one"})).code,400);
  settings({site:"other-shop"});
  await u.act(sale("a"));
  assert.match((await u.post("outbox",{command:"publish"})).body,/now names the site/);
  settings({});
  await u.good("outbox",{command:"publish"});
  assert.equal(u.read()["DS-0002"].record.qty,10);
});
test("without a shared data folder export files stay off",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"desk-outbox-")),server=start(path.join(root,"desk.sqlite"),0);
  t.after(async()=>{server.closeAllConnections();server.close();await once(server,"close");fs.rmSync(root,{recursive:true,force:true})});
  await once(server,"listening");
  const r=await (await fetch("http://127.0.0.1:"+server.address().port+"/api/outbox")).json();
  assert.deepEqual([r.available,r.desk],[false,null]);
});
