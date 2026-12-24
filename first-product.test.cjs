// Setting up a first product, and recording what was built.
const test=require("node:test");
const assert=require("node:assert/strict");
const Ops=require("./core/operations.js");
const config={name:"Sample",unit:"lamp",profile:"manufacture",stocked:true,currency:"USD",observed:4,threshold:1.5,
  strategy:"MTS",approved:false,budget:1e6,rate:3000,forecast:[0,0,0,10],capacity:{Bench:2400},
  calendars:[{center:"Bench",transitions:[{from:"Lamp",to:"Arm",minutes:5}]}],
  items:[{name:"Lamp",lead:1,minutes:18,center:"Bench",parts:{Shade:1,Arm:1}},{name:"Arm",lead:0,minutes:5,center:"Bench",parts:{Screw:4}},
    {name:"Shade",lead:2,cost:425},{name:"Screw",lead:1,cost:5}]};
const make=(...actions)=>actions.reduce(Ops.change,Ops.create(config));
const stock=(item,qty,location="Main")=>({type:"adjust",item,qty,direction:"in",location,reason:"Opening balance"});
const save=(d,next)=>Ops.change(d,{type:"config",config:next});
const names=d=>d.config.items.map(i=>i.name);

test("a build moves output in and parts out together",()=>{
  const ready=make(stock("Shade",10),stock("Arm",10),stock("Screw",8));
  const d=Ops.change(ready,{type:"build",item:"Lamp",qty:3,location:"Main"});
  assert.deepEqual(["Lamp","Shade","Arm","Screw"].map(i=>Ops.balance(d,i)),[3,7,7,8]);
  assert.equal(d.moves.at(-1).reason,"Built 3 Lamp");
  // A subassembly uses its own parts.
  const arms=Ops.change(d,{type:"build",item:"Arm",qty:2,location:"Main"});
  assert.deepEqual([Ops.balance(arms,"Arm"),Ops.balance(arms,"Screw")],[9,0]);
  assert.throws(()=>Ops.change(arms,{type:"build",item:"Arm",qty:1,location:"Main"}),/Insufficient stock of Screw at Main. It has 0/);
  assert.throws(()=>Ops.change(d,{type:"build",item:"Shade",qty:1,location:"Main"}),/made item/);
  assert.throws(()=>Ops.change(d,{type:"build",item:"Lamp",qty:0,location:"Main"}),/integer/);
  // Parts elsewhere do not count for a build here.
  const away=Ops.change(ready,{type:"location",name:"Annex"});
  assert.throws(()=>Ops.change(away,{type:"build",item:"Lamp",qty:1,location:"Annex"}),/Insufficient stock of Shade at Annex/);
  const service=make();
  service.config.products[0].stocked=false;
  assert.throws(()=>Ops.change(service,{type:"build",item:"Lamp",qty:1,location:"Main"}),/not kept in stock/);
});

test("a build leaves parts kept in Purchasing Manager alone",()=>{
  const d=make(stock("Arm",5));
  d.config.weekStart="2026-03-02";
  d.shared={items:{SHADE:{name:"Shade",unit:"each",stock:50,held:0,orders:[]}}};
  const built=Ops.change(d,{type:"build",item:"Lamp",qty:2,location:"Main"});
  assert.deepEqual(built.moves.slice(1).map(m=>[m.item,m.qty]),[["Arm",-2],["Lamp",2]]);
});

test("the build preview lists all shortages at the chosen location without moving stock",()=>{
  const d=make({type:"location",name:"Annex"},stock("Arm",7),stock("Shade",6),stock("Shade",5,"Annex"),stock("Screw",11));
  const before=structuredClone(d);
  const build={type:"build",item:"Lamp",qty:8,location:"Main"};
  const preview=Ops.buildPreview(d,build);
  assert.equal(preview.localLimit,6);
  assert.deepEqual(preview.parts.map(p=>[p.name,p.needed,p.available,p.short,p.elsewhere]),[
    ["Shade",8,6,2,5],["Arm",8,7,1,0]]);
  assert.equal(Ops.buildPreview(d,{...build,location:"Annex"}).localLimit,0);
  assert.equal(Ops.buildPreview(d,{...build,item:"Arm"}).localLimit,2);
  assert.throws(()=>Ops.buildPreview(d,{...build,location:"Unknown"}),/location/);
  assert.throws(()=>Ops.buildPreview(d,{...build,qty:1.5}),/integer/);
  assert.throws(()=>Ops.change(d,{...build,localLimit:8,parts:[]}),/Insufficient stock/);
  assert.deepEqual(d,before);
  const made=Ops.change(d,{...build,qty:preview.localLimit});
  assert.deepEqual(["Lamp","Shade","Arm"].map(i=>Ops.balance(made,i,"Main")),[6,0,1]);
  assert.equal(Ops.balance(made,"Shade","Annex"),5);
});

