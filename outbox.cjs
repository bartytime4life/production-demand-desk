// Publishes demand signals and material requirements as files Purchasing Manager, Ledger
// and Shipping & Receiving can read. Format: docs/alignment/outbox.md. Every new version of a record is
// stored with the desk change that caused it, then written out in batches, so a crash
// or a missing folder delays a file but never loses or repeats one.
const {createHash}=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const Ops=require("./core/operations.js");
const deskClock=require("./core/time.js");
const {readSite,synced}=require("./dataroot.cjs");
const spec=JSON.parse(fs.readFileSync(path.join(__dirname,"docs","alignment","CHECKSUMS.json"),"utf8")).version;
const types=["demand_signal","material_requirement"];
const check=(ok,message)=>{if(!ok)throw Error(message)};

// What still has to be built for each open sale and forecast. Stock above the safety level, then the
// plan's completions, go to the earliest demand first. Units the plan has no room for have no dates.
function builds(data,c,clock,result){
  const found=new Map(),now=c.currentWeek??1;
  for(const p of result.schedules){
    // A product that is not kept in stock has no build to record.
    if(c.products.find(v=>v.name===p.name)?.stocked===false)continue;
    const item=c.items.find(i=>i.name===p.name),wanted=[];
    for(const s of data.sales)if(s.item===p.name)wanted.push({id:s.signal,week:s.week,qty:Ops.saleUnits(s)-s.filled});
    for(const f of data.forecastSignals??[])if(f.item===p.name&&f.week>=now)
      wanted.push({id:f.id,week:f.week,qty:p.demand[f.week-1]-p.orders[f.week-1],forecast:true});
    wanted.sort((a,b)=>a.week-b.week||Number(!!a.forecast)-Number(!!b.forecast));
    let stock=Math.max(0,Ops.balance(data,p.name)-(item.safety??0));
    const made=result.rows.filter(r=>r.name===p.name&&r.net>0).map(r=>({week:r.week,start:r.release,qty:r.net}));
    for(const w of wanted){
      const held=Math.min(stock,Math.max(0,w.qty)),list=[];
      stock-=held;
      let left=w.qty-held;
      while(left>0){
        const run=made[0],qty=run?Math.min(left,run.qty):left;
        list.push({qty,start_date:run?clock.date(run.start):null,finish_date:run?clock.date(run.week):null});
        left-=qty;
        if(run&&!(run.qty-=qty))made.shift();
      }
      if(list.length)found.set(w.id,{builds:list});
    }
  }
  return found;
}

// The desk's current demand signals and requirements in the shared format.
function records(data){
  const c=Ops.normalize(data.config),clock=deskClock(c),now=c.currentWeek??1;
  const ids=new Map(c.items.map(i=>[i.name,i.id])),list=[],signals=new Map();
  const add=(type,id,record)=>list.push({type,id,record});
  const {result}=Ops.analyze(data),toBuild=builds(data,c,clock,result);
  // The planner names the demand behind each purchase by product, week and kind.
  const cause=(id,...parts)=>{const key=JSON.stringify(parts);signals.set(key,[...signals.get(key)??[],id])};
  for(const s of data.sales){
    const units=Ops.saleUnits(s);
    add("demand_signal",s.signal,{kind:"sale",item:ids.get(s.item),qty:units||s.qty,
      // A later correction can move the sale to another week than its original date.
      due_date:s.date&&clock.weekOf(s.date)===s.week?s.date:clock.date(s.week),
      status:!units?"cancelled":s.filled>=units?"fulfilled":"confirmed",
      customer:s.customer??null,price:s.price,currency:c.currency,ship_to:s.shipTo??null,order_reference:s.orderReference??null,
      description:s.item,fulfilled_qty:s.filled,
      // Shipments that fulfilled_qty already counts, so Shipping & Receiving does not count them twice.
      shipments:(data.shipments??[]).filter(v=>v.lines.some(l=>l.signal===s.signal)&&
        !v.lines.some(l=>l.signal===s.signal&&Ops.unverifiedShipmentLine(l))).map(v=>v.id),
      // Customer returns that fulfilled_qty no longer counts.
      returns:(data.returns??[]).filter(v=>v.lines.some(l=>l.signal===s.signal)).map(v=>v.id),
      // Present only while something has to be built.
      ...toBuild.get(s.signal)});
    if(units>s.filled)cause(s.signal,s.item,s.week,"Order");
  }
  for(const f of data.forecastSignals??[]){
    const product=c.products.find(p=>p.name===f.item),qty=product?.forecast[f.week-1];
    // A forecast set back to zero is withdrawn, like any other record no longer listed.
    if(!qty)continue;
    const filled=data.sales.filter(s=>s.item===f.item&&s.week===f.week).reduce((n,s)=>n+s.filled,0);
    const status=filled>=qty?"fulfilled":f.week<now?"cancelled":"draft";
    add("demand_signal",f.id,{kind:"forecast",item:ids.get(f.item),qty,due_date:clock.date(f.week),status,...toBuild.get(f.id)});
    for(const kind of ["Plan","Parts"])cause(f.id,f.item,f.week,kind);
  }
  const rows=new Map(result.rows.filter(r=>!r.make).map(r=>[JSON.stringify([r.name,r.week]),r.demand]));
  for(const m of data.requirements??[])if(ids.has(m.item))
    add("material_requirement",m.id,{item:ids.get(m.item),qty:m.qty,need_date:clock.date(m.week),release_date:clock.date(m.release),
      // Empty when only safety stock or a locked production order needs the item.
      sources:[...new Set((rows.get(JSON.stringify([m.item,m.week]))??[]).flatMap(v=>signals.get(JSON.stringify(v))??[]))].sort(),status:m.status,
      // Whose stock and orders were subtracted, so Purchasing Manager does not subtract them twice.
      stock_from:Ops.linked(data,c.items.find(i=>i.name===m.item))?"purchasing":"desk"});
  return list;
}

