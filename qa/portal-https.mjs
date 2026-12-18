import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createServer,request as httpsRequest} from 'node:https'
import {request as httpRequest} from 'node:http'
import {randomUUID} from 'node:crypto'

const keys=JSON.parse(readFileSync('.local/ensayo-3fn/acceso.json'))
const admin='Basic '+Buffer.from('administrador:'+keys.administrador).toString('base64')
const base='http://localhost:5197/api/commercial'
async function internal(path,method='GET',body){
 const response=await fetch(base+path,{method,headers:{Authorization:admin,'Content-Type':'application/json'},body:JSON.stringify(body)})
 assert(response.ok,'API interna '+response.status)
 return response.json()
}
const state=await internal('/workspace')
const id='COT-TG-'+randomUUID()
const client='CLI-TG-'+randomUUID()
state.data.clients.push({id:client,name:'Cliente ficticio Telegram'})
state.data.quotes.push({id,clientId:client,title:'Ensayo HTTPS Telegram',pricingMode:'labor',status:'Cotizado',
 createdAt:new Date().toISOString(),tax:false,items:[{id:'qa',code:'QA',name:'Revisión de punto',unit:'Servicio',qty:1,price:30000,cost:17000,mode:'labor'}]})
await internal('/workspace','PUT',state)
const proposal=await internal('/proposals/'+id,'POST',{modalidad:'individual',canales:['telegram'],
 responsables:[{nombre:'Teléfono de ensayo',chat:'123456789',consentimiento:true}],vence:new Date(Date.now()+86400000).toISOString()})
assert.equal(proposal.entregas[0].resultados[0].estado,'simulado')
const bearer='Bearer '+new URL(proposal.entregas[0].url).hash.slice(1)

const cert=readFileSync('.local/portal-qa/cert.pem')
const key=readFileSync('.local/portal-qa/key.pem')
const proxy=createServer({cert,key},(req,res)=>{
 const upstream=httpRequest({host:'127.0.0.1',port:5180,path:req.url,method:req.method,headers:req.headers},incoming=>{
  res.writeHead(incoming.statusCode,incoming.headers)
  incoming.pipe(res)
 })
 upstream.on('error',()=>{res.statusCode=502;res.end()})
 req.pipe(upstream)
})
await new Promise((resolve,reject)=>proxy.once('error',reject).listen(0,'127.0.0.1',resolve))
try{
 function throughTls(path,method='GET',body,authorization=bearer){
  return new Promise((resolve,reject)=>{
   const req=httpsRequest({host:'127.0.0.1',port:proxy.address().port,path,method,ca:cert,
    headers:{Authorization:authorization,'Content-Type':'application/json'}},res=>{
     let data=''
     res.setEncoding('utf8').on('data',chunk=>data+=chunk).on('end',()=>resolve({status:res.statusCode,data}))
   })
   req.once('error',reject)
   req.end(JSON.stringify(body))
  })
 }
 const page=await throughTls('/propuesta')
 assert.equal(page.status,200)
 const js=page.data.match(/src="(\/assets\/[^"]+\.js)"/)?.[1]
 assert(js)
 assert.equal((await throughTls(js)).status,200)
 for(const path of ['/','/api/local/start','/api/commercial/workspace','/api/proposal-hooks/whatsapp','/api/commercial/%77orkspace']){
  assert.equal((await throughTls(path,'GET',undefined,admin)).status,404,path)
 }
 assert.equal((await throughTls('/api/proposal-review','GET',undefined,'Bearer inválido')).status,404)
 const read=await throughTls('/api/proposal-review')
 assert.equal(read.status,200)
 assert.equal(JSON.parse(read.data).total,30000)
 assert(!read.data.includes('17000'))
 assert.equal((await throughTls('/api/proposal-review/pdf')).status,200)
 const decision=await throughTls('/api/proposal-review','POST',{decision:'aceptar',confirmar:true})
 assert.equal(decision.status,200)
 assert.equal(JSON.parse(decision.data).estado,'aprobado')
 console.log('HTTPS local: portal, recursos, PDF y aprobación correctos. Rutas internas bloqueadas. Telegram simulado.')
}finally{proxy.close()}
