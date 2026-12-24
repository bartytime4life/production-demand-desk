// Opens the sample bike shop: node server.cjs --demo. It runs beside the real desk on its own port, in a
// temporary folder that is removed when it stops. It never reads or changes real records.
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {spawn}=require("node:child_process");
const Ops=require("./core/operations.js");
const sample=require("./scripts/docs/sample-desk.cjs");

// The shop's story ends in its fourth week, so start it three Mondays ago.
function firstMonday(now=new Date()){
  const [year,month,day]=new Intl.DateTimeFormat("en-CA",{timeZone:sample.config.timeZone}).format(now).split("-").map(Number);
  const date=new Date(Date.UTC(year,month-1,day));
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7-21);
  return date.toISOString().slice(0,10);
}
// Every step of the story, so the change record has something to show.
function steps(now){
  const create={type:"create",config:{...sample.config,weekStart:firstMonday(now)}};
  let data=Ops.create(create.config);
  const list=[{action:create,before:undefined,after:data}];
  for(const action of sample.actions){
    const before=data;
    data=Ops.change(before,action);
    list.push({action,before,after:data});
  }
  return list;
}
function show(url){
  const [program,...args]={win32:["rundll32.exe","url.dll,FileProtocolHandler"],darwin:["open"]}[process.platform]??["xdg-open"];
  spawn(program,[...args,url],{stdio:"ignore"}).on("error",()=>console.log("Open "+url)).unref();
}
function run(start,{env=process.env,open=false}={}){
  const port=Number(env.DEMO_PORT||4386),url="http://127.0.0.1:"+port;
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),"desk-sample-"));
  process.on("exit",()=>fs.rmSync(folder,{recursive:true,force:true,maxRetries:4}));
  // No settings are passed on, so nothing here can reach real records, drives or carriers.
  const server=start(path.join(folder,"desk.sqlite"),port,undefined,{directory:path.join(folder,"feeds"),
    backups:path.join(folder,"backups"),env:{},sample:{id:sample.id,steps:steps()}});
  server.on("error",e=>{
    console.error(e.code==="EADDRINUSE"?`Port ${port} is in use. The sample may already be open at ${url}. If not, set DEMO_PORT to another number.`:e.message);
    process.exit(1);
  });
  server.once("listening",()=>{
    console.log(sample.config.name+", a sample shop. Changes are gone when you stop it.");
    if(open)show(url);
  });
  for(const signal of ["SIGINT","SIGTERM","SIGHUP","SIGBREAK"])process.on(signal,()=>{
    server.close(()=>process.exit());server.closeAllConnections();
  });
  return server;
}
module.exports={run,steps,firstMonday,id:sample.id};
