import {readPhoto,readCodes,warmScanner,trackingChoices,carrier,checkCandidates} from './label-reader.js'
import {supabase as db} from './lib/supabase.js'
import {captureLine} from './receive-barcode.js'
const $=id=>document.getElementById(id)
const pending='ks-owner-attempt-v1'
const video=document.querySelector('video'),canvas=document.createElement('canvas')
let epoch=0,stream,station,box,busy=false
function stop(){
 scanning=false;epoch++
 stream?.getTracks().forEach(t=>t.stop());stream=null
 video.srcObject=null;video.hidden=true;$('bars').hidden=false;$('camera').textContent='Start auto-scan';$('lens').hidden=true;$('scan').classList.remove('running')
}
function view(id){
 stop()
 for(const name of ['login','scan','review','result','security'])$(name).hidden=name!==id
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
 if(error?.code==='KP365')throw Object.assign(Error('Admin password expired. Open Account security to update it.'),{code:'KP365'})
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
 clearPhoto();$('manual').open=false;box=null;$('lines').replaceChildren();$('tracking').value=''
 feedback('')
 $('savedScans').open=false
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
 savedList=savedList.filter(x=>x.tracking!==r.tracking);renderScans()
 if(localStorage.getItem(pending)===id)localStorage.removeItem(pending)
 result('INVENTORY SAVED',r.held?'Saved on hold':'Box received',
  r.client+' · '+r.tracking+'\n'+(r.cartons!=null?r.cartons+' cartons · '+r.bags+' poly bags · units unknown':r.units+' units · '+r.damaged+' damaged')+
  (r.held?'\nKeep this parcel separate for review.':''),'Scan next box',scan)
}
async function init(){
 if(!db)throw Error('Keystone connection unavailable.')
 const session=(await db.auth.getSession()).data.session
 $('logout').hidden=!session
 if(!session){view('login');return}
 try{if(!await checkFactor())return;station=await rpc({op:'start'})}catch(e){
  if(e.code==='KP365'&&verifiedFactor){
   securitySettings(true)
   return
  }
  view('login')
  throw e
 }
 setupImport()
 showCoverage()
 if(localStorage.getItem(pending)){uncertain();return}
 await refreshScans()
 warmScanner()
 scan()
 if(location.hash==='#security')securitySettings()
}
$('auth').onsubmit=e=>{e.preventDefault();run(async()=>{
 const {error}=await db.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value})
 $('password').value=''
 if(error)throw Error('Sign-in failed. Check your Keystone admin login.')
 await init()
})}
$('logout').onclick=()=>run(async()=>{stop();await db.auth.signOut({scope:'local'});location.reload()})
let savedList=[]
function feedback(text,tone=''){
 $('guide').textContent=text
 $('guide').dataset.tone=tone
}
function describe(row){
 const account=station.clients.find(c=>c.code===row.match.client)
 const n=row.match.lines.reduce((sum,l)=>sum+Number(l.expected),0)
 return (account?.name||row.match.client)+' · '+(n?n+' expected':'count pending')
}
function renderScans(){
 $('savedTitle').textContent='Saved scans · '+savedList.length+' to verify'
 $('savedRows').replaceChildren()
 for(const row of savedList){
  const b=document.createElement('button')
  b.textContent=describe(row)+'\n'+row.arrival+' · '+row.tracking+'\nVerify quantities'
  b.onclick=()=>{if(busy)return; stop();clearPhoto();run(async()=>{
   if(localStorage.getItem(pending))return uncertain()
   const r=await rpc({op:'lookup',tracking:row.tracking})
   if(r.state!=='review'||r.version!==row.version){
    await refreshScans()
    return result('CHECK SHIPMENT',row.tracking,r.message||'Shipment details changed. Check the shipping label before receiving.','Back to scans',scan)
   }
   openReceipt(r,row.arrival)
  })}
  $('savedRows').append(b)
 }
}
async function refreshScans(){
 const list=await rpc({op:'scans'})
 savedList=list.scans
 renderScans()
}
$('savedScans').ontoggle=()=>{
 if($('savedScans').open&&!busy){stop();run(refreshScans)}
}
async function autoSave(numbers,id){
 if(localStorage.getItem(pending))return uncertain()
 if(!numbers.length||numbers.length>5){feedback('Fit one shipping label in the frame.','warn');return}
 feedback('Saving scan…')
 let r
 try{
  r=await rpc({op:'scan',numbers,printed:suggestion?.code||''})
 }catch{
  if(id!==undefined&&id!==epoch)return
  stop()
  feedback('Save unconfirmed. Check Saved scans before continuing.','warn')
  try{await refreshScans()}catch{message('Reconnect and reload to check saved scans.')}
  return
 }
 if(id!==undefined&&id!==epoch){await refreshScans();return}
 if(r.state==='scanned'){
  station.today=r.arrival
  savedList=[r,...savedList.filter(a=>a.tracking!==r.tracking)]
  renderScans()
  feedback('Saved · '+describe(r)+'\n'+r.tracking+' · Next box','ok')
  try{navigator.vibrate?.(70)}catch{}
 }else if(r.state==='repeat'){
  feedback('Already scanned · '+r.tracking+'\nNo duplicate saved. Next box.','warn')
 }else{
  feedback('Not saved · '+(r.message||'Check the label.'),'warn')
  if(id===undefined&&r.state==='unmatched'){
   await inspect(numbers)
  }
 }
}
function explainBlock(tracking,r){
 box=null
 $('tracking').value=tracking
 $('manual').open=true
 $('guide').textContent='Compare the number below with the printed label.'
 statusText('Check '+carrier(tracking)+' '+tracking+'. '+r.message)
 $('photoStatus').classList.add('warn')
 $('photoStatus').scrollIntoView({block:'center'})
}
async function lookup(){
 stop()
 if(localStorage.getItem(pending))return uncertain()
 const tracking=$('tracking').value.trim().toUpperCase().replace(/[ -]/g,'')
 const choices=trackingChoices([tracking])
 if(choices.length)return inspect(choices)
 // Keep the existing manual lookup for less common carrier formats.
 return inspect([tracking])
}
async function inspect(numbers){
 if(localStorage.getItem(pending))return uncertain()
 $('choices').replaceChildren();$('choices').hidden=true
 if(numbers.length>5){
  $('manual').open=true
  return statusText('Too many numbers. Photograph one label or type its tracking number.')
 }
 statusText('Checking the shipment list…')
 const options=await checkCandidates(numbers,tracking=>rpc({op:'lookup',tracking}))
 if(localStorage.getItem(pending))return uncertain()
 const first=options[0]
 if(options.length===1){
  $('tracking').value=first.tracking
  if(first.blocked)return explainBlock(first.tracking,first.response)
  if(first.exact)return openReceipt(first.response)
 }
 const blocked=options.find(o=>o.blocked)
 if(blocked){
  // Never offer a second number as a shortcut around an existing receipt.
  return explainBlock(blocked.tracking,blocked.response)
 }
 const matches=options.filter(o=>o.exact).length
 if(matches===1)return openReceipt(first.response)
 statusText(matches?'Multiple shipments matched. Verify the correct number on the box.':
  'No shipment match. If there’s a UPS 1Z number above the USPS code, scan that first. Otherwise verify the number below.')
 $('choices').hidden=false
 for(const {tracking,response,exact} of options){
  const b=document.createElement('button')
  b.textContent=carrier(tracking)+' · '+(exact?'Shipment match · '+response.match.client:'No shipment match')+'\n'+tracking
  b.className=exact?'matched':''
  b.onclick=()=>{if(busy)return;stop();$('tracking').value=tracking;openReceipt(response)}
  $('choices').append(b)
 }
 $('photoStatus').scrollIntoView({block:'center'})
}
function openReceipt(r,arrival){
 if(localStorage.getItem(pending))return uncertain()
 box=r
 const m=r.match
 if(suggestion&&m.client&&suggestion.code!==m.client){
  return result('REVIEW REQUIRED','Conflicting client details','The label and shipment record disagree. Set this box aside.','Next box',scan)
 }
 $('receipt').reset()
 $('message').textContent=''
 $('client').replaceChildren(new Option('Choose from the label…',''),...station.clients.filter(c=>!m.client||c.code===m.client).map(c=>new Option(c.code+' · '+c.name,c.code)))
 $('client').value=m.client||suggestion?.code||''
 $('heading').textContent=m.client||'Check the packing slip'
 $('number').textContent=carrier(r.tracking)+' · '+r.tracking
  $('source').textContent=(suggestion?'Label '+suggestion.basis+' suggests '+suggestion.code+'. Verify the address. ':'')+(m.lines.length?m.origin:(m.client?m.origin:'No shipment details. Check the label before saving on hold.'))
 $('order').value=m.order;$('order').readOnly=!!m.order
 $('arrival').max=station.today;$('arrival').value=arrival||savedList.find(s=>s.tracking===r.tracking)?.arrival||station.today
 switchMode()
 view('review')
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
  a.querySelector('.count').value=l.expected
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
 if(sealed()){
  $('verified').checked=false
  $('note').required=$('damage').checked
  $('total').textContent=(Number($('cartons').value)+Number($('bags').value))+' sealed packages · Units unknown · Saves on hold'
  $('total').classList.add('warn')
  return
 }
 const lines=read(),n=lines.reduce((s,l)=>s+Number(l.units),0),d=lines.reduce((s,l)=>s+Number(l.damaged),0)
 const hold=d>0||$('damage').checked||!$('order').value.trim()||lines.some((l,i)=>l.units!==$('lines').children[i].dataset.expected)
 $('note').required=d>0||$('damage').checked
 $('total').textContent=n+' entered · '+d+' damaged'+(lines.some(l=>l.units==='')?' · Finish all counts':hold?' · Will save on hold':' · Counts match')
 $('total').classList.toggle('warn',hold)
 $('verified').checked=false
}
$('receipt').oninput=e=>{if(e.target!==$('verified'))totals()}
$('receipt').onsubmit=e=>{
 e.preventDefault()
 if(busy||!box)return
 const lines=sealed()?[{cartons:$('cartons').value,bags:$('bags').value}]:read()
 if(sealed()){
  if(+lines[0].cartons + +lines[0].bags<1)return message('Enter the original package count.')
  if($('damage').checked&&!$('note').value.trim())return message('Describe the visible damage.')
 }else if(!lines.length||!lines.some(l=>+l.units>0)||lines.some(l=>!l.sku||+l.damaged>+l.units)||new Set(lines.map(l=>l.sku.toUpperCase())).size!==lines.length||($('note').required&&!$('note').value.trim()))return message('Check product names, counts and damage notes. Use one line per SKU. Set empty boxes aside.')
 const p={op:'confirm',id:crypto.randomUUID(),tracking:box.tracking,version:box.version,lines,verified:$('verified').checked,client:$('client').value,order:$('order').value.trim(),arrival:$('arrival').value,boxDamage:$('damage').checked,note:$('note').value.trim()}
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
let scanning=false
$('camera').onclick=async()=>{
 if(scanning){stop();feedback('Camera stopped.');return}
 if(busy)return
 clearPhoto()
 $('manual').open=false;$('savedScans').open=false;$('imports').open=false
 $('tracking').value=''
 $('message').textContent=''
 feedback('Fit one barcode or QR code in the frame. Use the top 1Z barcode on SurePost labels.')
 const id=++epoch
 scanning=true
 $('camera').textContent='Stop camera'
 $('scan').classList.add('running')
 try{
  const opened=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1440}}})
  if(id!==epoch){opened.getTracks().forEach(t=>t.stop());return}
  stream=opened;$('lens').hidden=false;video.srcObject=stream;video.hidden=false;$('bars').hidden=true
  await video.play()
  if(id!==epoch)return
  $('lens').scrollIntoView({block:'center'})
  const recent=[]
  let phase=0,lastKey='',empty=0,idle=Date.now(),lastSaved=''
  async function frame(){
   if(epoch!==id)return
   try{

    const linear=video.videoWidth?captureLine(video,canvas,phase++):[]
    const multi=video.videoWidth?await readCodes(canvas):[]
    if(epoch!==id)return
    const codes=trackingChoices([...linear,...multi])
    if(!codes.length){
     if(++empty>=3){lastKey='';lastSaved='';recent.length=0}
    }else empty=0
    recent.push(codes)
    if(recent.length>4)recent.shift()
    const confirmed=codes.filter(n=>recent.filter(row=>row.includes(n)).length>=2).sort()
    const key=confirmed.join('|')
    if(key&&key!==lastKey&&!busy&&!confirmed.includes(lastSaved)&&confirmed.length===codes.length){
     lastSaved=''
     lastKey=key
     recent.length=0
     await run(()=>autoSave(confirmed,id))
     if(id!==epoch)return
     if($('guide').dataset.tone==='ok')lastSaved=savedList[0]?.tracking||''
     idle=Date.now()
    }else if(Date.now()-idle>7000&&!$('guide').dataset.tone){
     feedback('Move closer and keep both ends of the barcode visible, or use Scan whole label.')
    }
    setTimeout(frame,130)
   }catch{if(epoch!==id)return;stop();$('guide').textContent='Try Scan whole label or type the printed number.'}
  }
  frame()
 }catch{if(id===epoch){stop();$('guide').textContent='Allow camera access in Safari, choose a photo or type the number.'}}
}
$('tracking').onfocus=stop
$('manual').ontoggle=()=>{if($('manual').open){stop();feedback('')}}
window.addEventListener('pagehide',stop)
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
let suggestion=null
const statusText=text=>{$('photoStatus').classList.remove('warn');$('photoStatus').textContent=text}
function clearPhoto(){
 suggestion=null;$('choices').replaceChildren();$('choices').hidden=true
 statusText('Photos stay on this device. Check the result before saving.')
}
async function processPhoto(photo,sample=false){
 if(!photo||busy)return
 stop();clearPhoto();feedback('');$('tracking').value='';$('manual').open=false;$('message').textContent=''
 await run(async()=>{
  statusText('Checking label…')
  let scan
  try{scan=await readPhoto(photo,station.clients,statusText)}
  catch{
   $('manual').open=true
   return statusText('Could not read this image. Try a clearer upright photo, scan the barcode or type the printed tracking number.')
  }
  const {printed,numbers,basis}=scan
  if(sample){
   const matched=printed.length===1&&printed[0]===station.clients.find(c=>c.sealed)?.code&&numbers.includes('TBA123456789012')
   return statusText(matched?'Test passed. Read '+printed[0]+' and TBA123456789012. No receipt created.':'Test label read partially. Try again or use the barcode option.')
  }
  if(printed.length>1)return statusText('Conflicting clients on this label. Set it aside and verify the address before receiving.')
  suggestion=printed.length?{code:printed[0],basis}:null
  const prefix=suggestion?'Possible client '+suggestion.code+'. ':''
  if(!numbers.length){
   $('manual').open=true
   statusText(prefix+'Scan just the barcode on this same label or type its tracking number below.')
   return
  }
  statusText('')
  await autoSave(numbers)
  $('guide').scrollIntoView({block:'center'})
 })
}
for(const [button,input] of [['full','photo'],['choose','library']]){
 $(button).onclick=()=>{stop();clearPhoto();$(input).value='';$(input).click()}
 $(input).onchange=()=>{const file=$(input).files[0];$(input).value='';processPhoto(file)}
}
$('sample').onclick=()=>{
 const canvas=document.createElement('canvas')
 canvas.width=1160;canvas.height=780
 const ctx=canvas.getContext('2d')
 ctx.fillStyle='white';ctx.fillRect(0,0,1160,780);ctx.fillStyle='black'
 ctx.font='bold 60px Arial'
 const client=station.clients.find(c=>c.sealed)
 if(!client)return statusText('Reload the page to update the client list.')
 ;['SHIP TO',client.code,'805 W FIFTH ST SUITE 10','LANSDALE PA 19446','TBA123456789012'].forEach((s,i)=>ctx.fillText(s,65,110+i*130))
 canvas.toBlob(b=>processPhoto(b,true),'image/png')
}
const sealed=()=>station.clients.some(c=>c.code===$('client').value&&c.sealed)
function switchMode(){
 const packages=sealed()
 $('packages').hidden=!packages;$('products').hidden=packages
 for(const input of $('packages').querySelectorAll('input'))input.required=packages
 $('lines').replaceChildren()
 if(!packages){
  if(box.match.lines.length)box.match.lines.forEach(addLine);else addLine()
 }
 const account=station.clients.find(c=>c.code===$('client').value)
 $('heading').textContent=account?.name||'Verify the client'
 const expected=box.match.lines.reduce((sum,l)=>sum+Number(l.expected),0)
 $('summary').textContent=packages?'Count sealed packages only.':expected?
  expected+' unit'+(expected===1?'':'s')+' expected · '+box.match.lines.map(l=>l.sku+' × '+l.expected).join(' · '):
  'No expected quantities. Check the packing slip.'
 $('summary').hidden=false
 $('cartons').value=$('bags').value='0'
 totals()
}
$('client').onchange=switchMode


