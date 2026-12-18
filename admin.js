'use strict';
let prizes=[],records=[],currentSession={},stockControls=new Map(),busy=false,historyReady=false;
let selectedIds=new Set(),visibleRecords=[];
const formatCount=n=>Number(n).toLocaleString('zh-TW');
const validQty=s=>/^\d+$/.test(s)&&Number(s)<=100000;
function dirty(){return [...stockControls.values()].some(({p,qty,low})=>qty.value!==String(p.stock)||low.value!==String(p.threshold))}
function setBusy(flag){busy=flag;for(const id of ['refresh','openSession','closeSession','saveStock','discardStock','importCSV','logout'])$(id).disabled=flag;syncHistoryControls();}
function renderSession(s){
  currentSession=s||{};const open=Boolean(s?.is_open&&s.ticket&&Date.parse(s.expires_at)>Date.now());
  $('sessionStatus').textContent=open?'開放中':'已關閉';$('sessionStatus').className='tag '+(open?'':'empty');
  $('sessionTools').hidden=!open;
  if(open){const l=new URL('draw.html',location.href);l.hash='ticket='+encodeURIComponent(s.ticket);$('sessionLink').textContent=l.href;$('launchDraw').href=l.href;$('sessionExpiry').textContent='有效至 '+formatTime(s.expires_at);}
}
function metrics(data){$('totalStock').textContent=formatCount(prizes.filter(p=>!p.is_empty).reduce((s,p)=>s+p.stock,0));$('lowCount').textContent=prizes.filter(p=>!p.is_empty&&p.stock<=p.threshold).length;$('emptyCount').textContent=prizes.filter(p=>!p.is_empty&&p.stock===0).length;$('drawCount').textContent=formatCount(data.draw_count);}
function renderStock(){
  stockControls=new Map();$('stockRows').replaceChildren();
  for(const p of prizes){
    const tr=node('tr');const add=(v,cls)=>{const td=node('td',String(v),cls);tr.append(td);return td};
    add(p.name);add((Number(p.prob)*100).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:2})+'%','num');
    if(p.is_empty){tr.className='empty-prize';add('不限');add('—');add('不扣庫存');}
    else {
      const qty=node('input');qty.type='number';qty.min=0;qty.max=100000;qty.step=1;qty.value=p.stock;qty.setAttribute('aria-label',p.name+'目前剩餘量');
      const low=node('input');low.type='number';low.min=0;low.max=100000;low.step=1;low.value=p.threshold;low.setAttribute('aria-label',p.name+'低庫存警戒');
      add('').append(qty);add('').append(low);
      const tag=node('span','','tag');add('').append(tag);
      stockControls.set(p.id,{p,qty,low,tag,tr});
      qty.oninput=low.oninput=updateStockStatus;
    }$('stockRows').append(tr);
  }updateStockStatus();
}
function updateStockStatus(){
  const restock=[];
  for(const {p,qty,low,tag,tr} of stockControls.values()){
    const valid=validQty(qty.value)&&validQty(low.value),q=Number(qty.value),t=Number(low.value);
    tag.textContent=!valid?'請輸入整數':q===0?'缺貨':q<=t?'待補貨':'充足';
    tag.className='tag '+(!valid||q===0?'empty':q<=t?'low':'');
    if(valid&&q<=t)restock.push(p.name+'（剩 '+q+'）');
    tr.hidden=$('onlyLow').checked&&valid&&q>t;
  }
  document.querySelectorAll('.empty-prize').forEach(r=>r.hidden=$('onlyLow').checked);
  $('restockSummary').textContent=restock.length?'待補貨：'+restock.join('、'):'所有實體獎項皆高於警戒量';
  $('stockStatus').textContent=dirty()?'有尚未儲存的修改':'庫存已同步';
}
$('onlyLow').onchange=updateStockStatus;
async function loadState(){
  const d=await rpc('lottery_admin_state',{},true);prizes=d.prizes||[];renderStock();metrics(d);renderSession(d.session);$('syncTime').textContent='上次同步：'+new Date().toLocaleString('zh-TW',{hour12:false});
}
async function loadHistory(){
  historyReady=false;selectedIds.clear();visibleRecords=[];syncHistoryControls();$('historyCount').textContent='讀取全部紀錄中…';const all=[];
  try{for(let offset=0;;offset+=500){const rows=await rpc('lottery_records',{p_offset:offset,p_limit:500},true);if(!Array.isArray(rows))throw new Error('紀錄格式不正確');all.push(...rows);if(rows.length<500)break;}if(all.some(r=>typeof r.claimed!=='boolean'||typeof r.needs_claim!=='boolean'))throw new Error('請先至 Supabase 執行 V2.3 的 upgrade.sql，才能使用領獎功能');records=all;historyReady=true;renderHistory();}catch(e){$('historyCount').textContent='讀取紀錄失敗：'+e.message;throw e;}
}
function claimLabel(r){return !r.needs_claim?'不需領獎':r.claimed?'已領獎':'尚未領獎'}
function syncHistoryControls(){
  const eligible=visibleRecords.filter(r=>r.source==='digital');
  const count=eligible.filter(r=>selectedIds.has(r.id)).length;
  $('selectedCount').textContent='已勾選 '+count+' 筆';
  $('selectVisible').checked=eligible.length>0&&count===eligible.length;
  $('selectVisible').indeterminate=count>0&&count<eligible.length;
  $('selectVisible').disabled=busy||!historyReady||eligible.length===0||eligible.length>500;
  $('deleteTests').disabled=busy||!historyReady||count===0||count>500;
  $('restoreStock').disabled=busy;
  for(const control of $('historyRows').querySelectorAll('button,input[type=checkbox]'))control.disabled=busy;
}
function renderHistory(){
  $('historyRows').replaceChildren();visibleRecords=[];selectedIds.clear();
  if(!historyReady){syncHistoryControls();return;}
  const c=$('searchClass').value.trim(),s=$('searchSeat').value.trim(),f=$('claimFilter').value;
  if((c&&!/^\d{3}$/.test(c))||(s&&!validSeat(s))){$('historyCount').textContent='請輸入三位數班級或有效座號';syncHistoryControls();return;}
  const found=records.filter(x=>(!c||x.class_name===c)&&(!s||x.seat===normalizeSeat(s))&&(f==='all'||(f==='none'&&!x.needs_claim)||(f==='claimed'&&x.needs_claim&&x.claimed)||(f==='pending'&&x.needs_claim&&!x.claimed)));
  visibleRecords=found;
  $('historyCount').textContent=(c||s||f!=='all'?'搜尋結果：':'全部紀錄：')+found.length+' 筆；尚未領獎 '+found.filter(r=>r.needs_claim&&!r.claimed).length+' 筆';
  const frag=document.createDocumentFragment();
  for(const r of found){
    const tr=node('tr'),selectCell=node('td');
    if(r.source==='digital'){
      const ch=node('input');ch.type='checkbox';ch.style.width='auto';ch.setAttribute('aria-label','選取 '+r.class_name+'班 '+r.seat+'號 '+r.prize_name+' '+(r.time||''));
      ch.onchange=()=>{
        if(busy){ch.checked=selectedIds.has(r.id);return;}
        if(ch.checked&&selectedIds.size>=500){ch.checked=false;status($('historyStatus'),'每次最多勾選 500 筆','error');return;}
        if(ch.checked)selectedIds.add(r.id);else selectedIds.delete(r.id);
        syncHistoryControls();
      };ch.dataset.recordId=r.id;selectCell.append(ch);
    }else{selectCell.textContent='舊紀錄';}
    tr.append(selectCell,node('td',r.time||'未記錄'),node('td',r.class_name));
    const td=node('td'),b=node('button',r.seat,'link');b.type='button';b.title='查看 '+r.class_name+' 班 '+r.seat+' 號';b.onclick=()=>{if(busy)return;$('searchClass').value=r.class_name;$('searchSeat').value=r.seat;$('claimFilter').value='all';renderHistory()};td.append(b);
    const claimCell=node('td'),tag=node('span',claimLabel(r),'tag '+(!r.needs_claim?'':r.claimed?'good':'low'));
    if(r.claimed_time)tag.title='領獎時間：'+r.claimed_time;
    claimCell.append(tag);
    const action=node('td');
    if(r.needs_claim){
      const mark=node('button',r.claimed?'改為尚未領獎':'標記已領獎',r.claimed?'outline':'primary');mark.type='button';
      mark.onclick=()=>task(async()=>{
        if(r.claimed&&!confirm('將這筆紀錄改為尚未領獎？庫存不會變動。'))return;
        try{
          await rpc('lottery_set_claim',{p_id:r.id,p_claimed:!r.claimed,p_expected:r.claimed},true);
          status($('historyStatus'),r.claimed?'已改為尚未領獎':'已標記領獎','good');
          await loadHistory();
        }catch(e){status($('historyStatus'),e.message,'error');}
      });
      action.append(mark);
    }else{action.textContent='—';}
    tr.append(td,node('td',r.prize_name),claimCell,action);frag.append(tr);
  }
  $('historyRows').append(frag);syncHistoryControls();
}
$('searchForm').onsubmit=e=>{e.preventDefault();if(!busy)renderHistory()};
$('claimFilter').onchange=()=>{if(!busy)renderHistory()};
$('showAll').onclick=()=>{if(busy)return;$('searchClass').value=$('searchSeat').value='';$('claimFilter').value='all';renderHistory()};
$('selectVisible').onchange=()=>{
  if(busy)return;
  const eligible=visibleRecords.filter(r=>r.source==='digital');
  if(eligible.length>500)return;
  selectedIds=new Set($('selectVisible').checked?eligible.map(r=>r.id):[]);
  $('historyRows').querySelectorAll('input[type=checkbox]').forEach(ch=>ch.checked=selectedIds.has(ch.dataset.recordId));
  syncHistoryControls();
};
$('deleteTests').onclick=()=>{
  if(busy||!historyReady)return;
  if(dirty()){status($('historyStatus'),'請先儲存或取消尚未儲存的庫存修改，再刪除測試紀錄。','error');return;}
  if(currentSession.is_open&&Date.parse(currentSession.expires_at)>Date.now()){status($('historyStatus'),'請先在上方停止抽獎，再刪除測試紀錄。','error');return;}
  const targets=visibleRecords.filter(r=>r.source==='digital'&&selectedIds.has(r.id));
  if(targets.length===0||targets.length>500)return;
  const restore=$('restoreStock').checked;
  const claimed=targets.filter(r=>r.claimed).length;
  const msg='確定作廢 '+targets.length+' 筆勾選紀錄？請確認這些全都是測試紀錄。\n'+(restore?'實體獎品庫存將返還；請確認未曾手動補回。':'庫存不會變動。')+(claimed?'\n其中 '+claimed+' 筆標為已領獎，請特別確認實物是否已歸還。':'')+'\n作廢後將從正常抽獎歷史移除。';
  if(!confirm(msg))return;
  task(async()=>{
    try{
      const result=await rpc('lottery_delete_tests',{p_ids:targets.map(r=>r.id),p_restore:restore},true);
      selectedIds.clear();syncHistoryControls();
      const done='已刪除 '+result.deleted+' 筆測試紀錄，返還 '+result.restored+' 件實體獎品';
      status($('historyStatus'),done,'good');
      try{await loadState();await loadHistory();}catch(e){status($('historyStatus'),done+'；重新整理未完成，請按上方重新整理：'+e.message,'error');}
    }catch(e){status($('historyStatus'),e.message,'error');}
  });
};
async function task(fn){if(busy)return;setBusy(true);try{await fn()}catch(e){status($('mainStatus'),e.message,'error')}finally{setBusy(false);}}
async function enterDashboard(){
  if(await rpc('lottery_is_admin',{},true)!==true)throw new Error('此帳號未取得管理權限');
  $('login').hidden=true;$('dashboard').hidden=false;$('logout').hidden=false;await task(async()=>{await loadState();await loadHistory();status($('mainStatus'),'已連線雲端資料庫','good')});
}
$('loginForm').onsubmit=async e=>{e.preventDefault();$('loginBtn').disabled=true;status($('loginStatus'),'登入中…');try{await signin($('email').value.trim(),$('password').value);$('password').value='';await enterDashboard();}catch(err){status($('loginStatus'),err.message,'error')}finally{$('loginBtn').disabled=false;}};
$('logout').onclick=async()=>{if(dirty()&&!confirm('尚有未儲存庫存，確定登出？'))return;await signout();location.reload()};
$('refresh').onclick=()=>{if(dirty()&&!confirm('尚有未儲存的修改，重新整理會放棄修改。確定？'))return;task(async()=>{await loadState();await loadHistory();status($('mainStatus'),'已更新雲端資料','good')})};
$('saveStock').onclick=()=>task(async()=>{
  const items=[];for(const {p,qty,low} of stockControls.values()){
    if(!validQty(qty.value)||!validQty(low.value))throw new Error('請確認 '+p.name+' 的庫存與警戒量為 0–100000 整數。');
    const stock=Number(qty.value),threshold=Number(low.value);
    if(stock!==p.stock||threshold!==p.threshold)items.push({id:p.id,stock,threshold,expected:p.stock,expected_threshold:p.threshold});
  }
  if(!items.length){status($('mainStatus'),'沒有需要儲存的修改');return;}
  try{await rpc('lottery_save_stock',{p_items:items},true);await loadState();status($('mainStatus'),'已儲存 '+items.length+' 項庫存設定','good');$('stockStatus').textContent='已儲存 '+items.length+' 項庫存設定';}catch(e){$('stockStatus').textContent='儲存／同步失敗：'+e.message;throw e;}
});
$('discardStock').onclick=()=>{if(!dirty()||confirm('放棄未儲存的庫存修改？'))renderStock()};
$('openSession').onclick=()=>{if(currentSession.is_open&&!confirm('重新開放會使舊抽獎連結失效，確定？'))return;task(async()=>{renderSession(await rpc('lottery_set_session',{p_open:true},true));status($('mainStatus'),'已開放抽獎','good')})};
$('closeSession').onclick=()=>task(async()=>{renderSession(await rpc('lottery_set_session',{p_open:false},true));status($('mainStatus'),'已停止抽獎','good')});
$('copyLink').onclick=async()=>{try{await copyText($('sessionLink').textContent);status($('mainStatus'),'已複製學生抽獎連結','good')}catch{status($('mainStatus'),'請選取並手動複製抽獎連結','error')}};
window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue=''}});
function csvCell(v){let s=String(v??'');if(/^[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
$('exportCSV').onclick=()=>{if(!historyReady){status($('mainStatus'),'請先成功讀取全部紀錄','error');return;}const data=[['時間','班級','座號','獎品','領獎狀態','領獎時間'],...records.map(r=>[r.time||'',r.class_name,r.seat,r.prize_name,claimLabel(r),r.claimed_time||''])].map(row=>row.map(csvCell).join(',')).join('\r\n');const link=node('a');link.href=URL.createObjectURL(new Blob(['\ufeff',data],{type:'text/csv;charset=utf-8'}));link.download='抽獎紀錄.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)};
function parseCSV(text){
  const rows=[];let row=[],v='',quoted=false;
  text=text.replace(/^\ufeff/,'');
  for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){v+='"';i++}else if(c==='"')quoted=false;else v+=c;}else if(c==='"'&&v==='')quoted=true;else if(c===','){row.push(v);v=''}else if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(v);if(row.some(x=>x.trim()))rows.push(row);row=[];v=''}else v+=c;}
  if(quoted)throw new Error('CSV 引號未關閉');row.push(v);if(row.some(x=>x.trim()))rows.push(row);return rows;
}
async function importId(digest,i){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(digest+':'+i));const h=Array.from(new Uint8Array(b).slice(0,16),x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20)}
$('importCSV').onclick=()=>task(async()=>{
  const file=$('legacyFile').files[0];if(!file)throw new Error('請先選擇 CSV 檔案');
  if(file.size>10*1024*1024)throw new Error('CSV 超過 10 MB，請切分後匯入');
  const data=await file.text(),rows=parseCSV(data);if(rows.length<2)throw new Error('CSV 無可匯入的資料');
  const headers=rows[0].map(s=>s.trim());const first=(names)=>headers.findIndex(h=>names.includes(h));
  const ti=first(['時間','時間戳記','Timestamp','抽獎時間']),ci=first(['班級','班級名稱','class']),si=first(['座號','seat']),pi=first(['獎品','獎項','抽中獎品','抽獎結果','prize']);
  if([ci,si,pi].some(x=>x<0))throw new Error('找不到班級、座號或獎品欄位，請檢查 CSV 標題');
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))),x=>x.toString(16).padStart(2,'0')).join('');
  const items=[];for(let i=1;i<rows.length;i++){const r=rows[i],c=(r[ci]||'').trim(),s=(r[si]||'').trim(),p=(r[pi]||'').trim();if(!/^\d{3}$/.test(c)||!validSeat(s)||!p||p.length>200)throw new Error('CSV 第 '+(i+1)+' 列的班級、座號或獎品不正確');items.push({id:await importId(digest,i),class_name:c,seat:normalizeSeat(s),prize_name:p,time:ti<0?'':r[ti]||''});}
  if(!confirm('匯入 '+items.length+' 筆舊紀錄，不扣庫存，確定？'))return;
  let count=0;try{for(let i=0;i<items.length;i+=500){count+=await rpc('lottery_import',{p_rows:items.slice(i,i+500)},true);status($('importStatus'),'已新增 '+count+' 筆…');}}catch(e){status($('importStatus'),'已新增 '+count+' 筆，後續失敗，可直接重試同一份 CSV。'+e.message,'error');throw e;}
  status($('importStatus'),'新匯入 '+count+' 筆（同檔案已匯入的紀錄略過）','good');await loadHistory();
});
if(session())enterDashboard().catch(async e=>{await signout();status($('loginStatus'),e.message,'error')});