test("only local parts limit a build and incoming orders never count as on hand",()=>{
  const d=make(stock("Shade",10),stock("Arm",3),{type:"supplier",name:"Store"},
    {type:"purchase",supplier:"Store",item:"Screw",placed:1,due:2,qty:20,price:5});
  const build={type:"build",item:"Arm",location:"Main",qty:2};
  assert.equal(Ops.buildPreview(d,build).localLimit,0);
  d.config.weekStart="2026-03-02";
  d.shared={items:{SHADE:{stock:1,orders:[]},SCREW:{stock:0,orders:[]}}};
  const preview=Ops.buildPreview(d,{...build,item:"Lamp"});
  assert.equal(preview.localLimit,3);
  assert.deepEqual(preview.parts.map(p=>[p.shared,p.available,p.short]),[[true,1,1],[false,3,0]]);
  assert.equal(Ops.buildPreview(d,build).localLimit,null);
  assert.equal(Ops.balance(Ops.change(d,build),"Arm"),5);
  const empty=save(make(),Ops.removeItem(make(),"Arm"));
  const bare=save(empty,Ops.removeItem(empty,"Shade"));
  const noParts=Ops.buildPreview(bare,{...build,item:"Lamp"});
  assert.deepEqual([noParts.localLimit,noParts.parts],[null,[]]);
});

test("engineering holds apply to builds but allow a subassembly used by an active product",()=>{
  const d=make(stock("Shade",5),stock("Arm",5),stock("Screw",8));
  const pending={...d.config.products[0],strategy:"ETO",approved:false};
  const held=save(d,{...d.config,products:[pending]});
  const build={type:"build",item:"Lamp",location:"Main",qty:1};
  assert.equal(Ops.buildPreview(held,build).hold,true);
  for(const item of ["Lamp","Arm"])
    assert.throws(()=>Ops.change(held,{...build,item,hold:false}),/Engineering approval pending/);
  assert.deepEqual(held.moves,d.moves);
  const approved=save(held,{...held.config,products:[{...pending,approved:true}]});
  assert.equal(Ops.balance(Ops.change(approved,build),"Lamp"),1);
  const both=save(held,{...held.config,products:[pending,{...pending,name:"Torch",strategy:"MTO"}],
    items:[...held.config.items,{name:"Torch",center:"Bench",minutes:5,lead:0,parts:{Arm:1}}]});
  assert.equal(Ops.balance(Ops.change(both,{...build,item:"Arm"}),"Arm"),6);
  assert.throws(()=>Ops.change(both,build),/Engineering approval pending/);
});

test("items can be renamed until something is recorded for them",()=>{
  let d=save(make(),Ops.renameItem(Ops.renameItem(make().config,"Lamp","Desk lamp"),"Shade","Glass shade"));
  assert.deepEqual(names(d),["Desk lamp","Arm","Glass shade","Screw"]);
  assert.equal(d.config.products[0].name,"Desk lamp");
  assert.deepEqual(d.config.items[0].parts,{"Glass shade":1,Arm:1});
  assert.equal(d.config.calendars[0].transitions[0].from,"Desk lamp");
  assert.ok(d.requirements.some(m=>m.item==="Glass shade"&&m.status==="open"));
  assert.throws(()=>save(d,Ops.renameItem(d.config,"Screw","Arm")),/unique/);
  // Stock for one item does not freeze the others.
  d=Ops.change(d,stock("Screw",5));
  assert.throws(()=>save(d,Ops.renameItem(d.config,"Screw","Bolt")),/Preserve recorded/);
  assert.ok(names(save(d,Ops.renameItem(d.config,"Glass shade","Shade"))).includes("Shade"));
});

