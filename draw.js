'use strict';
const pendingKey='lottery.pending.v2:'+url;
const ticketKey='lottery.ticket.v2:'+url;
const frag=new URLSearchParams(location.hash.slice(1)).get('ticket');
if(validUuid(frag)){storeStorage(sessionStorage,ticketKey,frag);history.replaceState(null,'',location.pathname+location.search)}
const cached=readStorage(sessionStorage,ticketKey);const ticket=$('ticketInput');
if(validUuid(cached)){ticket.value=cached;$('ticketField').hidden=true;$('ticketNote').hidden=false}
let pending=readStorage(sessionStorage,pendingKey);let running=false;
if(pending){$('classInput').value=pending.class_name;$('seatInput').value=pending.seat;ticket.value=pending.ticket;$('ticketField').hidden=false;$('ticketNote').hidden=true;$('retry').hidden=false;status($('drawStatus'),'有一筆尚未確認的抽獎，請先查回結果。');lock(true)}
function lock(b){$('start').disabled=b;$('classInput').disabled=b;$('seatInput').disabled=b;ticket.disabled=b}
function play(){const s=$('spinSound');try{s.currentTime=0;const p=s.play();if(p)p.catch(()=>{});}catch{}}
function stop(){try{$('spinSound').pause();$('spinSound').currentTime=0}catch{}}
function reveal(r,record){$('studentLabel').textContent=record.class_name+' 班 '+record.seat+' 號';$('resultTitle').textContent=r.name==='謝謝惠顧'?'謝謝惠顧': '恭喜抽中 '+r.name;picture($('resultPhoto'),r.image,r.name);$('resultModal').showModal()}
$('closeResult').onclick=()=>$('resultModal').close();
$('resultModal').addEventListener('close',()=>{$('seatInput').value='';$('seatInput').focus()});
async function execute(record){
  if(running)return;running=true;lock(true);$('retry').hidden=true;$('spinMark').hidden=false;status($('drawStatus'),'抽獎中…');play();const start=Date.now();
  try{
    const r=await rpc('lottery_draw',{p_ticket:record.ticket,p_request:record.id,p_class:record.class_name,p_seat:record.seat});
    if(!r?.name||r.id!==record.id)throw new Error('雲端回應不完整');
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,1500-(Date.now()-start))));
    stop();reveal(r,record);pending=null;storeStorage(sessionStorage,pendingKey,null);status($('drawStatus'),'已完成抽獎並寫入雲端','good');lock(false);
  }catch(e){
    // 資料庫回覆 400 類錯誤代表該次交易未成功；網路逾時則不能確定是否已完成。
    if(e.http===400||e.http===401||e.http===403||e.http===404||e.http===409){pending=null;storeStorage(sessionStorage,pendingKey,null);lock(false);$('ticketField').hidden=false;$('ticketNote').hidden=true;status($('drawStatus'),e.message,'error')}
    else{status($('drawStatus'),e.message+' 尚未確認抽獎是否已寫入，請按「查回本次抽獎結果」，不要重新抽。','error');$('retry').hidden=false;}
  }finally{stop();$('spinMark').hidden=true;running=false}
}
$('drawForm').addEventListener('submit',e=>{e.preventDefault();if(running||pending)return;try{ensureConfig();const cls=$('classInput').value.trim(),seat=$('seatInput').value.trim(),t=ticket.value.trim();if(!/^\d{3}$/.test(cls)||!validSeat(seat)||!validUuid(t))throw new Error('請輸入正確班級、座號及老師提供的抽獎代碼');let record={id:uuid(),ticket:t,class_name:cls,seat:normalizeSeat(seat)};if(!storeStorage(sessionStorage,pendingKey,record))throw new Error('瀏覽器無法保留抽獎識別碼，請使用一般瀏覽模式。');pending=record;storeStorage(sessionStorage,ticketKey,t);execute(record)}catch(e){status($('drawStatus'),e.message,'error')}});
$('retry').onclick=()=>{if(pending)execute(pending)};
if(!configured)status($('drawStatus'),'系統尚未完成雲端設定，請通知老師。','error');
