import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {approvalStatus,newToken,tokenHash,effectiveStatus} from '../server/approval-rules.js'

assert.equal(approvalStatus('individual',null,['aceptar']),'aprobado')
assert.equal(approvalStatus('unanime',null,['aceptar',null]),'parcial')
assert.equal(approvalStatus('minimo',2,['aceptar',null,'aceptar']),'aprobado')
assert.equal(approvalStatus('secuencial',null,['aceptar','rechazar']),'rechazado')
assert.equal(effectiveStatus({estado:'pendiente',vence:'2000-01-01 12:00:00'}),'vencido')
const generated=newToken()
assert.match(generated.token,/^[\w-]{43}$/)
assert.equal(tokenHash(generated.token),generated.hash)
assert.notEqual(generated.token,newToken().token)
console.log('A01 · Reglas, token y fecha correctos')

const dir='.local/ensayo-3fn/'
const keys=JSON.parse(readFileSync(dir+'acceso.json'))
const base='http://localhost:5197'
const admin='Basic '+Buffer.from('administrador:'+keys.administrador).toString('base64')
const tech='Basic '+Buffer.from('tecnico:'+keys.tecnico).toString('base64')
const commercial='/api/commercial'
const path=commercial+'/proposals'
const review='/api/proposal-review'
async function call(url,expected,auth=admin,body) {
 const r=await fetch(base+url,{headers:{'Content-Type':'application/json',Authorization:auth},method:body?'POST':'GET',body:body&&JSON.stringify(body)})
 assert.equal(r.status,expected,await r.clone().text())
 if(r.headers.get('content-type')?.includes('json')) return r.json()
 return r
}
const tag=randomUUID().slice(0,8)
const client='CLI-AP-'+tag
const ids=['COT-AP-'+tag,'COT-REV-'+tag,'COT-NEW-'+tag,'COT-UI-'+tag,'COT-REM-'+tag]
const ws=await call(commercial+'/workspace',200)
ws.data.clients.push({id:client,name:'Empresa Comercial de Demostración'})
for(const [i,id] of ids.entries()){
 ws.data.quotes.push({id,clientId:client,title:'Instalación eléctrica comercial EMT',pricingMode:'labor',
  createdAt:new Date().toISOString(), status:'Cotizado',notes:'Ensayo ficticio',tax:false,
  items:[{id:'prueba-'+i,code:'DEMO-EMT',name:'Instalación eléctrica comercial EMT',unit:'Servicio',qty:1,price:i===2?2550000:2450000,cost:780000,mode:'labor'}]})
}
const saved=await fetch(base+commercial+'/workspace',{method:'PUT',headers:{Authorization:admin,'Content-Type':'application/json'},body:JSON.stringify(ws)})
assert.equal(saved.status,200,await saved.text())
const people=['Administrador','Encargado de mantenimiento','Gerente de finanzas'].map((nombre,i)=>({
 nombre,email:'ficticio'+i+'@example.invalid',consentimiento:true
}))
const form={modalidad:'unanime',canales:['enlace','email','telegram'],responsables:people,
 vence:new Date(Date.now()+86400000).toISOString(),pdf:true}
