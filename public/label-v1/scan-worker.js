// Keep full camera frames off the network and decoding off the UI thread.
importScripts('./codes.js')
ZXingWASM.prepareZXingModule({overrides:{locateFile:file=>new URL(file,self.location.href).href}})
self.onmessage=async({data:{id,frame,photo}})=>{
 try{
  const codes=await ZXingWASM.readBarcodes(frame,{
   tryHarder:photo,tryRotate:true,tryInvert:photo,maxNumberOfSymbols:10
  })
  self.postMessage({id,values:codes.map(c=>c.text)})
 }catch{self.postMessage({id,values:[],error:true})}
}
