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
let records=[],key=null,filter='All',timer=null,controller=null;
function time(t){return t===null?'Unknown':fmt.format(new Date(t))+' IST';}
function duration(ms){const s=Math.max(0,Math.floor(ms/1000));return [Math.floor(s/86400)+'d',Math.floor(s/3600)%24+'h',Math.floor(s/60)%60+'m',s%60+'s'].join(' ');}
function details(x,now){return 'Signed: '+time(x.start)+'\nExpires: '+time(x.end)+(x.end===null?'':'\nValidity: '+duration(x.end-x.start)+'\n'+(now>=x.end?'Expired '+duration(now-x.end)+' ago':duration(x.end-now)+' remaining'));}
export function describeExpiry(input){
 if(!input.trim())return 'Paste a link to calculate its expiry.';
 try{const x=parseExpiry(input);return status(x)+'\n'+details(x,Date.now());}catch(e){return e.message;}
}
function preview(){el('lm-preview').textContent=describeExpiry(el('lm-url').value);}
const storageKey=uid=>'veera.expiry.metadata.v1:'+uid;
function readEntries(uid){
 if(!uid)return [];
 const saved=JSON.parse(localStorage.getItem(storageKey(uid))||'[]');
 return Array.isArray(saved)?saved.filter(r=>r&&typeof r.id==='string'&&typeof r.name==='string'&&typeof r.host==='string'&&((r.start===null&&r.end===null)||(Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>r.start))):[];
}
export function isTrackedAsset(uid,id){try{return readEntries(uid).some(r=>r.id==='title:'+id);}catch{return false;}}
export function rememberAsset(uid,id,name,url,enabled){
 if(!uid||id==null)return;
 const rid='title:'+id, existing=readEntries(uid);
 if(!enabled&&!existing.some(r=>r.id===rid))return;
 const next=existing.filter(r=>r.id!==rid);
 if(enabled&&url.trim()){
   const meta=parseExpiry(url);
   next.push({id:rid,name:String(name),...meta});
 }
 localStorage.setItem(storageKey(uid),JSON.stringify(next));
}
function save(next){try{localStorage.setItem(key,JSON.stringify(next));records=next;return true;}catch{el('lm-message').textContent='Browser storage is unavailable. Changes were not saved.';return false;}}
function node(tag,text,cls){const e=document.createElement(tag);if(text!==null)e.textContent=text;if(cls)e.className=cls;return e;}
function render(){
 const now=Date.now(),groups=['All','Active','Expiring soon','Expired','Not yet valid','Unknown'];
 const stats=el('lm-stats'),list=el('lm-list'),q=el('lm-search').value.trim().toLowerCase();
 const counts=groups.map(g=>g==='All'?records.length:records.filter(r=>status(r,now)===g).length);
 if(!stats.children.length){groups.forEach(g=>{const b=node('button',null,'lm-stat');b.type='button';b.append(node('span',g),node('strong','0'));b.addEventListener('click',()=>{filter=g;render();});stats.append(b);});}
 groups.forEach((g,i)=>{const b=stats.children[i];b.setAttribute('aria-pressed',String(filter===g));b.lastChild.textContent=String(counts[i]);});
 const shown=records.filter(r=>(filter==='All'||status(r,now)===filter)&&r.name.toLowerCase().includes(q)).sort((a,b)=>(a.end??Infinity)-(b.end??Infinity));
 const ids=JSON.stringify(shown.map(r=>[r.id,r.name,r.host,r.start,r.end]));
 if(list.dataset.ids!==ids||(!shown.length&&!list.children.length)){
  list.dataset.ids=ids;list.replaceChildren();
  if(!shown.length)list.append(node('p','No matching saved links.','hint'));
  for(const r of shown){const row=node('article',null,'lm-row'),body=node('div',null),title=node('strong',r.name),meta=node('p',r.host),state=node('p','','lm-status'),d=node('p',''),remove=node('button','Remove','btn btn-ghost');state.dataset.part='status';d.dataset.part='details';remove.type='button';remove.addEventListener('click',()=>{if(window.confirm('Remove this saved expiry record?')&&save(records.filter(x=>x.id!==r.id)))render();});body.append(title,meta,state,d);row.append(body,remove);list.append(row);}
 }
 shown.forEach((r,i)=>{const row=list.children[i];row.dataset.status=status(r,now);row.querySelector('[data-part="status"]').textContent=status(r,now);row.querySelector('[data-part="details"]').textContent=details(r,now);});
 preview();
}
export function mountLinkManager(uid){
 unmountLinkManager();key='veera.expiry.metadata.v1:'+uid;filter='All';controller=new AbortController();const opt={signal:controller.signal};
 try{records=readEntries(uid);}catch{records=[];el('lm-message').textContent='Could not read saved metadata.';}
 el('lm-url').addEventListener('input',preview,opt);el('lm-search').addEventListener('input',render,opt);
 el('lm-form').addEventListener('submit',event=>{event.preventDefault();try{const name=el('lm-name').value.trim();if(!name)throw Error('Enter an asset name.');const x=parseExpiry(el('lm-url').value);const entry={id:crypto.randomUUID(),name,...x};if(!save([...records,entry]))return;el('lm-form').reset();filter='All';el('lm-search').value='';el('lm-message').textContent='Expiry metadata saved.';render();}catch(e){el('lm-message').textContent=e.message;}},opt);
 render();timer=setInterval(render,1000);
}
export function unmountLinkManager(){
 if(timer!==null)clearInterval(timer);timer=null;controller?.abort();controller=null;records=[];key=null;
 if(el('lm-form')){el('lm-form').reset();el('lm-search').value='';el('lm-message').textContent='';el('lm-list').replaceChildren();delete el('lm-list').dataset.ids;el('lm-stats').replaceChildren();el('lm-preview').textContent='Paste a link to calculate its expiry.';}
}
