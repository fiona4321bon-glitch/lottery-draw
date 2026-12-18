'use strict';
const $=id=>document.getElementById(id);
const conf=window.LOTTERY_CONFIG||{};
const url=(conf.supabaseUrl||'').replace(/\/+$/,'');
const key=conf.publishableKey||'';
function publicKey(k){if(k.startsWith('sb_publishable_'))return true;if(!k.startsWith('eyJ'))return false;try{const b=k.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(b)).role==='anon'}catch{return false}}
const configured=Boolean(/^https:\/\/[a-z0-9.-]+$/i.test(url) && publicKey(key));
const signKey='lottery.admin.v2:'+url;
function readStorage(storage,k){try{return JSON.parse(storage.getItem(k)||'null')}catch{return null}}
function storeStorage(storage,k,v){try{if(v===null)storage.removeItem(k);else storage.setItem(k,JSON.stringify(v));return true}catch{return false}}
function status(el,msg,kind=''){el.textContent=msg;el.className='status '+kind}
function node(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el}
function uuid(){return crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(+c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>+c/4).toString(16))}
function validUuid(v){return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v||'')}
function validSeat(v){return /^\d{1,2}$/.test(v) && Number(v)>=1 && Number(v)<=99}
function normalizeSeat(v){return String(Number(v)).padStart(2,'0')}
function picture(box,src,name){
  box.replaceChildren();
  const img=node('img');img.alt=name;img.loading='eager';
  img.addEventListener('error',()=>{if(img.parentNode===box){box.replaceChildren(node('span','🎁'));}},{once:true});
  if(!src){box.append(node('span','🎁'));return;}
  // 僅載入本專案的相對圖片路徑。
  if(!/^images\/[a-z0-9_.-]+$/i.test(src)){box.append(node('span','🎁'));return;}
  box.append(img);img.src=src;
}
function formatTime(v){if(!v)return '未記錄';const d=new Date(v);return Number.isNaN(+d)?String(v):d.toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false});}
function ensureConfig(){if(!configured)throw new Error('尚未設定 Supabase：請先完成安裝說明與 config.js。')}
async function request(path,options={},token){
  ensureConfig();
  const headers={apikey:key,'Content-Type':'application/json',...(options.headers||{})};
  if(token)headers.Authorization='Bearer '+token;
  else if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
  try{
    const res=await fetch(url+path,{...options,headers,signal:controller.signal,cache:'no-store'});
    const raw=await res.text();let data;try{data=JSON.parse(raw)}catch{data=raw}
    if(!res.ok){const err=new Error(data?.message||data?.msg||data?.error_description||data?.error||'服務回應錯誤 ('+res.status+')');err.http=res.status;throw err}
    return data;
  }catch(e){if(e.name==='AbortError')throw new Error('連線逾時，請確認網路後再試。');if(e instanceof TypeError)throw new Error('無法連到雲端資料庫，請確認網路與設定。');throw e}
  finally{clearTimeout(timer)}
}
let refreshPromise=null;
function session(){return readStorage(sessionStorage,signKey)}
function saveSession(data){if(!data?.access_token||!data?.refresh_token)throw new Error('無法建立登入工作階段');if(!storeStorage(sessionStorage,signKey,{access_token:data.access_token,refresh_token:data.refresh_token,expires_at:data.expires_at||Math.floor(Date.now()/1000)+(data.expires_in||3600)}))throw new Error('瀏覽器不允許保存登入工作階段');return data.access_token}
async function token(){
  const s=session();if(!s)throw new Error('請先登入');
  if(s.expires_at>Date.now()/1000+60)return s.access_token;
  if(!refreshPromise)refreshPromise=request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:JSON.stringify({refresh_token:s.refresh_token})}).then(saveSession).catch(e=>{storeStorage(sessionStorage,signKey,null);throw e}).finally(()=>refreshPromise=null);
  return refreshPromise;
}
async function rpc(name,args={},admin=false){return request('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(args)},admin?await token():null)}
async function signin(email,password){const d=await request('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password})});saveSession(d);try{if(await rpc('lottery_is_admin',{},true)!==true)throw new Error('此帳號未取得本抽獎系統管理權限');}catch(e){await signout();throw e}}
async function signout(){const s=session();storeStorage(sessionStorage,signKey,null);if(s)try{await request('/auth/v1/logout',{method:'POST'},s.access_token)}catch{}}
function copyText(t){return navigator.clipboard.writeText(t)}
