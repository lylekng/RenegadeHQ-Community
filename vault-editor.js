(()=>{
const el=id=>document.getElementById(id),api=window.privateCode,editor=el('code'),main=document.querySelector('main');
let docs,index=0,dirty=false,timer,idle,busy=false,existing;
const status=text=>el('status').textContent=text;
async function init(){
 existing=await api('exists');
 el('heading').textContent=existing?'Unlock your scripts':'Create your vault';
 el('enter').textContent=existing?'Unlock':'Create vault';
 el('repeat').hidden=el('restore').hidden=existing;
 el('pass').focus();
}
el('restore').onclick=async()=>{
 try{if(await api('restore')){existing=true;el('repeat').hidden=true;el('heading').textContent='Unlock backup';el('enter').textContent='Restore';el('pass').focus()}}catch{el('error').textContent='Could not restore the selected file.'}
};
el('gate').onsubmit=async e=>{
 e.preventDefault();
 if(busy)return;
 if(!existing && el('pass').value!==el('repeat').value){el('error').textContent='Passphrases differ.';return}
 busy=true;el('enter').disabled=true;el('enter').textContent='Opening…';
 try{
  docs=JSON.parse(await api('unlock',el('pass').value));
  el('gate').hidden=true;main.hidden=false;
  show(0);activity();status('Encrypted locally · locks after 10 idle minutes');
 }catch{el('error').textContent='Check your passphrase, browser storage and backup file.'}
 finally{busy=false;el('enter').disabled=false;el('enter').textContent=existing?'Unlock':'Create vault';el('pass').value=el('repeat').value=''}
};
function position(){
 const lines=editor.value.slice(0,editor.selectionStart).split('\n');
 el('position').textContent='Ln '+lines.length+'   Col '+(lines.at(-1).length+1);
}
function show(i){
 index=i;
 el('files').replaceChildren(...docs.map((d,j)=>new Option(d.name||'Untitled',j)));
 el('files').value=i;
 el('name').value=docs[i].name;editor.value=docs[i].text;editor.focus();position();
}
let version=0;
async function save(){
 clearTimeout(timer);
 const current=version;
 try{await api('save',JSON.stringify(docs));if(version===current){dirty=false;status('Saved · encrypted in this browser');return true}}
 catch{status('Save failed. Export changes before closing. Check storage, other tabs and the 16 MB limit.')}
 return false;
}
function changed(){
 docs[index]={name:el('name').value,text:editor.value};
 el('files').options[index].text=docs[index].name||'Untitled';
 version++;dirty=true;status('Saving…');clearTimeout(timer);timer=setTimeout(save,320);position();
}
async function lock(){
 if(!docs||busy)return;
 busy=true;main.inert=true;
 if(dirty && !await save()){main.inert=false;busy=false;return}
 await api('lock');docs=null;location.reload();
}
function activity(){clearTimeout(idle);if(docs)idle=setTimeout(lock,600000)}
for(const event of ['keydown','pointerdown','input','wheel'])window.addEventListener(event,activity);
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=false;save()}});
el('files').onchange=e=>show(+e.target.value);
editor.oninput=el('name').oninput=changed;
editor.onkeyup=editor.onclick=position;
el('save').onclick=save;el('lock').onclick=lock;
el('new').onclick=()=>{docs.push({name:'Script'+(docs.length+1)+'.c',text:''});show(docs.length-1);changed();el('name').select()};
for(const op of ['backup','export','import'])el(op).onclick=async()=>{
 if(op==='export'&&!confirm('This creates an unencrypted copy. Anyone with access to that file can read it. Continue?'))return;
 if(op==='backup'&&!await save())return;
 try{
  const result=await api(op,op==='export'?editor.value:undefined);
  if(!result||!docs)return;
  if(op==='import'){docs.push(result);show(docs.length-1);changed()}
  else status(op==='backup'?'Encrypted backup download requested':'Plain text download requested');
 }catch{status('File operation failed. Import limit is 2 MB.')}
};
el('search').onkeydown=e=>{
 if(e.key!=='Enter'||!e.target.value)return;
 const q=e.target.value;let i=editor.value.indexOf(q,editor.selectionEnd);
 if(i<0)i=editor.value.indexOf(q);
 if(i<0)return status('No matches');
 editor.focus();editor.setSelectionRange(i,i+q.length);position();
};
document.onkeydown=e=>{
 if(!docs)return;
 if(e.ctrlKey && ['s','f','l'].includes(e.key)){
  e.preventDefault();if(e.key==='s')save();else if(e.key==='l')lock();else el('search').select();
 }
 if(e.target===editor && (e.key==='Tab'||e.key==='Enter')){
  e.preventDefault();
  const line=editor.value.slice(0,editor.selectionStart).split('\n').at(-1);
  document.execCommand('insertText',false,e.key==='Tab'?'    ':'\n'+line.match(/^\s*/)[0]+(line.trimEnd().endsWith('{')?'    ':''));
 }
};
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
init().catch(()=>{el('error').textContent='Browser storage unavailable. Allow site data to open Private Code.';el('enter').disabled=true});
})();