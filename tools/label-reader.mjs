// Install only pinned browser assets in a temporary build directory. No lifecycle scripts.
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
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
 pack('tesseract.js@6.0.1','ocr')
 pack('tesseract.js-core@6.0.0','core')
 pack('@tesseract.js-data/eng@1.0.0','eng')
 for(const [file,out] of [
   ['ocr/dist/tesseract.min.js','reader.js'],['ocr/dist/worker.min.js','worker.js'],
   ['core/tesseract-core-lstm.wasm.js','core.js'],['core/LICENSE','LICENSE.txt']
 ])copyFileSync(join(tmp,file),join(dest,out))
 writeFileSync(join(dest,'eng.traineddata'),gunzipSync(readFileSync(join(tmp,'eng/4.0.0_best_int/eng.traineddata.gz'))))
}finally{rmSync(tmp,{recursive:true,force:true})}
