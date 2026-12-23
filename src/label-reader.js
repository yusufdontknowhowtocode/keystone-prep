import {readRows} from './receive-barcode.js'

const norm=s=>s.toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim()
const whole=(hay,word)=>(' '+hay+' ').includes(' '+word+' ')
const track=/^(?:TBA\d{12}|1Z[A-Z0-9]{16}|\d{12}|\d{15}|\d{20}|\d{22}|\d{26})$/
export function trackingChoices(values){
 const numbers=new Set()
 for(const raw of values){
  const code=raw.toUpperCase().replace(/^\]C1/,'').replace(/[ -]/g,'')
  // Only strip carrier routing fields with known lengths. Never repair digits.
  if(/^420\d{25,}$/.test(code)||/^420\d{5,9}\x1d\d+$/.test(code)){
   for(const size of [8,12]){
    const id=code.slice(size).replace(/^\x1d/,'')
    if(/^9(?:\d{19}|\d{21}|\d{25})$/.test(id))numbers.add(id)
   }
  }else if(/^96\d{32}$/.test(code))numbers.add(code.slice(-12))
  else if(track.test(code))numbers.add(code)
 }
 return [...numbers]
}
export function carrier(n){
 return n.startsWith('1Z')?'UPS':n.startsWith('TBA')?'Amazon':
  /^9\d{19,25}$/.test(n)?'USPS':n.length===12||n.length===15?'FedEx':'Tracking'
}
export function parseLabel(text,codes,clients){
 const clean=norm(text),accounts=new Set(),names=new Set(),numbers=new Set()
 for(const c of clients){
  const code=norm(c.code)
  if(whole(clean,code)||whole(clean,code.replaceAll(' ','')))accounts.add(c.code)
  const parts=c.name.split(/[()]/).map(n=>norm(n).replace(/ (LLC|LTD|INC|CORP|LIMITED)$/,''))
  if(parts.some(n=>n.length>=5&&whole(clean,n)))names.add(c.code)
 }
 const printed=[...new Set([...accounts,...names])]
 for(const code of codes)numbers.add(code)
 for(const line of text.toUpperCase().split(/\r?\n/)){
  const id=line.match(/\b(?:TBA(?:[ -]*\d){12}|1[ -]*Z(?:[ -]*[A-Z0-9]){16})\b/g)||[]
  for(const x of id)numbers.add(x.replace(/[ -]/g,''))
  const digits=line.replace(/^\s*(?:TRACKING|TRACK|TRK|USPS|FEDEX|ID|NUMBER|NO|#|:|\s)+/,'').replace(/[ -]/g,'')
  if(/^(?:\d{12}|\d{15}|\d{20}|\d{22}|\d{26})$/.test(digits))numbers.add(digits)
 }
 return {printed,numbers:trackingChoices(numbers),basis:accounts.size?'account code':'name'}
}
const base=()=>location.origin+'/label-v1/'
let pending,worker
function deadline(p,ms){
 let timer
 return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Reader timed out')),ms)})]).finally(()=>clearTimeout(timer))
}
async function load(){
 if(!window.Tesseract)await new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src=base()+'reader.js'
  s.onload=resolve;s.onerror=reject;document.head.append(s)
 })
 const w=await window.Tesseract.createWorker('eng',1,{
  workerPath:base()+'worker.js',workerBlobURL:false,corePath:base()+'core.js',
  langPath:base().slice(0,-1),gzip:false,cacheMethod:'none'
 })
 await w.setParameters({tessedit_pageseg_mode:'11'})
 return w
}
export async function readPhoto(photo,clients,progress){
 if(!photo||photo.size>30000000)throw Error('Choose a smaller photo.')
 const img=new Image(),url=URL.createObjectURL(photo)
 const canvas=document.createElement('canvas')
 try{
  img.src=url;await img.decode()
  const scale=Math.min(1,3000/Math.max(img.naturalWidth,img.naturalHeight))
  canvas.width=Math.round(img.naturalWidth*scale);canvas.height=Math.round(img.naturalHeight*scale)
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(img,0,0,canvas.width,canvas.height)
  const codes=new Set(await readCodes(canvas,true))
  for(const code of readRows(ctx,canvas.width,canvas.height,true))codes.add(code)
  if(window.BarcodeDetector){
   try{
    const native=new window.BarcodeDetector({formats:['code_128','code_39','itf']})
    for(const hit of await deadline(native.detect(canvas),1800))for(const code of shippingFields(hit.rawValue))codes.add(code)
   }catch{ /* Barcode detection is optional on this browser. */ }
  }
  // Keep the full resolution for narrow bars, reduce OCR memory on phones.
  const scan=parseLabel('',codes,clients)
  if(Math.max(canvas.width,canvas.height)>2000){
   const k=2000/Math.max(img.naturalWidth,img.naturalHeight)
   canvas.width=Math.round(img.naturalWidth*k);canvas.height=Math.round(img.naturalHeight*k)
   ctx.drawImage(img,0,0,canvas.width,canvas.height)
  }
  try{
   if(!pending)progress('Loading the label reader for this phone…')
   pending??=load()
   worker=await deadline(pending,25000)
   progress('Reading the address and tracking number…')
   const result=await deadline(worker.recognize(canvas),25000)
   return parseLabel(result.data.text,codes,clients)
  }catch(err){
   worker?.terminate();worker=null;pending=null
   if(scan.numbers.length)return {...scan,barcodeOnly:true}
   throw err
  }
 }finally{URL.revokeObjectURL(url);canvas.width=canvas.height=0}
}

