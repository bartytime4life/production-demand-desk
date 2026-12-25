const test=require("node:test"),assert=require("node:assert/strict");
const {once}=require("node:events");
const {spawn}=require("node:child_process");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),net=require("node:net");
const start=require("./server.cjs"),apps=require("./apps.cjs"),demo=require("./demo.cjs");
const example=path.join(__dirname,"docs/alignment/site.example.json");

test("each app opens at its usual port or the address in its setting",()=>{
  const usual=apps.addresses({});
  assert.deepEqual(usual.map(a=>new URL(a.url).port),["4360","4320","4340","8766","4350","4370","4388","4410","4400","4420","4430","4440"]);
  const found=Object.fromEntries(apps.addresses({DESK_SALES_URL:"https://sales.example.test",DESK_LEDGER_URL:"http://127.0.0.1:8765",
    DESK_WORKFLOW_URL:"http://elsewhere.test",DESK_SAFETY_URL:"https://safety.example.test/",DESK_PORTAL_URL:"javascript:alert(1)"}).map(a=>[a.app,a]));
  assert.equal(found.sales.url,"https://sales.example.test");
  assert.equal(found.ledger.url,"http://127.0.0.1:8765");
  for(const app of ["workflow","safety","portal"]){assert.equal(found[app].url,null);assert.match(found[app].problem,/must be an HTTPS address/)}
});
test("only apps on this computer are checked",async t=>{
  const server=net.createServer(s=>s.end()).listen(0,"127.0.0.1");
  await once(server,"listening");
  const url="http://127.0.0.1:"+server.address().port;
  assert.equal(await apps.running(url),true);
  server.close();await once(server,"close");
  assert.equal(await apps.running(url),false);
  assert.equal(await apps.running("https://sales.example.test"),null);
  assert.equal(await apps.running(null),null);
});
test("the desk says what each connection still needs",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"desk-apps-"));
  fs.copyFileSync(example,path.join(root,"site.json"));
  const open=[];
  t.after(async()=>{for(const s of open){s.closeAllConnections();s.close();await once(s,"close")}fs.rmSync(root,{recursive:true,force:true})});
  const serve=async(token,options)=>{
    const server=start(":memory:",0,token,options);open.push(server);
    await once(server,"listening");
    const origin="http://127.0.0.1:"+server.address().port;
    return {shares:async()=>Object.fromEntries((await(await fetch(origin+"/api/apps")).json()).apps.map(a=>[a.app,a.shares])),
      post:async(url,body)=>{const r=await fetch(origin+url,{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
        assert.equal(r.status,200,await r.clone().text())}};
  };
  const alone=await(await serve(undefined,{env:{}})).shares();
  assert.match(alone.sales.text,/DESK_POS_TOKEN/);
  assert.match(alone.shipping.text,/DESK_DATA_ROOT/);
  assert.ok(["maintenance","safety","training","payroll","portal"].every(app=>alone[app]===null));
  const desk=await serve("test-only",{dataRoot:root,env:{}});
  assert.match((await desk.shares()).sales.text,/Turn on export files/);
  const {steps,id}=demo;
  await desk.post("/api/desks",{id,version:0,action:steps()[0].action});
  await desk.post("/api/outbox",{command:"enable",id});
  const on=await desk.shares();
  for(const app of ["sales","shipping","ledger","operations","workflow"])assert.equal(on[app].connected,true,app);
  assert.deepEqual(on.purchasing,{connected:false,text:"Choose Use Purchasing Manager in Purchasing."});
});
test("the sample's fourth week is this week, in the shop's own time zone",()=>{
  assert.equal(demo.firstMonday(new Date("2026-12-24T18:00:00Z")),"2026-11-30");
  assert.equal(demo.firstMonday(new Date("2026-12-28T03:00:00Z")),"2026-11-30");
  assert.equal(demo.firstMonday(new Date("2026-12-28T18:00:00Z")),"2026-12-07");
  assert.equal(demo.steps().at(-1).after.config.currentWeek,4);
});
test("the sample shop ignores the real desk's settings and leaves nothing behind",{skip:process.platform==="win32"&&"Windows ends a program without letting it clean up"},async t=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"desk-demo-")),real=path.join(temp,"real.sqlite");
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const probe=net.createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const port=probe.address().port;probe.close();await once(probe,"close");
  const child=spawn(process.execPath,["server.cjs","--demo"],{cwd:__dirname,stdio:["ignore","pipe","inherit"],
    env:{...process.env,TMPDIR:temp,DEMO_PORT:String(port),PORT:"1",DESK_DB:real,DESK_DATA_ROOT:path.join(temp,"shared"),DESK_POS_TOKEN:"real",DESK_LOG:path.join(temp,"log.txt")}});
  t.after(()=>child.kill("SIGKILL"));
  let output="";
  for await(const chunk of child.stdout.setEncoding("utf8"))if((output+=chunk).includes("sample shop"))break;
  const get=async url=>(await fetch("http://127.0.0.1:"+port+url)).json();
  assert.equal((await get("/api/session")).sample,true);
  assert.deepEqual(await get("/api/apps"),{sample:true,apps:[]});
  const [desk]=await get("/api/desks");
  assert.equal(desk.data.config.name,"Smoky Hill Cycles");
  assert.ok((await get("/api/changes?desk="+desk.id)).changes.length);
  const sale=await fetch("http://127.0.0.1:"+port+"/api/pos",{method:"POST",headers:{Authorization:"Bearer real","Content-Type":"application/json"},body:"{}"});
  assert.equal(sale.status,401);
  child.kill("SIGTERM");await once(child,"exit");
  assert.deepEqual(fs.readdirSync(temp),[]);
});
