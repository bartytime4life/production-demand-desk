// Sign-in, accounts and the change record. Uses the helpers in desk.js.
const roleNames={planner:"Planner",buyer:"Buyer",receiver:"Receiver",site_admin:"Site admin"};
const roleChoices={"Planner":["planner"],"Planner and site admin":["planner","site_admin"],"Site admin only":["site_admin"],
  "Buyer (view only)":["buyer"],"Receiver (view only)":["receiver"]};
let session={required:false,user:null},listen=()=>{};
const signedOut=()=>session.required&&!session.user;
const viewOnly=()=>session.required&&!session.user?.roles.includes("planner");
async function answer(response){
  const result=await response.json();
  if(!response.ok)throw Error(result);
  return result;
}
async function api(url,options){
  const response=await fetch(url,options);
  if(response.status===401)askToSignIn();
  return response;
}
const post=async(url,body)=>answer(await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}));
function askToSignIn(){
  const dialog=$("signIn"),last=session.user;
  if(dialog.open)return;
  session={required:true,user:null};
  $("signInForm").replaceChildren();$("signInError").textContent="";
  const fields=form($("signInForm"),{name:["Your name",null,last?.name],password:["Password","password"]},"Sign in",async v=>{
    try{
      const {user}=await post("/api/session",v);
      // The same person keeps the page, with any unsaved edits.
      if(!last||last.id!==user.id){location.reload();return}
      session={required:true,user};
      dialog.close();showAccount();listen();sync();
    }catch(e){$("signInError").textContent=e.message;fields.password.value="";fields.password.focus()}
  });
  fields.name.autocomplete="username";fields.password.autocomplete="current-password";
  dialog.oncancel=e=>e.preventDefault();
  dialog.showModal();
  if(last)fields.password.focus();
}
function showAccount(){
  const b=$("account");
  b.hidden=false;
  b.textContent=session.user?.id?session.user.name+" · Sign out":"Turn on sign-in";
  b.onclick=session.user?.id?async()=>{
    if(dirty&&!confirm("Sign out and discard unsaved edits?"))return;
    try{await post("/api/session",{command:"out"});location.reload()}catch(e){notice(e.message)}
  }:()=>go(pages.indexOf("People & changes"));
}
async function startSession(){
  if(!online)return;
  session=await answer(await fetch("/api/session"));
  $("sample").hidden=!session.sample;
  $("apps").hidden=!!session.sample;
  if(signedOut())askToSignIn();else showAccount();
}
function people(){
  const me=session.user;
  const passwords=f=>{for(const [k,i] of Object.entries(f))if(i.type==="password"){i.autocomplete=k==="current"?"current-password":"new-password";if(k!=="current")i.minLength=10}};
  const run=async(body,done)=>{
    try{
      const {user}=await post("/api/accounts",body);
      session=await answer(await fetch("/api/session"));
      dirty=false;showAccount();render();notice(done(user),true);
    }catch(e){notice(e.message)}
    window.scrollTo(0,0);
  };
  const twice=v=>{if(v.password!==v.again)throw Error("The two passwords do not match.")};
  if(!session.required){
    const a=card("Turn on sign-in","Anyone who can open this desk can change it, and changes are recorded without a name. Create the first account to require sign-in from now on. It gets the Planner and Site admin roles.");
    passwords(form(a,{name:["Your name"],password:["Password (10 or more characters)","password"],again:["Repeat the password","password"]},"Create account and require sign-in",v=>{
      twice(v);run({command:"create",name:v.name,password:v.password},u=>"Sign-in is on. You are signed in as "+u.name+".");
    }));
  }else{
    const mine=card("Your account",me.name+" · "+me.roles.map(r=>roleNames[r]).join(", "));
    passwords(form(mine,{current:["Current password","password"],password:["New password (10 or more characters)","password"],again:["Repeat the new password","password"]},"Change password",v=>{
      twice(v);run({command:"password",current:v.current,password:v.password},()=>"Password changed. Other devices are signed out.");
    }));
    if(me.roles.includes("site_admin")){
      const a=card("People","Planners change plans, stock, sales and purchasing. Buyers and receivers can only view. Site admins manage people, restore backups and connect drives.");
      const host=node(a,"div");
      const choices=Object.keys(roleChoices);
      passwords(form(a,{name:["Name"],role:["Role",choices],password:["First password (10 or more characters)","password"]},"Add person",v=>
        run({command:"create",name:v.name,roles:roleChoices[v.role],password:v.password},u=>u.name+" can now sign in.")));
      api("/api/accounts").then(answer).then(list=>{
        if(!host.isConnected)return;
        for(const u of list){
          const panel=node(host,"section","","editorPanel");
          node(panel,"strong",u.name+(u.active?"":" · Closed"));
          const current=choices.find(k=>roleChoices[k].join()===u.roles.join())??u.roles.map(r=>roleNames[r]).join(", ");
          form(panel,{role:["Role for "+u.name,choices.includes(current)?choices:[current,...choices],current],
            state:["Sign-in for "+u.name,["Allowed","Closed"],u.active?"Allowed":"Closed"]},"Save person",v=>
            run({command:"update",id:u.id,roles:roleChoices[v.role]??u.roles,active:v.state==="Allowed"},()=>u.name+" saved."));
          if(u.id!==me.id)passwords(form(panel,{password:["New password for "+u.name,"password"]},"Reset password",v=>
            run({command:"password",id:u.id,password:v.password},()=>"Password reset. "+u.name+" has to sign in again.")));
        }
      }).catch(e=>notice(e.message));
    }
  }
  const log=card("Change record","Every saved change to this desk, newest first. Entries cannot be edited or deleted, and restoring a backup does not remove them.");
  const list=node(log,"div"),cursor=[];
  async function show(){
    const {changes,more}=await answer(await api("/api/changes?"+new URLSearchParams({desk:active,before:cursor.at(-1)??""})));
    if(!list.isConnected)return;
    list.replaceChildren();
    const text=v=>v===null?"—":JSON.stringify(v,null,1).replace(/[{}"]/g,"").replace(/^\s*,?\n/gm,"").trim();
    const short=v=>td=>{
      const s=text(v);td.className="change";
      if(s.length<=120){td.textContent=s;return}
      const more=node(td,"details");node(more,"summary",s.slice(0,60).replace(/\s+/g," ")+"…");node(more,"div",s);
    };
    table(list,["Time","Who","Change","Record","Before","After"],changes.map(r=>[new Date(r.at).toLocaleString(),r.user_name,
      r.action,r.record_type.replaceAll("_"," ")+" · "+r.record_id,short(r.before),short(r.after)]));
    if(cursor.length)button(list,"Newer",()=>{cursor.pop();show()});
    if(more)button(list,"Older",()=>{cursor.push(changes.at(-1).id);show()});
  }
  show().catch(e=>{if(list.isConnected)list.textContent="Change record unavailable. "+e.message});
}