function parseReport(text){
 const raw=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
 const sep=raw.split('\n',1)[0].includes('\t')?'\t':','
 let cell='',line=[],quoted=false,rows=[]
 for(let i=0;i<=raw.length;i++){
  const c=raw[i]??'\n'
  if(c==='"'){
   if(quoted&&raw[i+1]==='"'){cell+='"';i++}
   else quoted=!quoted
  }else if(!quoted&&(c===sep||c==='\n')){
   line.push(cell.trim());cell=''
   if(c==='\n'){if(line.some(Boolean))rows.push(line);line=[]}
  }else cell+=c
 }
 if(quoted||rows.length<2||rows.length>5001)throw Error('Choose a complete report with 1–5,000 shipment rows.')
 const header=rows.shift().map(h=>h.toLowerCase().replace(/[\s_]+/g,'-'))
 const required=['order-id','tracking-number','sku','shipped-quantity']
 if(required.some(h=>header.filter(k=>k===h).length!==1))throw Error('Use Removal Shipment Detail with order-id, tracking-number, sku and shipped-quantity.')
 return rows.map((row,i)=>{
  const get=k=>row[header.indexOf(k)]||''
  const tracking=get('tracking-number').toUpperCase().replace(/[ -]/g,'')
  const sku=get('sku'),qty=get('shipped-quantity'),order=get('order-id'),fnsku=get('fnsku')
  if(row.length!==header.length||!/^(?:TBA\d{12}|1Z[A-Z0-9]{16}|\d{12}|\d{15}|\d{20}|\d{22}|\d{26})$/.test(tracking)||
   !sku||sku.length>100||/[\x00-\x1f]/.test(sku)||!/^[1-9]\d{0,4}$/.test(qty)||!/^[A-Za-z0-9][A-Za-z0-9_.\/-]{0,79}$/.test(order)||!/^[a-zA-Z0-9._-]{0,40}$/.test(fnsku))
    throw Error('Check row '+(i+2)+' in the original export. Keep tracking numbers as text and include only shipped parcels.')
  return {tracking,sku,qty,order,fnsku}
 })
}