function startOutbox({db,root,every=60000,now=Date.now,paused=()=>false}){
  db.exec(`CREATE TABLE IF NOT EXISTS outbox_desk(
      only INTEGER PRIMARY KEY CHECK(only=1), desk TEXT NOT NULL REFERENCES business(id), site TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS outbox_file(
      type TEXT NOT NULL, seq INTEGER NOT NULL, name TEXT NOT NULL, spec TEXT NOT NULL, at TEXT NOT NULL,
      bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, records INTEGER NOT NULL, PRIMARY KEY(type,seq)) STRICT;
    CREATE TABLE IF NOT EXISTS outbox_line(
      n INTEGER PRIMARY KEY, type TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, at TEXT NOT NULL,
      by TEXT NOT NULL, record TEXT NOT NULL, seq INTEGER, UNIQUE(type,id,rev)) STRICT;
    CREATE INDEX IF NOT EXISTS outbox_by_file ON outbox_line(type,seq);`);
  const folder=root&&path.join(root,"outbox","desk");
  let error=null,due=true;
  const chosen=()=>db.prepare("SELECT desk,site FROM outbox_desk").get();
  const load=id=>{const row=db.prepare("SELECT data FROM desk WHERE id=?").get(id);return row&&JSON.parse(row.data)};

  // Returns the site, or throws with what to put right first.
  function ready(data,site=chosen()?.site){
    check(root,"Set DESK_DATA_ROOT to the shared data folder first.");
    check(path.isAbsolute(root),"The data root must be a full path.");
    check(!synced(root),"The shared data folder is inside a synced folder. Move it to this computer's own disk.");
    const found=readSite(root);
    check(found,"Add site.json to the shared data folder first. It names the site, currency and time zone.");
    check(!site||site===found.site,"site.json now names the site "+found.site+", but files were already published for "+site+".");
    const c=Ops.normalize(data.config);
    check(c.weekStart,"Save a planning Monday in Settings first. Exported dates depend on it.");
    check(c.currency===found.currency,"This desk uses "+c.currency+", but the site uses "+found.currency+".");
    check((c.timeZone??"UTC")===found.time_zone,"This desk's time zone is "+(c.timeZone??"UTC")+", but the site's is "+found.time_zone+".");
    return found;
  }
  // Stores a new version of every record that differs from the last one stored.
  // Call inside the transaction that saves the desk.
  function stage(desk,data){
    if(chosen()?.desk!==desk)return;
    due=true;
    let list;
    try{ready(data);list=records(data)}
    catch(e){error=e.message;return} // Never blocks the save. The next publish catches up.
    const last=new Map(db.prepare("SELECT type,id,max(rev) AS rev,record FROM outbox_line GROUP BY type,id").all()
      .map(r=>[r.type+" "+r.id,{...r,record:JSON.parse(r.record)}]));
    const listed=new Set(list.map(r=>r.type+" "+r.id));
    // A record the desk no longer has, for example after a restore, is withdrawn.
    for(const [key,r] of last)if(!listed.has(key)&&r.record.status!=="cancelled")
      list.push({type:r.type,id:r.id,record:{...r.record,status:"cancelled"}});
    const at=new Date(now()).toISOString();
    const by=db.prepare("SELECT user_id FROM change_record WHERE desk=? ORDER BY id DESC LIMIT 1").get(desk)?.user_id??"desk";
    const insert=db.prepare("INSERT INTO outbox_line(type,id,rev,at,by,record) VALUES(?,?,?,?,?,?)");
    for(const {type,id,record} of list){
      const old=last.get(type+" "+id);
      const {id:_,updated_at,updated_by,...before}=old?.record??{};
      if(old&&JSON.stringify(Object.entries(before).sort())===JSON.stringify(Object.entries(record).sort()))continue;
      insert.run(type,id,(old?.rev??0)+1,at,by,JSON.stringify({id,...record,updated_at:at,updated_by:by}));
    }
  }
  const body=(site,version,lines)=>lines.map(l=>JSON.stringify({spec:version,site,module:"desk",type:l.type,id:l.id,
    rev:l.rev,at:l.at,by:l.by,record:JSON.parse(l.record)})+"\n").join("");
  const sha=text=>createHash("sha256").update(text).digest("hex");
  // Readers ignore .partial files, so they never see half a file.
  function place(name,text){
    const target=path.join(folder,name);
    fs.writeFileSync(target+".partial",text,{flush:true});
    fs.renameSync(target+".partial",target);
  }
  function transaction(work){
    db.exec("BEGIN IMMEDIATE");
    try{const result=work();db.exec("COMMIT");return result}catch(e){db.exec("ROLLBACK");throw e}
  }
  function write(){
    const {desk,site}=chosen(),data=load(desk);
    ready(data);
    fs.mkdirSync(folder,{recursive:true});
    const present=new Set(fs.readdirSync(folder).filter(n=>/^desk\.[a-z_]+\.\d{6,}\.jsonl$/.test(n)));
    const known=new Map(db.prepare("SELECT name,bytes,sha256 FROM outbox_file ORDER BY type,seq").all().map(f=>[f.name,f]));
    const extra=[...present].filter(n=>!known.has(n)).sort();
    check(!extra.length,"The export folder holds "+extra[0]+", which this desk has no record of. The database may be an older copy. Nothing was published.");
    // Check every existing batch before assigning pending lines or rebuilding a missing file.
    for(const f of known.values())if(present.has(f.name)){
      const file=path.join(folder,f.name);
      check(fs.statSync(file).size===f.bytes&&sha(fs.readFileSync(file))===f.sha256,
        f.name+" was changed after it was published. Move it outside the export folder, then publish again to write the original.");
    }
    transaction(()=>{
      stage(desk,data);
      for(const type of types){
        const lines=db.prepare("SELECT * FROM outbox_line WHERE type=? AND seq IS NULL ORDER BY n").all(type);
        if(!lines.length)continue;
        const seq=(db.prepare("SELECT max(seq) AS last FROM outbox_file WHERE type=?").get(type).last??0)+1,text=body(site,spec,lines);
        db.prepare("INSERT INTO outbox_file(type,seq,name,spec,at,bytes,sha256,records) VALUES(?,?,?,?,?,?,?,?)")
          .run(type,seq,"desk."+type+"."+String(seq).padStart(6,"0")+".jsonl",spec,new Date(now()).toISOString(),Buffer.byteLength(text),sha(text),lines.length);
        db.prepare("UPDATE outbox_line SET seq=? WHERE type=? AND seq IS NULL").run(seq,type);
      }
    });
    const files=db.prepare("SELECT * FROM outbox_file ORDER BY type,seq").all();
    for(const f of files){
      if(present.has(f.name))continue;
      const text=body(site,f.spec,db.prepare("SELECT * FROM outbox_line WHERE type=? AND seq=? ORDER BY n").all(f.type,f.seq));
      check(sha(text)===f.sha256,"Could not rebuild "+f.name+".");
      place(f.name,text);
    }
    const manifest=JSON.stringify({spec,site,module:"desk",files:files.map(({name,bytes,sha256,records})=>({name,bytes,sha256,records}))})+"\n";
    let current;
    try{current=fs.readFileSync(path.join(folder,"manifest.json"),"utf8")}catch{}
    if(current!==manifest)place("manifest.json",manifest);
  }
  function publish(){
    check(chosen(),"Turn on export files first.");
    try{write();due=false;error=null}
    catch(e){error=e.message;throw e}
  }
  function attempt(){
    if(!due||!chosen())return;
    const before=error;
    try{publish()}catch(e){if(e.message!==before)console.error("Export files not written: "+e.message)}
  }
  // One desk per site: a second desk would issue the same DS- and MR- numbers.
  function enable(desk,record=()=>{}){
    check(!chosen(),"Export files are already on for a desk.");
    const data=load(desk);
    check(data,"Unknown desk");
    const {site}=ready(data);
    transaction(()=>{
      db.prepare("INSERT INTO outbox_desk VALUES(1,?,?)").run(desk,site);
      record(site);
    });
    due=true;
    publish();
  }
  function status(desk){
    const on=chosen(),latest=db.prepare("SELECT name,at FROM outbox_file ORDER BY at DESC,rowid DESC LIMIT 1").get();
    let blocked=null;
    if(!on&&root)try{const data=load(desk);if(data)ready(data)}catch(e){blocked=e.message}
    return {available:!!root,desk:on?.desk??null,site:on?.site??null,folder:folder??null,error:on?error:null,blocked,latest:latest??null,
      files:db.prepare("SELECT count(*) AS n FROM outbox_file").get().n,
      waiting:db.prepare("SELECT count(*) AS n FROM outbox_line WHERE seq IS NULL").get().n};
  }
  // The server makes the first attempt after updating older saved desks.
  const timer=setInterval(()=>{if(!paused())attempt()},every);
  timer.unref();
  return {stage,publish,attempt,enable,status,desk:()=>chosen()?.desk,close:()=>clearInterval(timer)};
}
module.exports={startOutbox,records,spec};
