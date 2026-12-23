import {supabase as db} from './lib/supabase.js'
import {captureLine} from './receive-barcode.js'
const $=id=>document.getElementById(id)
const pending='ks-owner-attempt-v1'
const video=document.querySelector('video'),canvas=document.createElement('canvas')
let epoch=0,stream,station,box,busy=false
function stop(){
 epoch++
 stream?.getTracks().forEach(t=>t.stop());stream=null
 video.srcObject=null;video.hidden=true;$('bars').hidden=false;$('camera').textContent='Use camera'
}
function view(id){
 stop()
 for(const name of ['login','scan','review','result'])$(name).hidden=name!==id
 $('message').textContent=''
 window.scrollTo(0,0)
}
function message(text){$('message').textContent=text;$('message').scrollIntoView({block:'nearest'})}
function result(tag,title,details,action,fn){
 $('result').querySelector('.leave')?.remove()
 view('result')
 $('tag').textContent=tag;$('title').textContent=title;$('details').textContent=details
 $('next').textContent=action;$('next').onclick=()=>run(fn)
}
async function rpc(payload){
 const {data,error}=await db.rpc('ks_owner_box',{payload}).abortSignal(AbortSignal.timeout(18000))
 if(error||!data)throw Error(error?.code==='42501'?'Owner access required. Sign in with your Keystone admin account.':'Connection or validation failed. Check your session and the box details.')
 return data
}
async function run(fn){
 if(busy)return
 busy=true
 const controls=[...document.querySelectorAll('button,input,textarea,select')].filter(el=>!el.disabled)
 controls.forEach(el=>el.disabled=true)
 try{await fn()}catch(e){message(e.message||'Check your connection.')}
 finally{busy=false;controls.forEach(el=>el.disabled=false)}
}
function scan(){
 if(localStorage.getItem(pending))return uncertain()
 box=null;$('lines').replaceChildren();$('tracking').value=''
 $('guide').textContent='Center the long barcode or type the tracking number.'
 view('scan')
}
function uncertain(){
 result('SAVE STATUS','Keep this box separate','The receipt has not been verified. Do not submit it again. Check the original save or verify it in warehouse History.','Check save status',recover)
}
async function recover(){
 const id=localStorage.getItem(pending)
 if(!id)return scan()
 const r=await rpc({op:'check',id})
 if(r.state==='saved')return saved(r,id)
 result('NO VERIFIED RECEIPT','Check warehouse History','Leave this box aside. Do not rescan it. Attempt '+id,'Check again',recover)
 const b=document.createElement('button')
 b.textContent='Set aside and scan a different box'
 b.onclick=()=>{if(busy)return
  localStorage.setItem('ks-unresolved-'+id,'unresolved')
  if(localStorage.getItem(pending)===id)localStorage.removeItem(pending)
  b.remove();scan()}
 $('result').append(b);b.className='leave'
}
function saved(r,id){
 if(localStorage.getItem(pending)===id)localStorage.removeItem(pending)
 result('INVENTORY SAVED',r.held?'Saved on hold':'Box received',
  r.client+' · '+r.tracking+'\n'+r.units+' units at '+r.location+' · '+r.damaged+' damaged'+
  (r.held?'\nKeep this parcel separate for review.':''),'Scan next box',scan)
}
async function init(){
 if(!db)throw Error('Keystone connection unavailable.')
 const session=(await db.auth.getSession()).data.session
 $('logout').hidden=!session
 if(!session){view('login');return}
 try{station=await rpc({op:'start'})}catch(e){view('login');throw e}
 $('coverage').textContent=station.parcels+' tracking numbers with shipment details. Scanning alone does not change inventory.'
 $('location').replaceChildren(new Option('Choose…',''),...station.locations.map(x=>new Option(x,x)))
 if(localStorage.getItem(pending)){uncertain();return}
 scan()
}
$('auth').onsubmit=e=>{e.preventDefault();run(async()=>{
 const {error}=await db.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value})
 $('password').value=''
 if(error)throw Error('Sign-in failed. Check your Keystone admin login.')
 await init()
})}
$('logout').onclick=()=>run(async()=>{stop();await db.auth.signOut({scope:'local'});location.reload()})
async function lookup(){
 stop()
 if(localStorage.getItem(pending))return uncertain()
 const tracking=$('tracking').value.trim().toUpperCase().replace(/[ -]/g,'')
 $('guide').textContent='Looking up this box…'
 const r=await rpc({op:'lookup',tracking})
 if(r.state!=='review')return result('REVIEW REQUIRED','Set this box aside',tracking+'\n'+r.message,'Scan a different box',scan)
 box=r
 const m=r.match
 $('receipt').reset()
 $('client').replaceChildren(new Option('Choose from the label…',''),...station.clients.filter(c=>!m.client||c.code===m.client).map(c=>new Option(c.code+' · '+c.name,c.code)))
 $('client').value=m.client
 $('heading').textContent=m.client||'Check the packing slip'
 $('number').textContent=r.tracking
 $('source').textContent=m.origin+(m.lines.length?'':' · No expected quantities. Saves on hold.')
 $('order').value=m.order;$('order').readOnly=!!m.order
 $('arrival').value=$('arrival').max=station.today
 $('lines').replaceChildren()
 if(m.lines.length)m.lines.forEach(addLine);else addLine()
 view('review');totals()
}
$('lookup').onsubmit=e=>{e.preventDefault();run(lookup)}
$('cancel').onclick=scan
$('add').onclick=()=>addLine()
function addLine(l){
 const a=document.createElement('article')
 a.innerHTML='<strong></strong><p></p><label>SKU or product<input class="sku" maxlength="100" required></label><div class="pair"><label>Actual<input class="count" required type="number" min="0" max="99999" inputmode="numeric" placeholder="Count"></label><label>Damaged<input class="broken" required type="number" min="0" max="99999" inputmode="numeric" value="0"></label></div>'
 const sku=a.querySelector('.sku')
 if(l){
  sku.value=l.sku;sku.closest('label').hidden=true
  a.querySelector('strong').textContent=l.sku
  a.querySelector('p').textContent=(l.fnsku?l.fnsku+' · ':'')+'Expected '+l.expected
  a.dataset.expected=l.expected
 }else{
  const remove=document.createElement('button');remove.type='button';remove.textContent='Remove product'
  remove.onclick=()=>{a.remove();totals()};a.append(remove)
 }
 $('lines').append(a);totals()
}
function read(){
 return [...$('lines').children].map(a=>({sku:a.querySelector('.sku').value.trim(),units:a.querySelector('.count').value,damaged:a.querySelector('.broken').value}))
}
function totals(){
 const lines=read(),n=lines.reduce((s,l)=>s+Number(l.units),0),d=lines.reduce((s,l)=>s+Number(l.damaged),0)
 const hold=d>0||$('damage').checked||!$('order').value.trim()||lines.some((l,i)=>l.units!==$('lines').children[i].dataset.expected)
 $('note').required=d>0||$('damage').checked
 $('total').textContent=n+' counted · '+d+' damaged'+(lines.some(l=>l.units==='')?' · Finish all counts':hold?' · Will save on hold':' · Counts match')
 $('total').classList.toggle('warn',hold)
 $('verified').checked=false
}
$('receipt').oninput=e=>{if(e.target!==$('verified'))totals()}
$('receipt').onsubmit=e=>{
 e.preventDefault()
 if(busy||!box)return
 const lines=read()
 if(!lines.length||!lines.some(l=>+l.units>0)||lines.some(l=>!l.sku||+l.damaged>+l.units)||new Set(lines.map(l=>l.sku.toUpperCase())).size!==lines.length||($('note').required&&!$('note').value.trim()))return message('Check product names, counts and damage notes. Use one line per SKU. Set empty boxes aside.')
 const p={op:'confirm',id:crypto.randomUUID(),tracking:box.tracking,version:box.version,lines,verified:$('verified').checked,client:$('client').value,order:$('order').value.trim(),arrival:$('arrival').value,location:$('location').value,boxDamage:$('damage').checked,note:$('note').value.trim()}
 run(async()=>{
  if(localStorage.getItem(pending))return uncertain()
  localStorage.setItem(pending,p.id)
  $('save').textContent='Saving…'
  try{
   const answer=await rpc(p)
   if(answer.state==='blocked'){localStorage.removeItem(pending);return result('REVIEW REQUIRED','Set this box aside',answer.message,'Next box',scan)}
   if(answer.state!=='saved')return uncertain()
   const check=await rpc({op:'check',id:p.id})
   if(check.state==='saved'&&check.inventory===answer.inventory&&check.tracking===p.tracking)return saved(check,p.id)
   uncertain()
  }catch{uncertain()}finally{$('save').textContent='Confirm and save'}
 })
}
$('camera').onclick=async()=>{
 if(stream){stop();return}
 const id=++epoch
 try{
  const opened=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}})
  if(id!==epoch){opened.getTracks().forEach(t=>t.stop());return}
  stream=opened;video.srcObject=stream;video.hidden=false;$('bars').hidden=true;$('camera').textContent='Stop camera'
  await video.play()
  let previous='',start=Date.now()
  function frame(){
   if(epoch!==id)return
   try{
    if(Date.now()-start>30000){stop();$('guide').textContent='Try brighter light or type the number.';return}
    const codes=captureLine(video,canvas),s=codes.length===1?codes[0]:''
    if(s&&s===previous){stop();$('tracking').value=s;run(lookup);return}
    previous=s
    $('guide').textContent=codes.length>1?'Center just one barcode.':'Hold the tracking barcode across the gold line.'
    setTimeout(frame,145)
   }catch{stop();$('guide').textContent='Type the printed tracking number.'}
  }
  frame()
 }catch{if(id===epoch){stop();$('guide').textContent='Open in Safari and allow camera access, or type the number.'}}
}
window.addEventListener('pagehide',stop)
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
run(init)
