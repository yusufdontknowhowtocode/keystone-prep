// Install only pinned browser assets in a temporary build directory. No lifecycle scripts.
import {execFileSync} from 'node:child_process'
import {readdirSync,mkdtempSync,rmSync,copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
const tmp=mkdtempSync(join(tmpdir(),'keystone-label-'))
const dest='dist/label-v1'
mkdirSync(dest,{recursive:true})
try {
 const pack=(name,dir)=>{
  const file=execFileSync('npm',['pack','--silent','--ignore-scripts',name],{cwd:tmp,encoding:'utf8'}).trim()
  if(!/^[a-z0-9.-]+\.tgz$/.test(file))throw Error('Invalid package filename')
  mkdirSync(join(tmp,dir))
  execFileSync('tar',['-xzf',file,'-C',dir,'--strip-components=1'],{cwd:tmp})
 }
 pack('zxing-wasm@3.1.8','barcodes')
 for(const name of readdirSync(join(tmp,'barcodes')))if(/^licen[cs]e/i.test(name))copyFileSync(join(tmp,'barcodes',name),join(dest,'zxing-'+name+'.txt'))
 const reader=join(tmp,'barcodes/dist/iife/reader/index.js')
 const wasm=join(tmp,'barcodes/dist/reader/zxing_reader.wasm')
 copyFileSync(reader,join(dest,'codes.js'))
 copyFileSync(wasm,join(dest,'zxing_reader.wasm'))
 // Test the exact reader binary shipped to phones with synthetic QR and Code 128 images.
 const smoke=join(tmp,'verify.cjs')
 writeFileSync(smoke,readFileSync(reader,'utf8')+'\n;('+verify.toString()+')(ZXingWASM)')
 execFileSync(process.execPath,[smoke,wasm],{cwd:tmp,stdio:'inherit'})
 function verify(reader){
  const binary=require('node:fs').readFileSync(process.argv[2])
  reader.prepareZXingModule({overrides:{wasmBinary:binary}})
  async function decode(rows,expected){
   const width=(rows[0].length+10)*5,height=(rows.length+10)*5
   const data=new Uint8ClampedArray(width*height*4).fill(255)
   for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(rows[Math.floor(y/5)-5]?.[Math.floor(x/5)-5]!=='1')continue
    const offset=(y*width+x)*4
    data.fill(0,offset,offset+3)
   }
   const codes=await reader.readBarcodes({data,width,height},{tryHarder:true})
   if(!codes.some(c=>c.text===expected))throw Error('Shipping scanner self-test failed')
  }
  const qr=["111111100010101111111", "100000101110101000001", "101110100010001011101", "101110101100101011101", "101110100101001011101", "100000101000101000001", "111111101010101111111", "000000000101100000000", "111110111000110101010", "100011000011010010100", "000111110000110100010", "011100011000100101100", "010101101100111000110", "000000001111010010110", "111111101100101101110", "100000100011100010111", "101110101110011101011", "101110101101010010100", "101110101100111101100", "100000101110100110100", "111111101000011101010"]
  const bars=Array(20).fill("00000000000000001101001000010011100110111011000101001110110010011101100100111011001001110110010100011000100111011001011101111011011001100110110011001101100110011011001100110010010001000111011011000111010110000000000000000")
  decode(qr,'TBA123456789012').then(()=>decode(bars,'1Z0000A00000000009')).then(()=>console.log('QR and Code 128 verified'))
 }
 pack('tesseract.js@6.0.1','ocr')
 pack('tesseract.js-core@6.0.0','core')
 pack('@tesseract.js-data/eng@1.0.0','eng')
 for(const [file,out] of [
   ['ocr/dist/tesseract.min.js','reader.js'],['ocr/dist/worker.min.js','worker.js'],
   ['core/tesseract-core-lstm.wasm.js','core.js'],['core/LICENSE','LICENSE.txt']
 ])copyFileSync(join(tmp,file),join(dest,out))
 writeFileSync(join(dest,'eng.traineddata'),gunzipSync(readFileSync(join(tmp,'eng/4.0.0_best_int/eng.traineddata.gz'))))
}finally{rmSync(tmp,{recursive:true,force:true})}
