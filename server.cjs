if(require.main===module&&process.env.DESK_LOG&&!process.argv.includes("--demo"))require("./log.cjs")(process.env.DESK_LOG);
const http=require("node:http");
const {DatabaseSync}=require("node:sqlite");
const fs=require("node:fs");
const path=require("node:path");
const Ops=require("./core/operations.js");
const assets=["qwen.js","qwen.css","index.html","planning.html","planning.js","profiles.js","operations.html","help.html","desk.js","permissions.js","people.js","apps.js","desk.css","core/operations.js","core/plan.js","core/level.js","core/calendar.js","core/time.js"];

function start(file,port,token,options={}){
  const db=new DatabaseSync(file);
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='business'").get())
    db.exec(fs.readFileSync(path.join(__dirname,"core/schema.sql"),"utf8"));
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS desk(
      id TEXT PRIMARY KEY REFERENCES business(id), version INTEGER NOT NULL, data TEXT NOT NULL
    ) STRICT;`);
  // While backup software copies the files, nothing here may start writing. See contract.cjs.
  let contract;
  const paused=()=>!!contract?.paused();
  const backups=require("./backups.cjs").startBackups({db,directory:options.backups,paused});
  const accounts=require("./accounts.cjs").startAccounts({db});
  const outbox=require("./outbox.cjs").startOutbox({db,root:options.dataRoot,paused});
  // Every saved desk change goes through here, inside the transaction that saves it.
  const recordDesk=(actor,id,action,before,after,extra)=>{
    accounts.recordDesk(actor,id,action,before,after,extra);
    outbox.stage(id,after);
  };
  // Update older desks before publishing. The startup backup above keeps the original.
  for(const {id,data} of db.prepare("SELECT id,data FROM desk").all()){
    try{
      const old=JSON.parse(data),next=Ops.openDesk(old);
      if(next!==old)accounts.transaction(()=>{
        db.prepare("UPDATE desk SET data=?,version=version+1 WHERE id=?").run(JSON.stringify(next),id);
        recordDesk({id:null,name:"Desk update"},id,{type:"upgrade"},old,next);
      });
    }catch(e){console.error("Could not update desk "+id+": "+e.message)}
  }
  if(options.sample&&!db.prepare("SELECT 1 FROM desk").get())accounts.transaction(()=>{
    const {id,steps}=options.sample,last=steps.at(-1).after;
    db.prepare("INSERT INTO business VALUES (?,?)").run(id,last.config.name);
    db.prepare("INSERT INTO desk VALUES (?,?,?)").run(id,steps.length,JSON.stringify(last));
    for(const {action,before,after} of steps)recordDesk({id:null,name:"Sample data"},id,action,before,after);
  });
  outbox.attempt();
  const clients=new Set();
  const notify=()=>{for(const c of clients)c.write("data: sync\n\n")};
  function applyDelivery(event){
    const {desk,po}=event;
    if(typeof desk!=="string"||!Number.isSafeInteger(po))throw Error("Desk and PO required");
    const row=db.prepare("SELECT version,data FROM desk WHERE id=?").get(desk);
    if(!row)throw Error("Unknown desk");
    const old=JSON.parse(row.data);
    const purchase=old.purchases.find(p=>p.id===po);
    if(event.provider==="csv"&&event.drive&&event.drive!==Ops.supplierDrive(old,purchase?.supplier))
      return {ignored:true};
    if(purchase&&(purchase.cancelled||purchase.received===purchase.qty||
      purchase.lastUpdate>=Date.parse(event.observedAt)))return {ignored:true};
    const data=Ops.change(old,{...event,id:po,type:"delivery"});
    if(old===data)return {ignored:true};
    accounts.transaction(()=>{
      if(!db.prepare("UPDATE desk SET data=?,version=version+1 WHERE id=? AND version=?")
        .run(JSON.stringify(data),desk,row.version).changes)throw Error("Concurrent update. Retry event.");
      const provider=event.provider??"feed";
      recordDesk({id:null,name:"Delivery feed · "+provider},desk,{type:"delivery",id:po},old,data,{source:{kind:"import_file",name:provider}});
    });
    notify();
    return {version:row.version+1};
  }
  const external=event=>applyDelivery({...event,provider:"feed"});
  const feeds=require("./feeds.cjs")({...options,apply:external,notify,paused});
  const deliveryToken=options.env?.DESK_DELIVERY_TOKEN;
  const state=()=>db.prepare("SELECT * FROM desk ORDER BY rowid").all().map(r=>({...r,data:JSON.parse(r.data)}));
  const connectors=require("./connectors.cjs").startConnectors({...options,state,db,notify,apply:applyDelivery,paused});
  connectors.wake();
  const purchasing=require("./purchasing.cjs").startPurchasing({root:options.dataRoot,desks:state,paused,write(row,data){
    accounts.transaction(()=>{
      if(!db.prepare("UPDATE desk SET data=?,version=version+1 WHERE id=? AND version=?")
        .run(JSON.stringify(data),row.id,row.version).changes)throw Error("The desk changed. Trying again shortly.");
      recordDesk({id:null,name:"Purchasing Manager"},row.id,{type:"purchasing"},row.data,data,{source:{kind:"import_file",name:"purchasing"}});
    });
    notify();
  }});
  const budgets=require("./budgets.cjs").startBudgets({root:options.dataRoot,desks:state,paused,write(row,data){
    accounts.transaction(()=>{
      if(!db.prepare("UPDATE desk SET data=?,version=version+1 WHERE id=? AND version=?")
        .run(JSON.stringify(data),row.id,row.version).changes)throw Error("The desk changed. Trying again shortly.");
      recordDesk({id:null,name:"Ledger"},row.id,{type:"budget"},row.data,data,{source:{kind:"import_file",name:"ledger"}});
    });
    notify();
  }});
  const shipping=require("./shipping.cjs").startShipping({root:options.dataRoot,every:options.shippingEvery,paused,
    onReviewChange(){for(const c of clients)c.write("event: shipping\ndata: review\n\n")},
    desk:()=>state().find(r=>r.id===outbox.desk()),write(row,action,data){
      accounts.transaction(()=>{
        if(!db.prepare("UPDATE desk SET data=?,version=version+1 WHERE id=? AND version=?")
          .run(JSON.stringify(data),row.id,row.version).changes)throw Error("The desk changed. Trying again shortly.");
        recordDesk({id:null,name:"Shipping & Receiving"},row.id,action,row.data,data,{source:{kind:"import_file",name:"shipping"}});
      });
      notify();
    }});
  const sharing=require("./sharing.cjs").startSharing({...options,db,state,connectors,notify,held:paused});
  contract=require("./contract.cjs").startContract({db,root:options.dataRoot,file,idle:sharing.idle,
    before:outbox.attempt,after(){backups.catchUp();notify()}});
  const apps=require("./apps.cjs"),links=apps.addresses(options.env);
  for(const {problem} of links)if(problem)console.error(problem);
  // The Windows tray and monitor run without a person, so they use a key only this Windows account can read.
  const trayPaths=["/api/sharing","/api/permissions","/api/permissions/ack","/api/backups","/api/export"];
  const cookie=token=>"desk_session="+token+"; HttpOnly; SameSite=Strict; Path=/"+(token?"":"; Max-Age=0");
  const server=http.createServer(async(req,res)=>{
    const host="127.0.0.1:"+server.address().port;
    const reply=(code,obj)=>{res.writeHead(code,{"Content-Type":"application/json"});res.end(JSON.stringify(obj))};
    const busy=()=>{res.setHeader("Retry-After","10");reply(503,"The desk is paused while a backup is copied. Try again in a moment.")};
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("X-Frame-Options","DENY");
    if(req.headers.host!==host || (req.headers.origin && req.headers.origin!=="http://"+host)) return reply(403,"Local access only");
    const route=req.url.split("?")[0];
    const person=accounts.identify(req);
    if(route==="/api/suite-drafts")return require("./suite-drafts.cjs")(req,res,"Desk",person);
    const tray=trayPaths.includes(route)?accounts.local(req):null;
    const actor=tray??person;
    const can=role=>!!person?.roles.includes(role);
    // Registers and delivery feeds carry their own tokens, checked below.
    const openRoutes=["/api/session","/api/pos","/api/deliveries"];
    if(route.startsWith("/api/")&&!actor&&!openRoutes.includes(route))return reply(401,"Sign in to use the desk");
    try{
      if(req.method==="GET"){
        if(req.url==="/api/session")return reply(200,{desk:true,required:accounts.required(),user:person,...(options.sample&&{sample:true})});
        if(req.url==="/api/accounts")return can("site_admin")?reply(200,accounts.list()):reply(403,"Only a site admin can see the list of people.");
        if(route==="/api/changes"){
          const q=new URL(req.url,"http://"+host).searchParams;
          return reply(200,accounts.changes({desk:q.get("desk"),before:q.get("before"),users:can("site_admin")}));
        }
        if(req.url==="/api/desks") return reply(200,state());
        if(req.url==="/api/sharing")return reply(200,sharing.status());
        if(req.url==="/api/backups")return reply(200,{...backups.status(),pausedUntil:contract.until()});
        if(route==="/api/export"){
          const desk=new URL(req.url,"http://"+host).searchParams.get("desk")??undefined;
          const text=contract.lines({desk,people:!!tray||can("site_admin")});
          res.writeHead(200,{"Content-Type":"application/x-ndjson; charset=utf-8",
            "Content-Disposition":'attachment; filename="'+(desk??"desk")+'-records.jsonl"'});
          return res.end(text);
        }
        if(req.url==="/api/purchasing")return reply(200,purchasing.status());
        // The sample is not connected to anything, and the links would open real records.
        if(req.url==="/api/apps")return reply(200,options.sample?{sample:true,apps:[]}:{apps:await apps.list(links,apps.connections({root:!!options.dataRoot,pos:!!token,
          outbox:outbox.status(""),purchasing:purchasing.status(),budget:state().some(r=>r.data.ledgerBudget)}))});
        if(req.url==="/api/budgets")return reply(200,budgets.status());
        if(req.url==="/api/shipping")return reply(200,shipping.status());
        if(route==="/api/outbox")return reply(200,outbox.status(new URL(req.url,"http://"+host).searchParams.get("desk")??""));
        if(req.url.split("?")[0]==="/api/permissions"){
          const q=new URL(req.url,"http://"+host).searchParams;
          return reply(200,sharing.log.view({profile:q.get("profile"),desk:q.get("desk"),supplier:q.get("supplier"),before:q.get("before"),changes:q.get("changes")==="1",from:q.get("from"),until:q.get("until")}));
        }
        if(req.url==="/api/feeds")return reply(200,{sources:feeds.health,push:!!deliveryToken,connectors:connectors.status()});
        if(req.url==="/api/events"){
          res.writeHead(200,{"Content-Type":"text/event-stream"});
          clients.add(res);res.write("data: sync\n\n");
          res.on("close",()=>clients.delete(res));return;
        }
        const name=req.url==="/"?"operations.html":req.url.slice(1);
        if(!assets.includes(name)) return reply(404,"Not found");
        const content=fs.readFileSync(path.join(__dirname,name));
        res.writeHead(200,{"Content-Type":({".js":"text/javascript",".html":"text/html",".css":"text/css"})[path.extname(name)]+"; charset=utf-8"});
        return res.end(content);
      }
      if(route==="/api/qwen")return require("./local-qwen.cjs")(req,res);
      const pos=req.url==="/api/pos",delivery=req.url==="/api/deliveries";
      if(req.method!=="POST"||(!delivery&&!pos&&req.url!=="/api/desks"&&req.url!=="/api/sharing"&&req.url!=="/api/backups"&&req.url!=="/api/outbox"&&req.url!=="/api/permissions/ack"&&req.url!=="/api/session"&&req.url!=="/api/accounts")) return reply(404,"Not found");
      if(delivery&&(!deliveryToken||req.headers.authorization!=="Bearer "+deliveryToken))return reply(401,"Delivery feed disabled or unauthorized");
      if(pos && (!token||req.headers.authorization!=="Bearer "+token)) return reply(401,"POS adapter disabled or unauthorized");
      if(!delivery&&!pos && req.headers.origin!=="http://"+host) return reply(403,"Use the local desk");
      if(req.headers["content-type"]?.split(";")[0]!=="application/json")return reply(415,"JSON required");
      let body="";
      req.setEncoding("utf8");
      for await(const chunk of req){body+=chunk;if(body.length>500000)return reply(413,"Payload too large")}
      const payload=JSON.parse(body);
      const pausing=req.url==="/api/backups"&&["pause","resume"].includes(payload.command);
      if(paused()&&!pausing&&req.url!=="/api/session")return busy();
      if(req.url==="/api/session"){
        if(payload.command==="out"){
          accounts.signOut(req);res.setHeader("Set-Cookie",cookie(""));
          return reply(200,{user:null});
        }
        const {token,user}=await accounts.signIn(payload);
        res.setHeader("Set-Cookie",cookie(token));
        return reply(200,{user});
      }
      if(req.url==="/api/accounts"){
        const {token,user}=await accounts.command(person,payload);
        if(token)res.setHeader("Set-Cookie",cookie(token));
        return reply(200,{user});
      }
      if(!pos&&!delivery&&!tray&&!can("planner")&&!(req.url!=="/api/desks"&&can("site_admin")))
        return reply(403,"Your role can view the desk but not change it.");
      if(req.url==="/api/permissions/ack"){
        const changed=sharing.log.acknowledge(payload.id);
        if(changed){
          accounts.record(actor,{type:"drive_alert",id:payload.id,action:"acknowledge"});
          notify();
        }
        return reply(200,{changed});
      }
      if(req.url==="/api/sharing"){
        const result=await sharing.command(payload);
        accounts.record(actor,{type:"drive_connection",id:payload.name??"all",action:String(payload.command)});
        return reply(200,result);
      }
      if(req.url==="/api/backups"){
        if(pausing){
          if(!tray&&!can("site_admin"))return reply(403,"Only a site admin or backup software can pause the desk.");
          return reply(200,payload.command==="pause"?await contract.pause(payload.seconds):contract.resume(payload.id));
        }
        if(payload.command==="create")return reply(200,{name:backups.create()});
        if(payload.command!=="restore")return reply(400,"Unknown backup command");
        if(!can("site_admin"))return reply(403,"Only a site admin can restore a backup.");
        const version=backups.restore(payload.name,payload.id,payload.version,(before,after)=>
          recordDesk(actor,payload.id,{type:"restore"},before,after,{source:{kind:"import_file",name:payload.name}}));
        notify();connectors.wake();sharing.refresh(payload.id);purchasing.refresh();budgets.refresh();shipping.refresh();
        return reply(200,{version});
      }
      if(req.url==="/api/outbox"){
        if(payload.command==="enable"){
          if(!can("site_admin"))return reply(403,"Only a site admin can turn on export files.");
          outbox.enable(payload.id,site=>accounts.record(actor,{desk:payload.id,type:"outbox",id:site,action:"enable"}));
        }else if(payload.command==="publish")outbox.publish();
        else return reply(400,"Unknown export command");
        return reply(200,outbox.status(""));
      }
      if(delivery)return reply(200,external(payload));
      const {id,version}=payload;
      let {action}=payload;
      if(action.type==="delivery")return reply(403,"Use authenticated delivery endpoint");
      if(typeof id!=="string"||!/^[-a-z0-9_]{1,60}$/.test(id))return reply(400,"Use a lowercase desk ID");
      const row=db.prepare("SELECT * FROM desk WHERE id=?").get(id);
      if(!pos && version!==(row?.version??0)) return reply(409,"Desk changed. Refresh and retry.");
      if(!row&&(pos||action.type!=="create"))return reply(404,"Desk missing");
      const old=row&&JSON.parse(row.data);
      if(!pos&&action.type==="purchasing")action=purchasing.action(id,old,action.connect===true);
      if(!pos&&action.type==="budget")action=budgets.action(id,old,action.id);
      if(!pos&&action.type==="shipment")action=shipping.action(id,action);
      if(!pos&&action.type==="return")action=shipping.returned(id,action);
      const data=row?Ops.change(old,pos?{...action,type:"sale"}:action):Ops.create(action.config);
      if(data===old)return reply(200,{duplicate:true});
      db.exec("BEGIN IMMEDIATE");
      try{
        if(row){
          if(!db.prepare("UPDATE desk SET data=?,version=version+1 WHERE id=? AND version=?")
            .run(JSON.stringify(data),id,row.version).changes) throw Error("Refresh before editing");
          db.prepare("UPDATE business SET name=? WHERE id=?").run(data.config.name,id);
        }else{
          db.prepare("INSERT INTO business VALUES (?,?)").run(id,data.config.name);
          db.prepare("INSERT INTO desk VALUES (?,1,?)").run(id,JSON.stringify(data));
        }
        recordDesk(pos?{id:null,name:"Register · "+action.source}:actor,id,pos?{...action,type:"sale"}:action,old,data,
          pos?{source:{kind:"import_file",name:"pos"}}:{});
        db.exec("COMMIT");
      }catch(e){db.exec("ROLLBACK");throw e}
      notify();
      // Item IDs and the calendar decide which shared records this desk uses.
      if(action.type==="config"||action.type==="purchasing"){purchasing.refresh();budgets.refresh()}
      // New stock or a corrected sale may let a waiting shipment be counted.
      shipping.refresh();
      if(["create","tracking","purchase","supplier","supplierAccess"].includes(action.type))connectors.wake();
      if(action.type==="supplierAccess"||action.type==="supplier")sharing.enqueue(id,action.name);
      if(action.type==="purchase"&&!old.suppliers.includes(action.supplier))sharing.enqueue(id,action.supplier);
      reply(200,{version:(row?.version??0)+1});
    }catch(e){
      // A request that was already running when the pause began.
      if(paused()&&/readonly database/.test(e.message))return busy();
      reply(e.status??400,e.message);
    }
  });
  server.on("close",()=>{contract.close();backups.close();purchasing.close();budgets.close();shipping.close();outbox.close();sharing.close();connectors.close();feeds.close();db.close()});
  if(require.main===module)require("./suite-restart.cjs")("Production-demand-desk",{
    busy:()=>paused()||!sharing.idle(),
    closeStreams:()=>{for(const client of clients)client.end()}
  })(server);
  server.listen(port,"127.0.0.1",()=>{
    if(require.main===module&&!options.sample)require("./central-backup.cjs")();
    console.log("Production Demand Desk http://127.0.0.1:"+server.address().port);
    // Only after the port is ours, so a second copy cannot replace the running server's key.
    if(options.keyFile)try{fs.writeFileSync(options.keyFile,accounts.key,{mode:0o600})}
    catch(e){console.error("The Windows tray cannot sign in: "+e.message)}
  });
  return server;
}
// Where the database and backups live. DESK_DB and DESK_BACKUP_DIR win; otherwise a shared
// data root decides, and without one both stay beside the server as before.
start.paths=(env,dir=__dirname)=>{
  const beside=path.resolve(dir,"desk.sqlite");
  const placed=!env.DESK_DB&&env.DESK_DATA_ROOT?require("./dataroot.cjs").locate(env.DESK_DATA_ROOT,"desk","desk.sqlite",beside):null;
  return {db:env.DESK_DB?path.resolve(env.DESK_DB):placed?.db||beside,
    backups:env.DESK_BACKUP_DIR||placed?.backups||path.join(dir,"backups")};
};
// The installed monitor's own folder, which belongs to one Windows account and is never synced.
start.keyFile=env=>{
  const folder=env.DESK_LOG?path.dirname(env.DESK_LOG):env.LOCALAPPDATA&&path.join(env.LOCALAPPDATA,"ProductionDemandDesk");
  return folder&&fs.existsSync(folder)?path.join(folder,"desk.key"):undefined;
};
const demo=require.main===module&&process.argv.includes("--demo");
const placed=require.main===module&&!demo&&start.paths(process.env);
if(demo)require("./demo.cjs").run(start,{open:process.argv.includes("--open")});
else if(require.main===module) start(placed.db,Number(process.env.PORT||4387),process.env.DESK_POS_TOKEN,
  {directory:process.env.DESK_FEED_DIR||path.join(__dirname,"feeds"),provision:true,
    backups:placed.backups,root:process.env.DESK_DATA_ROOT,dataRoot:process.env.DESK_DATA_ROOT,keyFile:start.keyFile(process.env),
    env:{...process.env,DESK_GOOGLE_DRIVE_DIR:process.env.DESK_GOOGLE_DRIVE_DIR||
      (process.platform==="win32"?"G:/My Drive/Production Demand Desk":undefined)}});
module.exports=start;
