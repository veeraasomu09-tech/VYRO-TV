function expiryFromParams(d,e){
 if(!d.length&&!e.length)return {start:null,end:null};
 if(d.length!==1||e.length!==1)throw Error('Missing or duplicate signing parameters.');
 const m=/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(d[0]);
 if(!m||!/^\d+$/.test(e[0]))throw Error('Invalid signing parameters.');
 const n=Number(e[0]);if(!Number.isSafeInteger(n)||n<1||n>604800)throw Error('Invalid signing duration.');
 const iso=`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z`,start=Date.parse(iso);
 if(!Number.isFinite(start)||new Date(start).toISOString()!==iso)throw Error('Invalid signing timestamp.');
 return {start,end:start+n*1000};
}
function status(x,now=Date.now()){
 if(x.end===null)return 'Unknown';
 if(now>=x.end)return 'Expired';
 if(now<x.start)return 'Not yet valid';
 return x.end-now<=86400000?'Expiring soon':'Active';
}
function parseExpiry(raw){const u=new URL(raw.trim());if(u.protocol!=='https:'||u.username||u.password)throw Error('Enter a valid HTTPS URL.');return {...expiryFromParams(u.searchParams.getAll('X-Amz-Date'),u.searchParams.getAll('X-Amz-Expires')),host:u.hostname};}

const el=id=>document.getElementById(id);
const fmt=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'medium'});
let records=[],filter='All',timer=null,refreshTimer=null,controller=null;
function time(t){return t===null?'Unknown':fmt.format(new Date(t))+' IST';}
function duration(ms){const s=Math.max(0,Math.ceil(ms/1000));return [Math.floor(s/86400)+'d',Math.floor(s/3600)%24+'h',Math.floor(s/60)%60+'m',s%60+'s'].join(' ');}
function details(x,now){
 if(x.kind==='Missing URL')return 'No saved video URL.';
 if(x.kind==='Invalid URL')return 'Invalid HTTPS URL or signing parameters.';
 if(x.end===null)return 'No supported expiry metadata in this URL.';
 return 'Signed: '+time(x.start)+'\nExpires: '+time(x.end)+'\nValidity: '+duration(x.end-x.start)+'\n'+(now>=x.end?'Expired '+duration(now-x.end)+' ago':now<x.start?'Starts in '+duration(x.start-now):duration(x.end-now)+' remaining');
}
function rowStatus(x,now){return x.kind||status(x,now);}
export function describeExpiry(input){
 if(!input.trim())return 'Paste a link to calculate its expiry.';
 try{const x=parseExpiry(input);return status(x)+'\n'+details(x,Date.now());}catch(e){return e.message;}
}
function recordFor(row){
 const id=String(row.id),name=String(row.title||'Untitled');
 const raw=typeof row.video_url==='string'?row.video_url.trim():'';
 if(!raw)return {id,name,host:'',start:null,end:null,kind:'Missing URL'};
 try{return {id,name,...parseExpiry(raw)};}catch{return {id,name,host:'',start:null,end:null,kind:'Invalid URL'};}
}
function node(tag,text,cls){const e=document.createElement(tag);if(text!==null)e.textContent=text;if(cls)e.className=cls;return e;}
const groups=['All','Active','Expiring soon','Expired','Not yet valid','Unknown','Invalid URL','Missing URL'];
function render(){
 const now=Date.now(),stats=el('lm-stats'),list=el('lm-list'),q=el('lm-search').value.trim().toLowerCase();
 if(!stats.children.length){groups.forEach(g=>{const b=node('button',null,'lm-stat');b.type='button';b.append(node('span',g),node('strong','0'));b.addEventListener('click',()=>{filter=g;render();});stats.append(b);});}
 const counts=Object.fromEntries(groups.map(g=>[g,0]));counts.All=records.length;for(const r of records)counts[rowStatus(r,now)]++;
 groups.forEach((g,i)=>{const b=stats.children[i];b.setAttribute('aria-pressed',String(filter===g));b.lastChild.textContent=String(counts[g]);});
 const shown=records.filter(r=>(filter==='All'||rowStatus(r,now)===filter)&&r.name.toLowerCase().includes(q)).sort((a,b)=>(a.end??Infinity)-(b.end??Infinity)||a.name.localeCompare(b.name));
 const ids=JSON.stringify(shown.map(r=>[r.id,r.name,r.host,r.start,r.end,r.kind]));
 if(list.dataset.ids!==ids||!list.children.length){
   list.dataset.ids=ids;list.replaceChildren();
   if(!shown.length)list.append(node('p','No matching video links.','hint'));
   for(const r of shown){
     const row=node('article',null,'lm-row'),body=node('div',null),title=node('strong',r.name),state=node('p','','lm-status'),d=node('p','');
     state.dataset.part='status';d.dataset.part='details';body.append(title);if(r.host)body.append(node('p',r.host));body.append(state,d);row.append(body);list.append(row);
   }
 }
 shown.forEach((r,i)=>{const row=list.children[i];row.dataset.status=rowStatus(r,now);row.querySelector('[data-part="status"]').textContent=rowStatus(r,now);row.querySelector('[data-part="details"]').textContent=details(r,now);});
}
export function mountLinkManager(loadRows){
 unmountLinkManager();filter='All';controller=new AbortController();const session=controller,opt={signal:session.signal};
 let loading=false,loaded=false;
 async function refresh(){
   if(loading||session.signal.aborted)return;
   loading=true;el('lm-refresh').disabled=true;el('lm-message').textContent=loaded?'Refreshing saved links…':'Loading saved video links…';
   try{
     const rows=await loadRows();
     if(session.signal.aborted)return;
     records=rows.map(recordFor);loaded=true;render();
     el('lm-message').textContent=records.length+' database records · Last synced '+time(Date.now());
   }catch{
     if(!session.signal.aborted)el('lm-message').textContent=loaded?'Refresh failed. Showing last successful results.':'Could not load saved video links. Use Refresh to retry.';
   }finally{loading=false;if(!session.signal.aborted)el('lm-refresh').disabled=false;}
 }
 el('lm-refresh').addEventListener('click',refresh,opt);el('lm-search').addEventListener('input',render,opt);
 window.addEventListener('focus',refresh,opt);
 render();refresh();timer=setInterval(render,1000);refreshTimer=setInterval(refresh,30000);
}
export function unmountLinkManager(){
 if(timer!==null)clearInterval(timer);if(refreshTimer!==null)clearInterval(refreshTimer);timer=null;refreshTimer=null;
 controller?.abort();controller=null;records=[];
 if(el('lm-list')){el('lm-search').value='';el('lm-message').textContent='';el('lm-refresh').disabled=false;el('lm-list').replaceChildren();delete el('lm-list').dataset.ids;el('lm-stats').replaceChildren();}
}
