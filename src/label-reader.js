import {decodeLine} from './receive-barcode.js'

const norm=s=>s.toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim()
const whole=(hay,word)=>(' '+hay+' ').includes(' '+word+' ')
const track=/^(?:TBA\d{12}|1Z[A-Z0-9]{16}|\d{12,34})$/
export function parseLabel(text,codes,clients){
 const clean=norm(text),accounts=new Set(),names=new Set(),numbers=new Set()
 for(const c of clients){
  const code=norm(c.code)
  if(whole(clean,code)||whole(clean,code.replaceAll(' ','')))accounts.add(c.code)
  const parts=c.name.split(/[()]/).map(n=>norm(n).replace(/ (LLC|LTD|INC|CORP|LIMITED)$/,''))
  if(parts.some(n=>n.length>=5&&whole(clean,n)))names.add(c.code)
 }
 const printed=[...new Set([...accounts,...names])]
 for(let code of codes){
  code=code.toUpperCase().replace(/[ -]/g,'')
  if(track.test(code))numbers.add(code)
 }
 for(const line of text.toUpperCase().split(/\r?\n/)){
  const id=line.match(/\b(?:TBA(?:[ -]*\d){12}|1Z(?:[ -]*[A-Z0-9]){16})\b/g)||[]
  for(const x of id)numbers.add(x.replace(/[ -]/g,''))
  const digits=line.replace(/^\s*(?:TRACKING|TRACK|TRK|USPS|FEDEX|ID|NUMBER|NO|#|:|\s)+/,'').replace(/[ -]/g,'')
  if(/^(?:\d{12}|\d{15}|\d{20}|\d{22}|\d{26})$/.test(digits))numbers.add(digits)
 }
 // Prefer the printed USPS number to its barcode with a ZIP routing prefix.
 for(const x of numbers)if(/^420\d+$/.test(x)&&[8,12].some(n=>numbers.has(x.slice(n))))numbers.delete(x)
 return {printed,numbers:[...numbers],basis:accounts.size?'account code':'name'}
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
  const scale=Math.min(1,2000/Math.max(img.naturalWidth,img.naturalHeight))
  canvas.width=Math.round(img.naturalWidth*scale);canvas.height=Math.round(img.naturalHeight*scale)
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(img,0,0,canvas.width,canvas.height)
  const codes=new Set()
  const {width,height}=canvas,gray=new Uint8Array(width)
  for(let y=10;y<height;y+=Math.max(6,Math.floor(height/115))){
   const pixels=ctx.getImageData(0,y,width,1).data
   for(let i=0;i<width;i++)gray[i]=pixels[4*i+1]
   for(const s of decodeLine(gray))codes.add(s)
  }
  if(!pending)progress('Loading the label reader for this phone…')
  pending??=load()
  worker=await deadline(pending,35000)
  progress('Reading the address and tracking number…')
  const result=await deadline(worker.recognize(canvas),35000)
  return parseLabel(result.data.text,codes,clients)
 }catch(err){
  worker?.terminate();worker=null;pending=null;throw err
 }finally{URL.revokeObjectURL(url);canvas.width=canvas.height=0}
}