// A successful lookup opens the count form. Only matched shipments have a
// client supplied by the server. Treat any rejection as a separate outcome.
export async function checkCandidates(numbers,lookup){
 const options=await Promise.all(numbers.map(async tracking=>{
  const response=await lookup(tracking)
  const blocked=response.state!=='review'
  const exact=!blocked&&response.tracking===tracking&&!!response.match?.client
  return {tracking,response,blocked,exact}
 }))
 return options.sort((a,b)=>Number(b.exact)-Number(a.exact))
}

let reader,sequence=0
const requests=new Map()
function resetReader(){
 reader?.terminate()
 reader=null
 for(const done of requests.values())done([])
 requests.clear()
}
export function warmScanner(){
 if(reader)return
 try{
  reader=new Worker(base()+'scan-worker.js')
  reader.onerror=resetReader
  reader.onmessage=({data})=>{
   if(data.error)return resetReader()
   requests.get(data.id)?.(data.values)
   requests.delete(data.id)
  }
 }catch{resetReader()}
}
export async function readCodes(canvas,photo=false){
 warmScanner()
 if(!reader||!canvas.width||!canvas.height)return []
 const id=++sequence
 try{
  const frame=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,canvas.width,canvas.height)
  const values=await deadline(new Promise(resolve=>{
   requests.set(id,resolve)
   reader.postMessage({id,frame,photo},[frame.data.buffer])
  }),photo?5000:1600)
  return trackingChoices(values.flatMap(shippingFields))
 }catch{resetReader();return []}
 finally{requests.delete(id)}
}
// Only extract tracking fields. Never follow a URL or submit addresses,
// unrelated QR text, order IDs, or arbitrary numbers embedded in a payload.
export function shippingFields(value){
 if(typeof value!=='string'||value.length>4096)return []
 const raw=value.trim().toUpperCase()
 if(trackingChoices([raw]).length)return [raw]
 const explicit=raw.match(/\b(?:1Z[A-Z0-9]{16}|TBA\d{12})\b/g)||[]
 for(const match of raw.matchAll(/\b(?:TRACKING(?:[_ -]?(?:NUMBER|ID))?|TRK|TRACKNUM|TRKNUM|LABELNUMBER)["']?\s*[:=#]\s*["']?(\d{12,34})\b/g))explicit.push(match[1])
 return explicit
}