let shipmentPreview
function setShipmentStatus(text='',state=''){
 $('asnStatus').dataset.state=state
 $('asnStatus').textContent=text
}
function resetShipmentPreview(){
 shipmentPreview=null
 $('asnReview').hidden=true
 $('asnCheck').checked=false
 setShipmentStatus()
}
function setupImport(){
 $('asnClient').replaceChildren(new Option('Choose a client…',''),...station.clients.filter(c=>['EASE-0001','NATU-0001'].includes(c.code)).map(c=>new Option(c.name+' · '+c.code,c.code)))
 $('asnFile').value=''
 resetShipmentPreview()
}
$('imports').ontoggle=()=>{if($('imports').open){stop();feedback('')}}
$('asnClient').onchange=resetShipmentPreview
$('asnFile').onchange=resetShipmentPreview
async function reportRequest(payload){
 const {data,error}=await db.rpc('ks_owner_asn',{payload}).abortSignal(AbortSignal.timeout(30000))
 if(error||!data)throw Error('Check the client, order IDs and report format, then preview again.')
 return data
}
function issueText(r){
 return r.issues.length?'\n\nSkipped for review\n'+r.issues.map(x=>x.tracking+' · '+x.reason).join('\n'):''
}
$('asnPreview').onclick=()=>run(async()=>{
 resetShipmentPreview()
 const client=$('asnClient').value,file=$('asnFile').files[0]
 if(!client||!file)return setShipmentStatus('Choose the client and the original report first.','problem')
 if(file.size>4000000)return setShipmentStatus('Use a smaller report covering complete orders.','problem')
 setShipmentStatus('Checking tracking numbers…')
 try{
  const rows=parseReport(await file.text())
  const names=[...new Set(rows.map(r=>r.order))]
  if(names.length>30)throw Error('Use a report with up to 30 complete orders.')
  const r=await reportRequest({op:'preview',client,rows})
  const total=new Set(rows.map(row=>row.tracking)).size
  const text=client+' · '+total+' tracking numbers\n'+r.new+' new · '+r.same+' already loaded · '+r.issues.length+' to review\nOrders · '+names.join(', ')
  setShipmentStatus(text+issueText(r),r.issues.length?'problem':'ready')
  if(r.new){
   shipmentPreview={client,rows,version:r.version}
   $('asnApply').textContent='Import '+r.new+' new '+(r.new===1?'shipment':'shipments')
   $('asnReview').hidden=false
  }
 }catch(e){setShipmentStatus(e.message,'problem')}
})
$('asnApply').onclick=()=>run(async()=>{
 if(!shipmentPreview||!$('asnCheck').checked||shipmentPreview.client!==$('asnClient').value){
  message('Confirm the client and destination before importing.')
  return
 }
 const payload={op:'import',...shipmentPreview,verified:true}
 resetShipmentPreview()
 $('message').textContent=''
 setShipmentStatus('Importing…')
 try{
  const r=await reportRequest(payload)
  $('asnFile').value=''
  setShipmentStatus(r.added+' new tracking numbers loaded. Ready to scan.\n'+r.same+' already loaded · '+r.issues.length+' skipped.'+issueText(r),'ready')
  station.parcels+=r.added
  showCoverage()
 }catch{
  setShipmentStatus('Import unconfirmed. Preview the same file again to see which labels are already loaded.','problem')
 }
})
function showCoverage(){
 $('coverage').textContent=station.parcels+' tracking numbers with shipment details. Saved scans stay private until you verify counts.'
}

