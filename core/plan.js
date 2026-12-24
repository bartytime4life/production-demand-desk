// All dates are relative week numbers. Negative offsets remain visible.
function plan({items,capacity,forecast,orders,strategy,approved,policy={},calendars=[],locks=[],weekStart,timeZone,currentWeek=1,
  products=[{name:items[0].name,forecast,orders,strategy,approved}],
  horizon=products[0]?.forecast?.length}) {
  function count(n) {
    if (!Number.isSafeInteger(n) || n<0) throw Error("Use nonnegative whole numbers within safe range.");
    return n;
  }
  if(!Number.isInteger(horizon)||horizon<1||horizon>520) throw Error("Choose 1–520 weeks.");
  if(!Number.isInteger(currentWeek)||currentWeek<1||currentWeek>horizon) throw Error("Choose a current week inside the planning horizon.");
  for(const l of locks)if(l.finish<currentWeek)
    throw Error("Record any output from "+l.id+" and unlock it before planning from Week "+currentWeek+".");
  if(!["due","orders","priority","review"].includes(policy.rule??"due")||
     !["planned","firm"].includes(policy.supply??"planned"))throw Error("Unknown scheduling policy");
  const index=new Map(items.map(i=>[i.name,i]));
  if(index.size!==items.length) throw Error("Give each item a unique name.");
  if(!products.length) throw Error("Add at least one finished product.");
  const roots=new Map();
  for(const p of products){
    const rank=p.priority??50;
    if(!Number.isInteger(rank)||rank<1||rank>100)throw Error("Priority must be between 1 and 100.");
    if(!index.get(p.name)?.center||roots.has(p.name)) throw Error("Each product must match a unique made item.");
    if(!["MTS","MTO","ATO","ETO"].includes(p.strategy)) throw Error("Unknown strategy");
    for(const series of [p.forecast,p.orders]){
      if(!Array.isArray(series)||series.length!==horizon) throw Error("Enter "+horizon+" weeks for "+p.name);
      series.forEach(count);
    }
    const demand=p.orders.map((n,i)=>p.strategy==="MTS"?Math.max(n,p.forecast[i]):n);
    const hold=p.strategy==="ETO" && p.approved!==true;
    roots.set(p.name,{...p,hold,demand});
  }
  const sorted=[], seen=new Set(), visiting=new Set();
  function visit(name){
    if(visiting.has(name)) throw Error("Circular BOM at "+name);
    if(seen.has(name)) return;
    const item=index.get(name);
    if(!item || typeof name!=="string" || !name.trim()) throw Error("Missing item "+name);
    visiting.add(name);
    for(const n of [item.lead,item.stock??0,item.safety??0]) count(n);
    if(item.lead>520) throw Error("Lead time must be at most 520 weeks.");
    for(const [week,n] of Object.entries(item.receipts??{})){
      if(!/^[1-9][0-9]*$/.test(week)||Number(week)>horizon) throw Error("Receipt outside planning horizon");
      count(n);
    }
    if(item.center){
      if(typeof item.center!=="string" || !Object.hasOwn(capacity,item.center) || !count(item.minutes)) throw Error("Provide capacity and minutes for "+name);
      count(capacity[item.center]);
    }
    for(const [child,n] of Object.entries(item.parts??{})){
      if(roots.has(child)&&!visiting.has(child))throw Error("Use a separate subassembly item for "+child);
      if(!item.center || !count(n)) throw Error("Only made items can have parts. Use positive quantities.");
      visit(child);
    }
    visiting.delete(name); seen.add(name); sorted.unshift(item);
  }
  for(const name of roots.keys()) visit(name);
  // Kept only for its stock or history. It is checked like the rest but nothing plans it.
  for(const i of items)if(i.spare)visit(i.name);
  if(seen.size!==items.length) throw Error("Connect every item to a finished product.");
  const schedules=[...roots.values()];
  const hold=schedules.every(p=>p.hold);
  const demand=schedules.length===1?schedules[0].demand:undefined;
  const factory=typeof require==="function"?require("./calendar.js"):makeCalendar;
  const clock=(typeof require==="function"?require("./time.js"):deskClock)({weekStart,timeZone});
  const calendar=()=>factory({capacity,horizon,index,calendars,locks,clock});
  const review=calendar(), fixed=new Map(), rows=[], prior=[], needs=new Map(items.map(i=>[i.name,new Map()]));
  // Which product demand each component need comes from, as item -> week -> demand keys.
  const causes=new Map(items.map(i=>[i.name,new Map()]));
  // Enable safety replenishment only on active paths. A held product must
  // not disable a shared component needed by another product.
  const active=new Set();
  function activate(name){
    if(active.has(name))return;
    active.add(name);
    for(const child of Object.keys(index.get(name).parts??{})){
      activate(child);
    }
  }
  for(const p of schedules){
    if(p.hold || (!p.demand.some(Boolean)&&p.strategy!=="ATO"&&p.strategy!=="MTS"))continue;
    activate(p.name);
    p.demand.forEach((n,i)=>needs.get(p.name).set(i+1,n));
  }
  for(const lock of review.ordered(locks)){
    if(roots.get(lock.item)?.hold)throw Error("Unlock "+lock.id+" before putting its product on engineering hold.");
    activate(lock.item);
    if(!fixed.has(lock.item))fixed.set(lock.item,new Map());
    const dates=fixed.get(lock.item);
    dates.set(lock.finish,count((dates.get(lock.finish)??0)+lock.qty));
    review.place(index.get(lock.item),lock.start,lock.qty,null,lock);
  }
  for(const item of sorted){
    if(!active.has(item.name))continue;
    const product=roots.get(item.name);
    const gross=needs.get(item.name);
    let stock=item.stock??0;
    // Match fixed completions to demand from that week forward before
    // assigning surplus to older backlog. Never displace an earlier
    // feasible build just because a later order has been frozen.
    const coverage=new Map(),surplus=new Map();
    if(product&&fixed.has(item.name)){
      let projectedStock=stock,credit=0;
      const gaps=[],preparation=[];
      for(let w=1;w<=horizon;w++){
        projectedStock+=(item.receipts?.[w]??0)-(gross.get(w)??0);
        const gap=Math.max(0,(item.safety??0)-projectedStock);
        projectedStock+=gap;
        const locked=fixed.get(item.name).get(w)??0;
        credit=count(credit+locked);
        const take=Math.min(credit,gap);
        credit-=take;
        coverage.set(w,take);
        if(product.strategy==="ATO")
          preparation.push({week:w,available:credit,qty:Math.min(locked,Math.max(0,product.forecast[w-1]-gap))});
        if(take<gap)gaps.push([w,gap-take]);
      }
      for(const [w,gap] of gaps){
        if(!credit)break;
        const take=Math.min(credit,gap);
        coverage.set(w,coverage.get(w)+take);
        credit-=take;
      }
      // Only surplus locks can replace forecast preparation in their finish
      // week. Work backwards, respecting the balance after every week's
      // orders and safety so a later lock cannot free units needed earlier.
      for(const {week,available,qty} of preparation.reverse()){
        credit=Math.min(credit,available);
        if(!credit)break;
        const spare=Math.min(credit,qty);
        if(spare)surplus.set(week,spare);
        credit-=spare;
      }
    }
    let projected=stock;
    for(let week=Math.min(1,...gross.keys());week<=horizon;week++){
      const qty=gross.get(week)??0, inbound=item.receipts?.[week]??0;
      const locked=fixed.get(item.name)?.get(week)??0;
      const available=count(stock+inbound+(product?0:locked));
      const required=Math.max(0,count(qty+(item.safety??0))-available);
      const covered=coverage.get(week)??0;
      const flexible=required-covered,net=count(flexible+locked);
      const partsOnly=product?.strategy==="ATO"
        ?Math.max(0,product.forecast[week-1]-required-(surplus.get(week)??0)):0;
      const release=week-item.lead;
      if(!Number.isSafeInteger(release)) throw Error("Lead time too large");
      const end=projected+inbound+net-qty;
      const cause=causes.get(item.name).get(week)??new Set();
      if(product){
        if(product.orders[week-1])cause.add(JSON.stringify([item.name,week,"Order"]));
        if(product.demand[week-1]>product.orders[week-1])cause.add(JSON.stringify([item.name,week,"Plan"]));
        if(partsOnly)cause.add(JSON.stringify([item.name,week,"Parts"]));
      }
      if(qty || inbound || net || product)
        rows.push({name:item.name,make:!!item.center,week,qty,stock:projected,inbound,net,end,release,locked,flexible,required,
          ...partsOnly&&{partsOnly},...!item.center&&{demand:[...cause].map(v=>JSON.parse(v))}});
      stock=count(available+required-qty);
      projected=end;
      // A locked run that started before this week has already drawn its parts.
      const consuming=release<currentWeek?net-locked:net;
      const base=consuming+partsOnly;
      for(const [child,n] of Object.entries(item.parts??{})){
        if(!base) continue;
        const bucket=needs.get(child);
        bucket.set(release,count((bucket.get(release)??0)+base*n));
        const from=causes.get(child);
        from.set(release,new Set([...from.get(release)??[],...cause]));
      }
      if(flexible && item.center){
        if(release>=1){review.place(item,release,flexible,null,null,true);continue}
        let load=prior.find(l=>l.center===item.center && l.week===release);
        if(!load){
          load={center:item.center,week:release,minutes:0,limit:capacity[item.center],contributions:[]};
          prior.push(load);
        }
        load.minutes=count(load.minutes+flexible*item.minutes);
        load.contributions.push({name:item.name,minutes:flexible*item.minutes});
      }
    }
  }
  const baseline={hold,demand,schedules,rows,loads:[...prior,...review.loads()].sort((a,b)=>a.week-b.week)};
  if(policy.rule==="review")return baseline;
  const level=typeof require==="function"?require("./level.js"):levelPlan;
  return level({baseline,sorted,active,roots,index,capacity,horizon,policy,calendar,locks,currentWeek});
}
if(typeof module!=="undefined") module.exports=plan;
