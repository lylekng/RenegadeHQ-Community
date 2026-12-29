// Browser adapter for the Windows .rhq format. Only the encrypted packet is stored.
(()=>{
'use strict';
// Yield between KDF batches without the browser's nested timer delay.
const turns=[],port=new MessageChannel();
port.port1.onmessage=()=>turns.shift()?.();
window.setImmediate=fn=>{turns.push(fn);port.port2.postMessage(0)};
const utf8=new TextEncoder(), text=new TextDecoder();
const random=n=>crypto.getRandomValues(new Uint8Array(n));
function b64(a){
 let s='';for(let i=0;i<a.length;i+=16384)s+=String.fromCharCode(...a.subarray(i,i+16384));
 return btoa(s);
}
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const db=new Promise((ok,fail)=>{
 const req=indexedDB.open('RenegadeHQ.private-code',1);
 req.onupgradeneeded=()=>req.result.createObjectStore('encrypted');
 req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);
});
let key,salt,restore,rev=0,queue=Promise.resolve();
async function read(){
 const d=await db;
 return new Promise((ok,fail)=>{
  const r=d.transaction('encrypted').objectStore('encrypted').get('scripts');
  r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);
 });
}
async function write(packet){
 const d=await db;
 return new Promise((ok,fail)=>{
  const tx=d.transaction('encrypted','readwrite'),store=tx.objectStore('encrypted'),r=store.get('scripts');
  r.onsuccess=()=>{
   if((r.result?.rev||0)!==rev){tx.abort();return}
   store.put({rev:rev+1,packet},'scripts');
  };
  tx.oncomplete=()=>{rev++;ok()};tx.onabort=()=>fail(Error('Save conflict'));
 });
}
async function save(value){
 const clear=utf8.encode(value);
 if(!key||clear.length>16000000)throw Error('Invalid size');
 const iv=random(12);
 const data=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,clear));
 await write({version:1,salt:b64(salt),iv:b64(iv),tag:b64(data.subarray(-16)),body:b64(data.subarray(0,-16))});
}
function pick(accept){
 return new Promise(resolve=>{
  const input=document.createElement('input');input.type='file';input.accept=accept;
  input.onchange=()=>resolve(input.files[0]);input.oncancel=()=>resolve(null);input.click();
 });
}
function download(value,name){
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([value],{type:'application/octet-stream'}));
 a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
window.privateCode=async(op,value)=>{
 if(op==='exists')return Boolean(await read());
 if(op==='restore' && !key){
  const f=await pick('.rhq');if(!f)return false;
  if(f.size>24000000||await read())throw Error('Cannot restore');
  const p=JSON.parse(await f.text());
  if(p.version!==1||!p.salt||!p.iv||!p.tag||!p.body)throw Error('Unknown format');
  restore=p;return true;
 }
 if(op==='unlock'){
  if(typeof value!=='string'||value.length<12)throw Error('Passphrase required');
  const stored=await read(),p=stored?.packet||restore;
  rev=stored?.rev||0;
  salt=p?bytes(p.salt):random(16);
  if(salt.length!==16)throw Error('Bad salt');
  const raw=await scrypt.scrypt(utf8.encode(value),salt,131072,8,1,32);
  const candidate=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);raw.fill(0);
  let clear=JSON.stringify([{name:'Main.c',text:''}]);
  if(p){
   const body=bytes(p.body),tag=bytes(p.tag),iv=bytes(p.iv);
   if(tag.length!==16||iv.length!==12)throw Error('Bad packet');
   const data=new Uint8Array(body.length+16);data.set(body);data.set(tag,body.length);
   clear=text.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},candidate,data));
   const docs=JSON.parse(clear);
   if(!Array.isArray(docs)||!docs.length||docs.some(d=>typeof d?.name!=='string'||typeof d.text!=='string'))throw Error('Bad scripts');
  }
  key=candidate;
  try{if(!stored)await save(clear)}catch(e){key=null;throw e}
  restore=null;return clear;
 }
 if(!key)throw Error('Locked');
 if(op==='save'){queue=queue.catch(()=>{}).then(()=>save(value));return queue}
 if(op==='lock'){key=null;return}
 if(op==='import'){
  const f=await pick('.c,.conf,.json,.txt,.js,.md,.cpp,.h,.cs,.py,.xml,.html,.css,.ts');
  if(!f)return null;if(f.size>2000000)throw Error('Too large');
  return {name:f.name,text:await f.text()};
 }
 if(op==='backup'){const saved=await read();if(saved.rev!==rev)throw Error('Changed');download(JSON.stringify(saved.packet),'Private-Code.rhq');return true}
 if(op==='export'){download(value,'Script.txt');return true}
 throw Error('Unknown action');
};
})();