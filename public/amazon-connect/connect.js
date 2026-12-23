'use strict'
;(async()=>{
 const el=id=>document.getElementById(id)
 const action=el('connect'),key='ks-amazon-receiving-v1'
 const show=(title,info,fine='')=>{
  el('title').textContent=title
  el('info').textContent=info
  el('fine').textContent=fine
  action.hidden=true
 }
 const failed=()=>show('Connection incomplete','Open your original invitation in a browser and complete all steps in the same tab within 10 minutes. If this continues, contact Keystone for help.','Please keep your Amazon password and verification codes private.')
 const send=async body=>{
  const r=await fetch('https://ojptsjbnslqzvlvexzai.supabase.co/functions/v1/keystone-amazon',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(30000)
  })
  if(!r.ok)throw Error()
  return r.json()
 }
 const follow=(data,proof)=>{
  const u=new URL(data.url)
  if(!['https://sellercentral.amazon.com','https://amazon.com','https://www.amazon.com'].includes(u.origin)||!u.pathname.startsWith('/apps/authorize/')||u.searchParams.get('state')!==data.state) throw Error()
  sessionStorage.setItem(key,JSON.stringify({state:data.state,proof}))
  location.replace(u.href)
 }
 try{
  if(window!==window.top)throw Error()
  const q=new URLSearchParams(location.search),invite=location.hash.slice(1)
  history.replaceState(null,'',location.pathname)
  if(q.has('error'))throw Error()
  if(q.has('amazon_callback_uri')||q.has('spapi_oauth_code')){
   const {state,proof}=JSON.parse(sessionStorage.getItem(key)||'{}'),seller=q.get('selling_partner_id')
   if(!state||!proof||!seller||(q.has('state')&&state!==q.get('state')))throw Error()
   show('Finishing your connection','Please leave this tab open.')
   if(q.has('amazon_callback_uri')){
    const result=await send({action:'continue',state,proof,seller,amazonState:q.get('amazon_state'),callback:q.get('amazon_callback_uri')})
    return follow(result,proof)
   }
   if(state!==q.get('state'))throw Error()
   const {ok}=await send({action:'finish',state,proof,seller,code:q.get('spapi_oauth_code')})
   if(!ok)throw Error()
   sessionStorage.removeItem(key)
   return show('Amazon connected','Keystone can now match your US FBA removal shipments to arriving boxes. You can close this tab.','You can revoke access in Seller Central under Manage Your Apps.')
  }
  if(!/^[0-9a-f]{64}$/.test(invite))return show('Invitation required','Open the private link Keystone emailed you to connect your Amazon seller account.')
  const {company}=await send({action:'identify',invite})
  if(!company)throw Error()
  el('who').textContent=company
  show('Connect Amazon to Keystone','Keystone Receiving uses US FBA removal reports to match arriving packages with tracking numbers, products and quantities shipped. Select the Amazon seller account for '+company+' and review the permissions in Seller Central.','This pilot uses Amazon Fulfillment access. Sign in only on Amazon. You can revoke access in Seller Central under Manage Your Apps.')
  action.hidden=false
  action.onclick=async()=>{
   action.disabled=true
   try{
    const proof=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('')
    follow(await send({action:'start',invite,proof}),proof)
   }catch{failed()}
  }
 }catch{failed()}
})()