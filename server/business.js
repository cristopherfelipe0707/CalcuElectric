import {createHash,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto'
import {calculateTotals} from '../frontend/src/services/pricing.js'
import {defaultRules} from '../frontend/src/services/commercial.js'

import {poolValidation,toRecord} from './commercial-data.js'

// Cifrado y comparacion segura de claves con scrypt
export function hashPassword(password,salt=randomBytes(16).toString('hex')){
 return salt+'.'+scryptSync(password,salt,32).toString('hex')
}
export function matches(password,stored){
 return timingSafeEqual(Buffer.from(hashPassword(password,stored.split('.')[0])),Buffer.from(stored))
}
// Ejecuta el esquema inicial y crea los usuarios por defecto si no existen
export async function migrate(c,sql,credentials){
 for(const statement of sql.split(';'))if(statement.trim())await c.query(statement)
 for(const [role,pass] of credentials){
  await c.execute('INSERT IGNORE INTO usuarios(login,rol,nombre,clave_hash) VALUES (?,?,?,?)',[role,role,role,hashPassword(pass)])
 }
}
const fail=(message,status=422)=>{throw Object.assign(Error(message),{status})}
const empty=v=>v===''||v==null?null:v
const clean=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!=null))
const key=(a,b)=>JSON.stringify([a,b])
// SQL identifiers are fixed by the mappings below. All values use placeholders.
// Helper generico para insertar o actualizar filas en bloque dentro de MySQL
async function save(c,table,fields,rows,immutable=false){
 if(!rows.length)return
 const names=fields.split(' ')
 const update=names.slice(1).map(k=>k+'=incoming.'+k).join(',')
 const suffix=immutable||!update?'': ' AS incoming ON DUPLICATE KEY UPDATE '+update
 const chunks=rows.map(row=>row.map(v=>v??null))
 for(let i=0;i<chunks.length;i+=200){
  const batch=chunks.slice(i,i+200)
  const marks=batch.map(row=>'('+row.map(()=>'?').join(',')+')').join(',')
  await c.execute('INSERT '+(!update?'IGNORE ':'')+'INTO '+table+' ('+names.join(',')+') VALUES '+marks+suffix,batch.flat())
 }
}
async function catalog(c,d){
 const categories=async(table,list)=>save(c,table,'nombre',[...new Set(list.map(i=>i.category).filter(Boolean))].map(v=>[v]))
 await categories('categorias_servicios',d.services)
 await categories('categorias_materiales',d.materials)
 await save(c,'servicios','codigo nombre categoria unidad mano_obra con_materiales activo',d.services.map(s=>[s.code,s.name,empty(s.category),s.unit,s.labor,s.withMaterials,s.active??true]))
 await save(c,'materiales','codigo nombre categoria unidad precio stock seccion',d.materials.map(m=>[m.code,m.name,empty(m.category),m.unit,m.price,m.stock,m.sectionMM2]))
 const refs=d.materials.filter(m=>m.source&&m.referenceDate).map(m=>({...m,hash:createHash('sha256').update(m.source).digest('hex')}))
 await save(c,'fuentes','id proveedor enlace',refs.map(m=>[m.hash,m.supplier,m.source]))
 await save(c,'referencias_precios','material fuente fecha precio incluye_iva',refs.map(m=>[m.code,m.hash,m.referenceDate,m.price,m.vatIncluded]))
 await save(c,'reglas','codigo etiqueta coincidencia habilitada posicion',(d.commercialRules??defaultRules).map((r,i)=>[r.id,r.label,r.match,r.enabled,i]))
}
// Carga todo el espacio de trabajo del usuario (preferencias, clientes, catalogo, presupuestos, obras y gastos)
export async function readState(c,user,admin){
 const rows=async(sql,args=[])=>(await c.execute(sql,args))[0]
 const all=async(table,order='id')=>rows('SELECT * FROM '+table+' ORDER BY '+order)
 const own=async(table,order='id')=>rows('SELECT * FROM '+table+' WHERE (? OR propietario=?) ORDER BY '+order,[admin,user])
 const [pref]=await rows('SELECT * FROM preferencias WHERE usuario=?',[user])
 const services=(await all('servicios','codigo')).map(s=>({code:s.codigo,name:s.nombre,unit:s.unidad,category:s.categoria,labor:s.mano_obra,withMaterials:s.con_materiales,active:!!s.activo}))
 const refs=new Map((await rows('SELECT * FROM referencias_precios r JOIN fuentes f ON f.id=r.fuente ORDER BY fecha')).map(r=>[r.material,r]))
 const materials=(await all('materiales','codigo')).map(m=>{
  const r=refs.get(m.codigo)
  return {...clean({code:m.codigo,name:m.nombre,unit:m.unidad,category:m.categoria,price:m.precio,sectionMM2:m.seccion,source:r?.enlace,supplier:r?.proveedor,referenceDate:r?.fecha,vatIncluded:r?!!r.incluye_iva:null}),stock:m.stock}
 })
 const clients=(await own('clientes')).map(x=>clean({id:x.id,name:x.nombre,rut:x.rut,address:x.direccion,phone:x.telefono,email:x.correo,commune:x.comuna}))
 const managed=new Set((await rows("SELECT propuesta,origen FROM versiones_propuesta WHERE estado NOT IN ('cancelado','reemplazado','orden')"))
  .flatMap(v=>[v.propuesta,v.origen]))
 const quotes=[],lines=new Map(),documents=new Map()
 let draft
 for(const q of await own('presupuestos','creado DESC,id DESC')){
  if(q.borrador&&q.propietario!==user)continue
  const obj={clientId:q.cliente??'',title:q.titulo??'',notes:q.notas??'',validity:String(q.vigencia??15),pricingMode:q.modalidad??'',discount:q.descuento??0,tax:!!q.aplicar_iva,items:[]}
  documents.set(q.id,obj)
  if(q.borrador)draft={quote:obj,tab:pref?.pestaña??'services',step:pref?.paso??1}
  else quotes.push(Object.assign(obj,{id:q.id,status:q.estado,createdAt:q.creado,aprobacionDigital:managed.has(q.id)}))
 }
 const children=table=>rows('SELECT d.* FROM '+table+' d JOIN presupuestos p ON p.id=d.presupuesto WHERE (? OR p.propietario=?)'+(table==='conceptos_incluidos'?'':' ORDER BY d.posicion'),[admin,user])
 for(const r of await children('detalle_presupuestos')){
  const q=documents.get(r.presupuesto)
  if(!q)continue
  const line=clean({id:r.linea,code:r.codigo,name:r.descripcion,unit:r.unidad,qty:r.cantidad,price:r.precio,cost:r.costo,mode:r.modalidad,isMaterial:!!r.material,laborRate:r.tarifa,commercialPrice:r.precio_aplicado,baseCircuit:!!r.circuito_base,circuits:r.circuitos,parentRoute:r.tramo,routeMeters:r.metros,pipeDiameter:r.diametro,cableKind:r.cable,cableLines:r.conductores,conductorSection:r.seccion,pipeSpec:r.tubo?{name:r.tubo,length:r.largo,price:r.precio_tubo}:null,parts:r.detallado?[]:null})
  lines.set(key(r.presupuesto,r.linea),line)
  q.items.push(line)
 }
 for(const r of await children('insumos_punto'))lines.get(key(r.presupuesto,r.linea))?.parts.push({code:r.material,name:r.descripcion,unit:r.unidad,qty:r.cantidad,price:r.precio})
 for(const r of await children('conceptos_incluidos')){
  const i=lines.get(key(r.presupuesto,r.linea))
  if(i)(i.includedCosts??=[]).push(r.concepto)
 }
 for(const q of quotes){
  const t=calculateTotals(q.items,q.discount,q.tax ? 0.19 : 0)
  Object.assign(q,t,{tax:q.tax?t.tax:0,materialCost:q.items.reduce((sum,i)=>sum+(i.cost||0)*i.qty,0)})
 }
 const payments=new Map((await all('cobros','trabajo')).map(r=>[r.trabajo,r.recibido]))
 const jobs=(await own('trabajos','id DESC')).map(j=>{
  const q=documents.get(j.presupuesto)
  if(q)q.jobId=j.id
  return clean({id:j.id,quoteId:j.presupuesto,clientId:q?.clientId??j.cliente_directo,name:j.nombre,category:j.categoria,status:j.estado,technician:j.responsable,date:j.fecha,received:payments.get(j.id),estimatedNet:q?.net,estimatedTotal:q?.total,materialCost:q?.materialCost})
 })
 const jobMap=new Map(jobs.map(j=>[j.id,j]))
 for(const r of await rows('SELECT a.* FROM commercial_actual a JOIN trabajos t ON a.job_id=t.id WHERE (? OR t.propietario=?)',[admin,user])){
   const j=jobMap.get(r.job_id)
   if(j&&lines.has(key(j.quoteId,r.line_id)))(j.actualCosts??={})[r.line_id]={...toRecord(r),hours:r.hours,hourly:r.hourly_rate,materials:r.material_cost,transport:r.transport_cost,extras:r.other_cost}
 }
 const expenses=(await own('gastos','fecha DESC')).map(e=>clean({id:e.id,description:e.descripcion,jobId:e.trabajo,date:e.fecha,category:e.categoria,amount:e.monto}))
 const hours=(await all('horas_trabajadas')).filter(h=>jobMap.has(h.trabajo)).map(h=>({id:h.id,jobId:h.trabajo,date:h.fecha,hours:h.horas,hourly:h.tarifa}))
 const commercialRules=(await all('reglas','posicion')).map(r=>({id:r.codigo,label:r.etiqueta,match:r.coincidencia,enabled:!!r.habilitada}))
 return {data:{clients,services,materials,quotes,jobs,expenses,hours,commercialRules},draft,settings:pref?{simple:!!pref.sencillo,large:!!pref.grande,dark:!!pref.oscuro}:undefined}
}