// Receiving only. Never render a setup secret outside an explicit owner setup.
const security=document.createElement('section')
security.id='security'
security.hidden=true
$('login').after(security)
const securityButton=document.createElement('button')
securityButton.textContent='Account security'
$('scan').append(securityButton)
let verifiedFactor=null
function securityPanel(title,body){
 view('security')
 security.innerHTML='<small>WAREHOUSE ADMIN</small><h1></h1>'+body
 security.querySelector('h1').textContent=title
}
function closeSecurity(){
 security.replaceChildren()
 if(location.hash==='#security')history.replaceState(null,'',location.pathname+location.search)
 scan()
}
async function checkFactor(){
 const {data,error}=await db.auth.mfa.getAuthenticatorAssuranceLevel()
 if(error||!data)throw Error('Could not check your login. Sign in again.')
 const {data:factors,error:failure}=await db.auth.mfa.listFactors()
 if(failure||!factors)throw Error('Could not check your authenticator. Sign in again.')
 verifiedFactor=factors.totp[0]||null
 if(data.currentLevel==='aal2')return true
 if(verifiedFactor){showCode(verifiedFactor.id);return false}
 if(data.nextLevel==='aal2')throw Error('An authenticator app is required. Contact the account owner.')
 return true
}
function showCode(id,qr){
 securityPanel(qr?'Connect your authenticator':'Verify your sign-in',
  (qr?'<p>Scan this QR with your authenticator app. Keep it private. Back up the app securely before switching phones.</p><img id="authQr" alt="Private authenticator setup" width="240" height="240">':'<p>Enter the current code for Keystone Receiving.</p>')+
  '<form id="codeForm"><label>Six-digit code<input id="authCode" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6"></label><button class="primary">Verify code</button></form>'+
  (qr?'<button id="cancelFactor">Cancel setup</button>':''))
 if(qr){
  $('authQr').src=qr
  $('cancelFactor').onclick=()=>run(async()=>{
   security.replaceChildren()
   try{await db.auth.mfa.unenroll({factorId:id})}finally{closeSecurity()}
  })
 }
 $('codeForm').onsubmit=e=>{
  e.preventDefault()
  run(async()=>{
   const code=$('authCode').value.trim()
   $('authCode').value=''
   if(!/^\d{6}$/.test(code))throw Error('Enter six digits.')
   const {error}=await db.auth.mfa.challengeAndVerify({factorId:id,code})
   if(error)throw Error('Verification failed. Try the next code, or sign in again.')
   security.replaceChildren()
   await init()
   if(qr&&verifiedFactor)message('Authenticator verified. New receiving sign-ins require a code.')
  })
 }
}
function securitySettings(expired=false){
 if(verifiedFactor){
  securityPanel('Authenticator connected','<p>Receiving requires a code when you sign in. Changing this password also changes your Keystone admin login.</p><details><summary>Update admin password</summary><form id="rotatePass"><label>New password<input type="password" id="newPass" autocomplete="new-password" minlength="12" required></label><p>Use at least 12 characters, including a special character. Rotate within 365 days.</p><label>Repeat new password<input type="password" id="repeatPass" autocomplete="new-password" required></label><button class="primary">Change password</button></form></details><button id="securityBack">Back to scanner</button>')
  if(expired){
   security.querySelector('h1').textContent='Update your admin password'
   security.querySelector('p').textContent='Your password reached its 365-day limit. Choose a new one to continue receiving.'
   security.querySelector('details').open=true
   $('securityBack').hidden=true
  }
  $('rotatePass').onsubmit=e=>{
   e.preventDefault()
   run(async()=>{
    const password=$('newPass').value,again=$('repeatPass').value
    $('newPass').value=$('repeatPass').value=''
    if(password!==again||password.length<12||!/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(password))throw Error('Match both passwords and use 12 or more characters including a special character.')
    const {error}=await db.auth.updateUser({password})
    if(error)throw Error('Could not update your password. Sign in again and use a new strong password.')
    if(expired){location.replace(location.pathname);return}
    closeSecurity()
    message('Keystone admin password updated. Store it in your password manager.')
   })
  }
 }else{
  securityPanel('Protect your sign-in','<p>Set up an authenticator app using a second device. After verification, new receiving sessions will require a code. Other sessions may need to sign in again.</p><form id="factorSetup"><label>Current admin password<input type="password" id="currentPass" autocomplete="current-password" required></label><button class="primary">Set up authenticator</button></form><button id="securityBack">Back to scanner</button>')
  $('factorSetup').onsubmit=e=>{
   e.preventDefault()
   run(async()=>{
    const password=$('currentPass').value
    $('currentPass').value=''
    const {data:{user},error}=await db.auth.getUser()
    if(error||!user?.email)throw Error('Sign in again.')
    const fresh=await db.auth.signInWithPassword({email:user.email,password})
    if(fresh.error||fresh.data.user?.id!==user.id)throw Error('Check your password and try again.')
    await rpc({op:'start'})
    if(!await checkFactor())return
    if(verifiedFactor)return securitySettings()
    const {data,error:failed}=await db.auth.mfa.enroll({factorType:'totp',issuer:'Keystone Receiving',friendlyName:'Receiving '+Date.now()})
    if(failed||!data?.totp?.qr_code)throw Error('Authenticator setup is unavailable. Check your Supabase MFA settings.')
    showCode(data.id,data.totp.qr_code)
   })
  }
 }
 $('securityBack').onclick=()=>{if(!busy)closeSecurity()}
}
securityButton.onclick=()=>{if(!busy)securitySettings()}

run(init)
