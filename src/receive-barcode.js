// Code 128 symbol widths, in modules. Never correct digits by guessing.
const patterns='212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ').map(x=>Array.from(x,Number))
function readSymbol(bars,i,start) {
 let w=0
 for(let k=0;k<6;k++)w+=bars[i+k]
 if(w<14)return -1
 let score=1.45,code=-1
 for(let s=start?103:0;s<107;s++){
  if(start?s===106:s>102&&s<106)continue
  const p=patterns[s], scale=w/11
  let err=0
  for(let j=0;j<p.length;j++){
   const d=Math.abs(bars[i+j]/scale-p[j])
   if(!(d<0.79)){err=3;break}
   err+=d*d
  }
  if(err<score){score=err;code=s}
 }
 return code
}
function unpack(nums){
 let [start,...seq]=nums,check=seq.pop(),mode=start-103,label=''
 if(seq.reduce((n,v,i)=>n+v*(i+1),start)%103!==check)return
 for(let i=0;i<seq.length;i++){
  const n=seq[i]
  // GS1 labels can have a field separator after the destination ZIP.
  if(n===102&&(i===0||/^420(?:\d{5}|\d{9})$/.test(label)))continue
  if(mode===2&&n<100)label+=String(n).padStart(2,'0')
  else if(n===99)mode=2
  else if(n===100&&mode!==1)mode=1
  else if(n===101&&mode!==0)mode=0
  else if(n<(mode===0?64:96))label+=String.fromCharCode(n+32)
  else return
 }
 if(/^[0-9A-Za-z -]{10,48}$/.test(label))return label
}
// Locate the actual edge between adjacent pixels. Hard rounding can turn a
// narrow bar into a wide one when an entire label fits into a phone frame.
function decodeAt(luma,cut,hits){
 const bars=[0]
 let edge=0
 for(let i=0;i<luma.length;i++){
  const v=luma[i]
  if((v<cut)===(bars.length%2===0))continue
  const x=i?i-1+(cut-luma[i-1])/(v-luma[i-1]):0
  bars[bars.length-1]=x-edge
  edge=x
  bars.push(0)
 }
 bars[bars.length-1]=luma.length-edge
 if(bars.length%2===0)bars.push(0)
 for(let dir=0;dir<2;dir++,bars.reverse()){
  for(let i=1;i+24<bars.length;i+=2){
   if(bars[i-1]<6)continue
   const first=readSymbol(bars,i,true)
   if(first<103||bars[i-1]<bars[i]*2)continue
   const codes=[first]
   for(let j=i+6;j+6<bars.length&&codes.length<62;j+=6){
    const n=readSymbol(bars,j,false)
    if(n<0)break
    if(n===106){
     const value=unpack(codes)
     if(value&&bars[j+7]>=bars[j]*2)hits.add(value)
     break
    }
    codes.push(n)
   }
  }
 }
}
export function decodeLine(luma){
 let min=255,max=0
 for(const x of luma){min=Math.min(min,x);max=Math.max(max,x)}
 if(max-min<38)return []
 const hits=new Set()
 for(const fraction of [.5,.38,.62]){
  decodeAt(luma,min+(max-min)*fraction,hits)
  if(hits.size)break
 }
 return [...hits]
}

// Sample independent rows instead of scaling a whole strip into seven pixels.
// Try shallow diagonals too so a slightly tilted long code fits on one line.
export function readRows(ctx,width,height,photo=false,phase=0){
 const data=ctx.getImageData(0,0,width,height).data
 const line=new Uint8Array(width),found=new Set()
 const slopes=photo?[0,.075,-.075,.15,-.15]:[0,[.075,-.075,.15,-.15][phase%4]]
 for(const slope of slopes){
  const count=photo?(slope?65:135):17
  const rise=width*slope
  for(let j=0;j<count;j++){
   const y=(j+.5)*height/count
   for(let i=0;i<width;i++){
    const row=Math.floor(y+rise*(i/width-.5))
    line[i]=row<0||row>=height?255:data[(row*width+i)*4+1]
   }
   for(const n of decodeLine(line))found.add(n)
  }
 }
 return [...found]
}
export function captureLine(video,canvas,phase=0){
 const w=video.videoWidth,h=video.videoHeight
 if(!w||!h)return []
 const width=Math.min(w,2560),crop=Math.min(h,Math.round(w/1.65))
 const height=Math.round(crop*width/w)
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 ctx.drawImage(video,0,Math.round((h-crop)/2),w,crop,0,0,width,height)
 return readRows(ctx,width,height,false,phase)
}
