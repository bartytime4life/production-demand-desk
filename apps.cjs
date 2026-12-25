// The other apps of the suite: where each one opens, whether it is running, and what it shares with the desk.
// Each address is a link only. Nothing is sent there.
const net=require("node:net");
const known=[
  ["sales","Sales",4360,"Quotes and customer orders"],
  ["purchasing","Purchasing Manager",4320,"Buys and stocks the parts"],
  ["shipping","Shipping & Receiving",4340,"What leaves and arrives"],
  ["ledger","Ledger",8766,"Customers, invoices and budgets"],
  ["operations","Operations",4350,"Checks that the records agree"],
  ["workflow","Workflow",4370,"Tasks for the team"],
  ["maintenance","Maintenance",4388,"Machines, repairs and spare parts"],
  ["safety","Compliance & Safety",4410,"Inspections and what is due"],
  ["training","Continuing Education & Training",4400,"Courses and renewals"],
  ["payroll","Payroll",4420,"Hours and pay"],
  ["portal","Employee Portal",4430,"News, forms and questions"],
  ["support","Product Support",4440,"Warranties and customer cases"]
];
const local=/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

// DESK_SALES_URL and so on. Without one, an app is expected at its usual port on this computer.
function addresses(env={}){
  return known.map(([app,name,port,about])=>{
    const setting="DESK_"+app.toUpperCase()+"_URL",value=env[setting];
    if(!value)return {app,name,about,url:"http://127.0.0.1:"+port};
    if(URL.canParse(value)&&new URL(value).origin===value&&(value.startsWith("https://")||local.test(value)))return {app,name,about,url:value};
    return {app,name,about,url:null,problem:setting+" must be an HTTPS address, or one on this computer, with no slash at the end."};
  });
}
// Only this computer is checked. null means the app is somewhere else, so the desk cannot tell.
function running(url,wait=600){
  if(!url||!local.test(url))return Promise.resolve(null);
  const {hostname,port}=new URL(url);
  return new Promise(done=>{
    const socket=net.connect({host:hostname,port:Number(port)||80});
    const finish=answer=>{socket.destroy();done(answer)};
    socket.setTimeout(wait,()=>finish(false));
    socket.once("connect",()=>finish(true)).once("error",()=>finish(false));
  });
}
// `shares` has a sentence and whether it is connected, for the apps that exchange records with the desk.
async function list(links,shares){
  return Promise.all(links.map(async link=>({...link,running:await running(link.url),shares:shares[link.app]??null})));
}
// What the desk can tell about each connection from its own side.
function connections({root,pos,outbox,purchasing,budget}){
  const on=!!outbox.desk&&!outbox.error;
  const files=on?null:outbox.error?"Export files have a problem. See Settings.":
    root?"Turn on export files in Settings.":"Set DESK_DATA_ROOT to the shared data folder.";
  const share=(connected,text)=>({connected,text});
  return {
    sales:!pos?share(false,"Set DESK_POS_TOKEN to receive orders."):on?share(true,"Ready to receive orders."):share(false,files),
    purchasing:purchasing.error&&purchasing.connected?share(false,"Its records can't be read. See Purchasing."):
      !purchasing.connected?share(false,root?"Choose Use Purchasing Manager in Purchasing.":files):
      on?share(true,"Stock, orders and costs come from here."):share(false,files),
    shipping:on?share(true,"Sales to ship are shared."):share(false,files),
    ledger:on?share(true,budget?"Prices are shared. The budget comes from here.":"Prices are shared for invoices."):share(false,files),
    operations:on?share(true,"Reads the desk's shared records."):share(false,files),
    workflow:on?share(true,"Reads the desk's shared records."):share(false,files),
    support:on?share(true,"Shows the order behind a case."):share(false,files)
  };
}
module.exports={addresses,running,list,connections};