const first=await call(path+'/'+ids[0],201,admin,form)
const use=(p,n)=>'Bearer '+p.entregas[n].url.split('#')[1]
const decide=(p,n,decision='aceptar',status=200)=>call(review,status,use(p,n),{decision,confirmar:true,observaciones:'Prueba automatizada'})
assert.equal(first.version.total,2450000)
assert(first.entregas.every(r=>r.resultados.find(x=>x.canal==='email').estado==='simulado'))
assert(first.entregas.every(r=>r.resultados.find(x=>x.canal==='telegram').estado==='error'))
await call(path+'/'+ids[0],404,tech)
await call(review,404,'Bearer '+newToken().token)
const before=await call(review,200,use(first,0))
assert.equal(before.estado,'pendiente')
assert.equal(before.decision,null)
assert(!JSON.stringify(before).match(/780000|laborRate|actualCosts|costo|token_hash|example\.invalid/))
const pdf=await call(review+'/pdf',200,use(first,0))
assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,4).toString(),'%PDF')
await call(review,422,use(first,0),{decision:'aceptar',confirmar:false})
console.log('A02 · Correo simulado con PDF, fallo Telegram aislado, permisos y campos públicos')
const attempt=await decide(first,0)
const both=await Promise.all([decide(first,0),decide(first,1)])
assert.equal(both[0].decision.operacion,attempt.decision.operacion)
assert.equal(both[1].estado,'parcial')
assert.equal(both[1].aprobaciones,2)
const order=path+'/version/'+first.version.id+'/order'
const orderData={tecnico:'Técnico ficticio',fecha:new Date().toISOString().slice(0,10)}
await call(order,409,admin,orderData)
assert.equal((await decide(first,2)).estado,'aprobado')
await call(order,403,tech,orderData)
const [a,b]=await Promise.all([call(order,200,admin,orderData),call(order,200,admin,orderData)])
assert.equal(a.trabajo,b.trabajo)
const final=await call(commercial+'/workspace',200)
assert.equal(final.data.jobs.filter(j=>j.id===a.trabajo).length,1)
console.log('A03 · Unanimidad 2/3 y 3/3, concurrencia e idempotencia de decisión y orden')
const second=await call(path+'/'+ids[1],201,admin,{...form,canales:['enlace']})
assert.equal((await decide(second,0,'cambios')).estado,'cambios')
await decide(second,1,'aceptar',409)
const third=await call(path+'/'+ids[1],201,admin,{...form,canales:['enlace'],origen:ids[2],anterior:second.version.id,
 modalidad:'secuencial'})
assert.equal(third.version.numero,2)
assert.equal(third.version.total,2550000)
await call(review,410,use(second,0))
await decide(third,1,'aceptar',409)
const link=path+'/version/'+third.version.id+'/link/'+third.entregas[0].id
await call(link,200,admin,{revocar:true})
await call(review,404,use(third,0))
const renewed=await call(link,200,admin,{})
const changed={entregas:[renewed,...third.entregas.slice(1)]}
assert.equal((await decide(changed,0)).estado,'parcial')
await decide(changed,1)
assert.equal((await decide(changed,2)).estado,'aprobado')
const history=await call(path+'/'+ids[1],200)
assert.equal(history.versiones[1].estado,'reemplazado')
assert.equal(history.versiones[1].responsables[0].decision,'cambios')
assert(history.versiones[0].eventos.length>0)
console.log('A04 · Cambios, versión 2, enlace anterior inválido, revocación, secuencia, trazabilidad')
const planned=await call(path+'/'+ids[4],201,admin,{...form,modalidad:'individual',responsables:[people[0]],
 canales:['email'],recordatorios:true,horasDespues:1,horasAntes:1,vence:new Date(Date.now()+2*86400000).toISOString()})
const db=await (await import('mysql2/promise')).createConnection({host:'127.0.0.1',port:33319,user:'calc_app',password:keys.db,
 database:'calcuelectric',serverPublicKey:readFileSync(dir+'mysql/public_key.pem','utf8'),dateStrings:true})
try {
 const {processReminders}=await import('../server/proposal-reminders.js')
 process.env.CALC_PRUEBA='1'
 process.env.LOCAL_LAUNCH=keys.launch
 const person=planned.entregas[0].id
 const [[count]]=await db.execute('SELECT COUNT(*) n FROM recordatorios_propuesta WHERE responsable=?',[person])
 assert.equal(count.n,2)
 await db.execute("UPDATE recordatorios_propuesta SET ejecutar=UTC_TIMESTAMP(3) WHERE responsable=? AND regla='sin_respuesta'",[person])
 await Promise.all([processReminders(db),processReminders(db)])
 let [[observed]]=await db.execute("SELECT COUNT(*) n FROM eventos_propuesta WHERE responsable=? AND tipo='recordatorio_simulado'",[person])
 assert.equal(observed.n,1)
 await decide(planned,0)
 await db.execute("UPDATE recordatorios_propuesta SET ejecutar=UTC_TIMESTAMP(3) WHERE responsable=? AND regla='vence_pronto'",[person])
 await processReminders(db)
 ;[[observed]]=await db.execute("SELECT estado FROM recordatorios_propuesta WHERE responsable=? AND regla='vence_pronto'",[person])
 assert.equal(observed.estado,'omitido')
 console.log('A05 · Recordatorio simulado una sola vez y omisión después de aceptar')
} finally {await db.end()}
console.log(JSON.stringify({ids,versiones:[first.version.id,second.version.id,third.version.id],orden:a.trabajo}))
