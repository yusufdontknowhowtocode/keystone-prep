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
  if(n===102&&i===0)continue
  if(mode===2&&n<100)label+=String(n).padStart(2,'0')
  else if(n===99)mode=2
  else if(n===100&&mode!==1)mode=1
  else if(n===101&&mode!==0)mode=0
  else if(n<(mode===0?64:96))label+=String.fromCharCode(n+32)
  else return
 }
 if(/^[0-9A-Za-z -]{10,48}$/.test(label))return label
}
export function decodeLine(luma){
 let min=255,max=0
 for(const x of luma){min=Math.min(min,x);max=Math.max(max,x)}
 if(max-min<65)return []
 const cut=(max+min)*.5,bars=[0]
 for(const v of luma){if((v<cut)!==(bars.length%2===0))bars.push(0);bars[bars.length-1]++}
 if(bars.length%2===0)bars.push(0)
 const hits=new Set()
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
 return [...hits]
}
export function captureLine(video,canvas){
 const w=video.videoWidth,h=video.videoHeight
 if(!w||!h)return []
 const width=Math.min(w,1920)
 if(canvas.width!==width){canvas.width=width;canvas.height=7}
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 ctx.drawImage(video,0,Math.round(h/2-w*.064),w,Math.round(w*.128),0,0,width,7)
 const pixels=ctx.getImageData(0,0,width,7).data
 const line=new Uint8Array(width),found=new Set()
 for(let j=0;j<7;j++){
  for(let i=0;i<width;i++)line[i]=pixels[(j*width+i)*4+1]
  for(const n of decodeLine(line))found.add(n)
 }
 return [...found]
}
