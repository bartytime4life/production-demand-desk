// The Business apps window: a link to each app of the suite, and what it shares with this desk.
{
  const dialog=$("appsDialog"),list=$("appsList");
  const tile=(parent,{name,about,url,problem,running,shares})=>{
    const box=node(parent,"div","","appTile");
    if(url){
      const link=node(box,"a",name+" ↗");
      link.href=url;link.target="_blank";link.rel="noopener noreferrer";
    }else node(box,"strong",name);
    node(box,"p",about);
    if(problem)node(box,"p",problem,"off");
    else if(running===false)node(box,"small","Not running on this computer");
    else if(running)node(box,"small","Running");
    if(shares)node(box,"p",(shares.connected?"✓ ":"")+shares.text,shares.connected?"on":"off");
  };
  const group=(title,apps)=>{
    node(list,"h3",title);
    const grid=node(list,"div","","appTiles");
    for(const app of apps)tile(grid,app);
  };
  $("apps").onclick=async()=>{
    list.replaceChildren();node(list,"p","Checking your apps…");
    if(!dialog.open)dialog.showModal();
    try{
      const {apps}=await answer(await api("/api/apps"));
      list.replaceChildren();
      group("Share records with the desk",apps.filter(a=>a.shares));
      group("Keep their own records",apps.filter(a=>!a.shares));
      const help=node(node(list,"p"),"a","How to connect your apps");
      help.href="help.html#suite";help.target="_blank";help.style.color="#12634d";
    }catch(e){list.replaceChildren();node(list,"p",e.message)}
  };
  $("closeApps").onclick=()=>dialog.close();
}