// Guarda un presupuesto completo con sus partidas, insumos de punto y conceptos incluidos
async function document(c,q,id,owner,draft,d){
 await save(c,'presupuestos','id propietario cliente titulo creado estado modalidad descuento aplicar_iva notas vigencia borrador',[[id,owner,empty(q.clientId),q.title,q.createdAt,q.status,q.pricingMode,q.discount??0,!!q.tax,q.notes,q.validity??15,draft]],true)
 const details=[],parts=[],included=[]
 const services=new Set(d.services.map(s=>s.code)),materials=new Set(d.materials.map(m=>m.code))
 for(const [pos,i] of q.items.entries()){
  if(!draft&&(!(i.qty>0)||!(i.price>=0)))fail('Cantidad o precio inválido')
  details.push([id,i.id,pos,i.code,i.name,i.unit,i.qty,i.price,i.cost,i.mode,!!i.isMaterial,i.laborRate,i.commercialPrice,!!i.baseCircuit,i.circuits,i.parentRoute,empty(i.routeMeters),i.pipeDiameter,i.cableKind,i.cableLines,i.conductorSection,i.pipeSpec?.name,i.pipeSpec?.length,i.pipeSpec?.price,!!i.parts,services.has(i.code)?i.code:null,materials.has(i.code)?i.code:null])
  for(const [n,p] of (i.parts??[]).entries())parts.push([id,i.id,p.code,n,p.name,p.unit,p.qty,p.price])
  for(const concept of i.includedCosts??[])included.push([id,i.id,concept])
 }
 await save(c,'detalle_presupuestos','presupuesto linea posicion codigo descripcion unidad cantidad precio costo modalidad material tarifa precio_aplicado circuito_base circuitos tramo metros diametro cable conductores seccion tubo largo precio_tubo detallado servicio_id material_id',details,true)
 await save(c,'insumos_punto','presupuesto linea material posicion descripcion unidad cantidad precio',parts,true)
 await save(c,'conceptos_incluidos','presupuesto linea concepto',included,true)
}
// Sincroniza en transaccion los cambios del frontend hacia las tablas normalizadas de MySQL
async function write(c,body,user,admin,importing){
 const {data:d,draft,settings:s}=body
 if(!d||!s||!['clients','materials','services','quotes','jobs','expenses','hours'].every(k=>Array.isArray(d[k])))fail('Formato de datos incompleto')
 if(importing&&!admin)fail('La importación requiere administrador',403)
 if(admin)await catalog(c,d)
 const allowed=async(table)=>{
  const [rows]=await c.execute('SELECT id,propietario FROM '+table)
  return new Map(rows.map(r=>[r.id,r.propietario]))
 }
 const owners=await allowed('clientes'),quotes=await allowed('presupuestos'),jobs=await allowed('trabajos'),expenses=await allowed('gastos')
 const check=(map,id)=>{
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]+$/.test(id)||(!admin&&map.has(id)&&map.get(id)!==user))fail('Registro de otro usuario',403)
  if(!map.has(id)&&Array.from(map.keys()).some(other=>other.toLowerCase()===id.toLowerCase()))fail('Identificador en conflicto',409)
  return map.get(id)??user
 }
 const clients=[]
 for(const x of d.clients){
  const owner=check(owners,x.id)
  clients.push([x.id,owner,x.name,x.rut,x.phone,x.email,x.commune,x.address])
  owners.set(x.id,owner)
 }
 await save(c,'clientes','id propietario nombre rut telefono correo comuna direccion',clients)
 for(const q of d.quotes){
  if(q.id.startsWith('draft:'))fail('Identificador reservado')
  check(quotes,q.id)
  if(q.clientId)check(owners,q.clientId)
  if(!quotes.has(q.id))await document(c,q,q.id,user,false,d)
  else {
   const [[controlled]]=await c.execute(`SELECT p.estado,(SELECT COUNT(*) FROM versiones_propuesta v
    WHERE (v.propuesta=p.id OR v.origen=p.id) AND v.estado NOT IN ('cancelado','reemplazado','orden')) AS digital
    FROM presupuestos p WHERE p.id=?`,[q.id])
   if(controlled.digital && q.status!==controlled.estado)fail('Gestiona la aprobación desde la propuesta digital.',409)
   await c.execute('UPDATE presupuestos SET estado=? WHERE id=?',[q.status,q.id])
  }
  quotes.set(q.id,quotes.get(q.id)??user)
 }
 const draftId='draft:'+user
 await c.execute('DELETE FROM presupuestos WHERE id=? AND borrador=1 AND propietario=?',[draftId,user])
 if(draft?.quote){
   if(draft.quote.clientId)check(owners,draft.quote.clientId)
   await document(c,draft.quote,draftId,user,true,d)
 }
 await save(c,'preferencias','usuario sencillo grande oscuro paso pestaña',[[user,s.simple,s.large,s.dark,draft?.step??1,draft?.tab??'services']])
 await save(c,'commercial_job','job_id',d.jobs.map(j=>[j.id]))
 for(const j of d.jobs){
  const currentOwner=check(jobs,j.id)
  const owner=jobs.has(j.id)?currentOwner:(quotes.get(j.quoteId)??currentOwner)
  if(j.quoteId)check(quotes,j.quoteId)
  if(j.quoteId&&!jobs.has(j.id)){
   const [[controlled]]=await c.execute('SELECT id FROM versiones_propuesta WHERE (propuesta=? OR origen=?) AND estado NOT IN (\'reemplazado\',\'cancelado\') LIMIT 1',[j.quoteId,j.quoteId])
   if(controlled)fail('Crea la orden desde la propuesta digital.',409)
  }
  if(j.clientId)check(owners,j.clientId)
  if(jobs.has(j.id))await c.execute('UPDATE trabajos SET estado=?, responsable=?, fecha=? WHERE id=?',[j.status,j.technician??'',empty(j.date),j.id])
  else await save(c,'trabajos','id propietario presupuesto cliente_directo nombre categoria estado responsable fecha',[[j.id,owner,j.quoteId,j.quoteId?null:j.clientId,j.name,j.category,j.status,j.technician,empty(j.date)]],true)
  jobs.set(j.id,owner)
  if(empty(j.received)!=null)await save(c,'cobros','trabajo recibido',[[j.id,j.received]])
  else await c.execute('DELETE FROM cobros WHERE trabajo=?',[j.id])
  if(importing)for(const r of Object.values(j.actualCosts??{})){
   const values=poolValidation(r)
   if(!values||r.jobId!==j.id)fail('Costo antiguo inválido. Se mantiene el respaldo.')
   const [existing]=await c.execute('SELECT job_id FROM commercial_actual WHERE job_id=? AND line_id=?',[j.id,r.lineId])
   if(!existing.length)await c.execute('INSERT INTO commercial_actual (job_id,line_id,service_code,mode,unit,closed_on,quantity,installation,pipe,difficulty,points,circuits,meters,material_cost,hours,hourly_rate,transport_cost,other_cost) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',values)
  }
 }
 await save(c,'categorias_gastos','nombre',d.expenses.filter(e=>e.category).map(e=>[e.category]))
 await save(c,'gastos','id propietario trabajo descripcion fecha categoria monto',d.expenses.map(e=>{
  if(e.jobId)check(jobs,e.jobId)
  return [e.id,check(expenses,e.id),empty(e.jobId),e.description,e.date,empty(e.category),e.amount]
 }))
 const hours=await c.execute('SELECT id,trabajo FROM horas_trabajadas')
 const known=new Map(hours[0].map(h=>[h.id,h.trabajo]))
 await save(c,'horas_trabajadas','id trabajo fecha horas tarifa',d.hours.map(h=>{
  check(jobs,h.jobId)
  if(known.has(h.id)&&known.get(h.id)!==h.jobId)fail('Registro de horas incompatible')
  return [h.id,h.jobId,h.date,h.hours,h.hourly]
 }))
}
// Endpoints REST del estado comercial (lectura, guardado e importacion)
export function businessRoutes(app,pool){
 const path='/api/commercial/workspace'
 app.all(path,async(req,res,next)=>{
  const c=await pool.getConnection()
  try{
   await c.beginTransaction()
   const [[v]]=await c.query('SELECT revision FROM control_version WHERE id=1 FOR UPDATE')
   const admin=req.role==='administrador',user=req.user
   let revision=v.revision
   if(req.method==='GET'){
    const state=await readState(c,user,admin)
    await c.commit()
    return res.set('Cache-Control','no-store').json({...state,revision,admin,user})
   }
   if(req.method!=='PUT')fail('Método inválido',405)
   if(req.body?.revision!==revision)fail('Hay cambios guardados desde otra ventana. Recarga antes de continuar.',409)
   const importing=revision===0
   if(importing&&!req.body?.data?.services?.length)fail('Se requiere catálogo inicial')
   await write(c,req.body,user,admin,importing)
   await c.query('UPDATE control_version SET revision=revision+1 WHERE id=1')
   await c.commit()
   res.json({revision:revision+1})
  }catch(e){
   await c.rollback()
   if(e.code==='ER_NO_REFERENCED_ROW_2')return res.status(422).json({error:'Falta el cliente, trabajo o material asociado. No se aplicaron cambios.'})
   if(e.status)return res.status(e.status).json({error:e.message})
   next(e)
  }finally{c.release()}
 })
}