test("removing an item takes the parts only it used, never recorded ones",()=>{
  let d=make();
  assert.throws(()=>Ops.removeItem(d,"Lamp"),/at least one product/);
  assert.deepEqual(names(save(d,Ops.removeItem(d,"Shade"))),["Lamp","Arm","Screw"]);
  assert.deepEqual(names(save(d,Ops.removeItem(d,"Arm"))),["Lamp","Shade"]);
  d=save(d,{...d.config,products:[...d.config.products,{...d.config.products[0],name:"Torch"}],
    items:[...d.config.items,{name:"Torch",center:"Bench",minutes:5,lead:0,parts:{Screw:2}}]});
  const left=save(d,Ops.removeItem(d,"Lamp"));
  assert.deepEqual(names(left),["Screw","Torch"]);
  assert.deepEqual(left.config.calendars[0].transitions,[]);
  assert.ok(left.requirements.filter(m=>m.item==="Shade").every(m=>m.status==="cancelled"));
  // A recorded part cannot be removed itself, but it no longer keeps the product that used it.
  const held=Ops.change(d,stock("Shade",1));
  assert.throws(()=>Ops.removeItem(held,"Shade"),/Shade has stock/);
  assert.deepEqual(names(save(held,Ops.removeItem(held,"Lamp"))),["Shade","Screw","Torch"]);
});

const without=(d,...parts)=>({...d.config,items:d.config.items.map(i=>i.name!=="Lamp"?i:
  {...i,parts:Object.fromEntries(Object.entries(i.parts).filter(([k])=>!parts.includes(k)))})});

test("a part with stock can leave its last bill of materials",()=>{
  let d=make({type:"supplier",name:"Store"},stock("Shade",3),
    {type:"purchase",supplier:"Store",item:"Shade",placed:1,due:2,qty:2,price:425});
  d=save(d,{...d.config,items:d.config.items.map(i=>i.name==="Shade"?{...i,safety:9}:i)});
  assert.ok(d.requirements.some(m=>m.item==="Shade"&&m.status==="open"));
  const before=Ops.analyze(d);
  d=save(d,without(d,"Shade"));
  const after=Ops.analyze(d);
  assert.deepEqual([...Ops.spares(d.config)],["Shade"]);
  assert.ok(d.requirements.filter(m=>m.item==="Shade").every(m=>m.status==="cancelled"));
  assert.ok(!after.result.rows.some(r=>r.name==="Shade"));
  assert.ok(!after.signals.some(s=>s.name==="Shade"));
  // What was paid for it still counts, and its history can still be finished.
  assert.equal(after.inventory,before.inventory);
  assert.equal(after.committed,before.committed);
  d=Ops.change(d,{type:"receive",id:1,qty:2,location:"Main"});
  d=Ops.change(d,{...stock("Shade",5),direction:"out"});
  assert.equal(Ops.balance(d,"Shade"),0);
  assert.throws(()=>Ops.change(d,{type:"purchase",supplier:"Store",item:"Shade",placed:1,due:2,qty:1,price:1}),/Shade is not used by any product/);
  // Other settings can still be saved, and the part can come back.
  d=save(d,{...d.config,budget:5});
  d=save(d,{...d.config,items:d.config.items.map(i=>i.name==="Lamp"?{...i,parts:{...i.parts,Shade:1}}:i)});
  assert.equal(Ops.spares(d.config).size,0);
  assert.ok(d.requirements.some(m=>m.item==="Shade"&&m.status==="open"));
});

test("an unused subassembly keeps its own parts, and items with no records still need a product",()=>{
  let d=make(stock("Arm",2));
  assert.throws(()=>save(d,without(d,"Shade")),/Nothing uses Shade/);
  assert.throws(()=>save(make(),without(make(),"Arm")),/Nothing uses Arm/);
  assert.throws(()=>save(d,{...d.config,items:[...d.config.items,{name:"Bolt",lead:1,cost:1}]}),/Nothing uses Bolt/);
  assert.throws(()=>Ops.create({...config,items:[...config.items,{name:"Bolt",lead:1,cost:1}]}),/Nothing uses Bolt/);
  d=save(d,without(d,"Arm"));
  assert.deepEqual([...Ops.spares(d.config)],["Arm","Screw"]);
  assert.throws(()=>Ops.change(d,{type:"build",item:"Arm",qty:1,location:"Main"}),/Arm is not used by any product/);
  assert.equal(Ops.analyze(d).inventory,2*(5*3000/60+4*5));
  assert.throws(()=>save(d,{...d.config,items:d.config.items.map(i=>i.name==="Arm"?{...i,parts:{Arm:1}}:i)}),/Circular/);
});

test("locked work is unlocked before its item leaves the plan",()=>{
  const lock={type:"lock",id:"P1",item:"Arm",shift:"Standard",start:1,qty:2};
  let d=make(stock("Arm",1),lock);
  assert.throws(()=>save(d,without(d,"Arm")),/Unlock P1 before taking Arm off/);
  d=Ops.change(d,{type:"unlock",id:"P1"});
  d=save(d,without(d,"Arm"));
  assert.throws(()=>Ops.change(d,lock),/Arm is not used by any product/);
});
