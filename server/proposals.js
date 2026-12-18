import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto'
import {calculateTotals} from '../frontend/src/services/pricing.js'
import {approvalStatus, effectiveStatus, newToken, openStatus, tokenHash} from './approval-rules.js'
import {deliveryMode, proposalPdf, sendProposal} from './proposal-delivery.js'
import {scheduleReminders,startReminders} from './proposal-reminders.js'

const fail = (status,message) => { throw Object.assign(new Error(message),{status}) }
const query = async (db,sql,args=[]) => (await db.execute(sql,args))[0]
const one = async (...args) => (await query(...args))[0]
const clean = (value,max) => typeof value === 'string' ? value.trim().slice(0,max) : ''
const event = (db,id,type,req,person=null) => query(db,
 'INSERT INTO eventos_propuesta (version_id,tipo,actor,responsable) VALUES (?,?,?,?)',
 [id,type,req.user ?? null,person])
const utc = date => date.toISOString().slice(0,23).replace('T',' ')
const privateFields = 'id, propuesta, numero, empresa, contacto_empresa, cliente, titulo, condiciones, plazo, subtotal, descuento, iva, total, vence, emitida, modalidad, minimo, estado'

// Ejecuta operaciones de propuestas dentro de una transaccion con rollback automatico
export async function transaction(pool, callback) {
 const db = await pool.getConnection()
 try {
  await db.beginTransaction()
  const result = await callback(db)
  await db.commit()
  return result
 } catch(error) {
  await db.rollback()
  throw error
 } finally {db.release()}
}
// Limitador de peticiones por IP para proteger webhooks y login
export function throttle(limit, period) {
 const windows = new Map()
 const timer = setInterval(() => {
  for(const [key,value] of windows) if(value.until <= Date.now()) windows.delete(key)
 },period)
 timer.unref()
 return (req,res,next) => {
  const key = req.ip
  let item = windows.get(key)
  if(!item || item.until <= Date.now()) {
   if(windows.size >= 10000 && !item) return res.sendStatus(429)
   windows.set(key,item={hits:0,until:Date.now()+period})
  }
  if(++item.hits > limit) return res.sendStatus(429)
  next()
 }
}
// Consultas auxiliares para leer presupuestos, versiones y responsables con sus partidas
async function quote(db,id,req) {
 const result = await one(db,
  'SELECT p.*,c.nombre AS cliente_nombre FROM presupuestos p LEFT JOIN clientes c ON c.id=p.cliente WHERE p.id=? AND p.borrador=0 AND (p.propietario=? OR ?)',
  [id,req.user,req.role==='administrador'])
 if(!result) fail(404,'Presupuesto no disponible.')
 return result
}
async function version(db,id,lock=false) {
 const row = await one(db,'SELECT '+privateFields+' FROM versiones_propuesta WHERE id=?'+(lock?' FOR UPDATE':''),[id])
 if(!row) fail(404,'Versión no disponible.')
 row.estado = effectiveStatus(row)
 return row
}
async function document(db,row) {
 const partidas = await query(db,'SELECT descripcion,unidad,cantidad,precio FROM partidas_version WHERE version_id=? ORDER BY posicion',[row.id])
 return {...row,partidas}
}
async function people(db,id) {
 return query(db,`SELECT r.id,r.nombre,r.posicion,r.revocado,d.decision,d.fecha,d.observaciones,d.operacion
  FROM responsables_propuesta r LEFT JOIN decisiones_propuesta d ON d.responsable=r.id
  WHERE r.version_id=? ORDER BY r.posicion`,[id])
}
function publicOrigin(req) {
 const configured = process.env.CALC_PRUEBA === '1' ? '' : process.env.PROPOSAL_PUBLIC_URL
 if(configured) {
  const url = new URL(configured)
  if(url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) fail(422,'Configura un origen HTTPS válido.')
  return url.origin
 }
 return 'http://localhost:'+Number(process.env.PORT || 4173)
}
const reviewUrl = (origin,token) => origin+'/propuesta#'+token
const decisions = ['aceptar','rechazar','cambios']
const channelsAllowed = ['enlace','email','whatsapp','whatsapp_cloud','telegram']
// Envia la propuesta por el canal elegido (correo, Telegram o WhatsApp) y registra el envio
async function dispatch(pool,channel,person,row,url,message,attach,req) {
 const attempt=await query(pool,"INSERT INTO envios_propuesta (responsable,canal,estado) VALUES (?,?,'solicitado')",[person.id,channel])
 let outcome
 try {outcome=await sendProposal(channel,person,row,url,message,attach)}
 catch {outcome={estado:'error'}}
 await transaction(pool,async db=>{
  await db.execute('UPDATE envios_propuesta SET estado=?,referencia=? WHERE id=?',
   [outcome.estado,outcome.referencia ?? null,attempt.insertId])
  await event(db,row.id,'envio_'+outcome.estado,req,person.id)
 })
 return {canal:channel,estado:outcome.estado,enlace:outcome.enlace}
}
// Valida y arma los datos de entrada al crear o reenviar una propuesta
function input(body) {
 const {modalidad, mínimos, responsables, canales, vence} = body ?? {}
 const date = new Date(vence)
 if(!['individual','unanime','minimo','secuencial'].includes(modalidad) || !Array.isArray(responsables) ||
  !responsables.length || responsables.length>10 || (modalidad==='individual' && responsables.length!==1) ||
  !Number.isFinite(+date) || +date<=Date.now() || +date>Date.now()+366*86400000) fail(422,'Revisa responsables, modalidad y vencimiento.')
 const minimum = modalidad==='minimo' ? Number(mínimos) : null
 if(minimum!==null && (!Number.isInteger(minimum)||minimum<1||minimum>responsables.length)) fail(422,'Cantidad mínima inválida.')
 if(!Array.isArray(canales) || !canales.length || canales.some(c=>!channelsAllowed.includes(c))) fail(422,'Elige canales válidos.')
 const persons = responsables.map(raw => {
  const p = {nombre:clean(raw?.nombre,180),email:clean(raw?.email,254),telefono:clean(raw?.telefono,16),
   chat:clean(raw?.chat,25),consentimiento:raw?.consentimiento===true}
  if(!p.nombre || (p.email&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(p.email)) ||
   (p.telefono&&!/^\+[1-9]\d{7,14}$/.test(p.telefono)) || (p.chat&&!/^\d{1,20}$/.test(p.chat))) fail(422,'Revisa los datos de los destinatarios.')
  return p
 })
 for(const field of ['email','telefono','chat']) {
  const values=persons.map(p=>p[field].toLowerCase()).filter(Boolean)
  if(new Set(values).size!==values.length) fail(422,'Usa destinos distintos para cada responsable.')
 }
 return {persons,channels:[...new Set(canales)],minimum,expires:utc(date),modalidad}
}
function pdfResponse(res,buffer) {
 res.type('application/pdf').attachment('propuesta.pdf').send(buffer)
}
// Rutas de propuestas: webhooks, panel interno, portal publico de clientes y decisiones
export function proposalRoutes(app,pool) {
 startReminders(pool)
 const prefix='/api/commercial/proposals'
 const portal='/api/proposal-review'
 app.use([prefix,portal],(_req,res,next)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'})
  next()
 })
 app.use(portal,throttle(90,60000))
 const hook='/api/proposal-hooks/whatsapp'
 app.get(hook,throttle(30,60000),(req,res)=>{
  const secret=process.env.PROPOSAL_WA_VERIFY
  if(!secret||req.query['hub.mode']!=='subscribe'||req.query['hub.verify_token']!==secret)return res.sendStatus(403)
  res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''))
 })
 app.post(hook,throttle(120,60000),async(req,res)=>{
  const key=process.env.PROPOSAL_WA_SECRET
  const signature=req.get('x-hub-signature-256')?.match(/^sha256=([0-9a-f]{64})$/)?.[1]
  if(!key||!signature||!req.rawHook||!timingSafeEqual(Buffer.from(signature,'hex'),createHmac('sha256',key).update(req.rawHook).digest()))return res.sendStatus(403)
  const transitions={sent:['enviado',['solicitado']],delivered:['entregado',['enviado']],read:['leido',['enviado','entregado']],
   failed:['error',['solicitado','enviado']]}
  for(const entry of req.body?.entry ?? [])for(const change of entry.changes ?? [])for(const s of change.value?.statuses ?? []){
   if(!Object.hasOwn(transitions,s.status)||typeof s.id!=='string')continue
   const [status,previous]=transitions[s.status]
   await pool.query("UPDATE envios_propuesta SET estado=? WHERE canal='whatsapp_cloud' AND referencia=? AND estado IN (?)",
    [status,s.id,previous])
  }
  res.sendStatus(204)
 })
 app.get(prefix,async(req,res)=>{
  const list=await query(pool,`SELECT v.id,v.propuesta,v.numero,v.cliente,v.titulo,v.vence,v.estado,v.total,v.emitida,
     (SELECT COUNT(*) FROM responsables_propuesta r JOIN decisiones_propuesta d ON d.responsable=r.id WHERE r.version_id=v.id AND d.decision='aceptar') aprobaciones,
     (SELECT COUNT(*) FROM responsables_propuesta r WHERE r.version_id=v.id) responsables,
     (SELECT COUNT(*) FROM eventos_propuesta e WHERE e.version_id=v.id AND e.leido=0) avisos
     FROM versiones_propuesta v JOIN presupuestos p ON p.id=v.propuesta
     WHERE (p.propietario=? OR ?) ORDER BY v.id DESC`,[req.user,req.role==='administrador'])
  res.json({propuestas:list.map(row=>({...row,estado:effectiveStatus(row)})),correo:deliveryMode()})
 })
 app.get(prefix+'/:quote',async(req,res)=>{
  await quote(pool,req.params.quote,req)
  const rows=await query(pool,'SELECT '+privateFields+' FROM versiones_propuesta WHERE propuesta=? ORDER BY numero DESC',[req.params.quote])
  const versions=[]
  for(const row of rows) versions.push({...await document(pool,row),estado:effectiveStatus(row),
   responsables:await people(pool,row.id),
   eventos:await query(pool,'SELECT id,tipo,fecha,leido FROM eventos_propuesta WHERE version_id=? ORDER BY id DESC',[row.id]),
   envios:await query(pool,`SELECT e.canal,e.estado,e.fecha,r.nombre FROM envios_propuesta e JOIN responsables_propuesta r ON e.responsable=r.id
    WHERE r.version_id=? ORDER BY e.id DESC`,[row.id])})
  res.json({versiones:versions,correo:deliveryMode()})
 })
 app.post(prefix+'/:quote',async(req,res)=>{
  const options=input(req.body)
  const origin=publicOrigin(req)
  const result=await transaction(pool,async db=>{
   const root=await quote(db,req.params.quote,req)
   await db.execute('SELECT id FROM presupuestos WHERE id=? FOR UPDATE',[root.id])
   if(await one(db,'SELECT id FROM trabajos WHERE presupuesto=?',[root.id])) fail(409,'El presupuesto ya tiene un trabajo.')
   const source=await quote(db,req.body.origen || root.id,req)
   if(!root.cliente || source.cliente!==root.cliente) fail(422,'Selecciona presupuestos del mismo cliente.')
   if(await one(db,'SELECT id FROM trabajos WHERE presupuesto=?',[source.id])) fail(409,'El documento de origen ya tiene un trabajo.')
   if(await one(db,"SELECT id FROM versiones_propuesta WHERE origen=? AND propuesta<>? AND estado NOT IN ('reemplazado','cancelado') LIMIT 1",[source.id,root.id])) fail(409,'El documento ya pertenece a otro flujo activo.')
   await db.execute('INSERT IGNORE INTO propuestas VALUES (?)',[root.id])
   const previous=await one(db,'SELECT id,numero,estado FROM versiones_propuesta WHERE propuesta=? ORDER BY numero DESC LIMIT 1 FOR UPDATE',[root.id])
   if((previous?.id ?? null)!==(req.body.anterior ?? null)) fail(409,'Recarga el historial antes de emitir.')
   if(['aprobado','orden'].includes(previous?.estado)) fail(409,'La propuesta ya fue aprobada.')
   if(previous) {
    await db.execute("UPDATE versiones_propuesta SET estado='reemplazado' WHERE id=?",[previous.id])
    await event(db,previous.id,'reemplazado',req)
   }
   const lines=await query(db,'SELECT descripcion,unidad,cantidad,precio FROM detalle_presupuestos WHERE presupuesto=? ORDER BY posicion',[source.id])
   if(!lines.length) fail(422,'El presupuesto no tiene partidas.')
   const totals=calculateTotals(lines.map(l=>({qty:l.cantidad,price:l.precio})),source.descuento,source.aplicar_iva ? .19 : 0)
   const inserted=await query(db,`INSERT INTO versiones_propuesta
    (propuesta,numero,origen,empresa,contacto_empresa,cliente,titulo,condiciones,plazo,subtotal,descuento,iva,total,vence,modalidad,minimo)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[root.id,(previous?.numero ?? 0)+1,source.id,
    process.env.PROPOSAL_COMPANY || 'ElectroSur',process.env.PROPOSAL_CONTACT || '',source.cliente_nombre,source.titulo,
    source.notas,clean(req.body.plazo,180),totals.subtotal,totals.discount,totals.tax,totals.total,options.expires,options.modalidad,options.minimum])
   const id=inserted.insertId
   await db.query('INSERT INTO partidas_version (version_id,posicion,descripcion,unidad,cantidad,precio) VALUES ?',
    [lines.map((l,i)=>[id,i,l.descripcion,l.unidad,l.cantidad,l.precio])])
   const recipients=[]
   for(const [i,person] of options.persons.entries()) {
    const {token,hash}=newToken()
    const row=await query(db,`INSERT INTO responsables_propuesta
     (version_id,posicion,nombre,email,telefono,chat,consentimiento,token_hash) VALUES (?,?,?,?,?,?,?,?)`,
     [id,i,person.nombre,person.email,person.telefono,person.chat,person.consentimiento,hash])
    recipients.push({...person,id:row.insertId,url:reviewUrl(origin,token)})
   }
   await event(db,id,'emitida',req)
   await scheduleReminders(db,req.body,options,recipients)
   return {version:await document(db,await version(db,id)),recipients}
  })
  const deliveries=[]
  for(const person of result.recipients) {
   const results=[]
   for(const channel of options.channels) {
    results.push(await dispatch(pool,channel,person,result.version,person.url,clean(req.body.mensaje,1500),req.body.pdf===true,req))
   }
   deliveries.push({id:person.id,nombre:person.nombre,url:person.url,resultados:results})
  }
  res.status(201).json({version:result.version,entregas:deliveries})
 })
 async function authorizedVersion(req) {
  const row=await version(pool,req.params.id)
  await quote(pool,row.propuesta,req)
  return row
 }
 app.get(prefix+'/version/:id/pdf',async(req,res)=>pdfResponse(res,await proposalPdf(await document(pool,await authorizedVersion(req)))))
 app.post(prefix+'/version/:id/seen',async(req,res)=>{
  const row=await authorizedVersion(req)
  await pool.execute('UPDATE eventos_propuesta SET leido=1 WHERE version_id=?',[row.id])
  res.sendStatus(204)
 })
 app.post(prefix+'/version/:id/cancel',async(req,res)=>{
  const row=await authorizedVersion(req)
  await transaction(pool,async db=>{
   const v=await version(db,row.id,true)
   if(!openStatus(v.estado) && v.estado!=='cambios') fail(409,'La versión ya está cerrada.')
   await db.execute("UPDATE versiones_propuesta SET estado='cancelado' WHERE id=?",[row.id])
   await event(db,row.id,'cancelado',req)
  })
  res.sendStatus(204)
 })
 app.post(prefix+'/version/:id/link/:person',async(req,res)=>{
  const row=await authorizedVersion(req)
  const origin=publicOrigin(req)
  const result=await transaction(pool,async db=>{
   if(!openStatus((await version(db,row.id,true)).estado)) fail(409,'La propuesta ya no recibe decisiones.')
   const p=await one(db,`SELECT r.id,r.nombre,r.email,r.telefono,r.chat,r.consentimiento,d.decision FROM responsables_propuesta r LEFT JOIN decisiones_propuesta d ON d.responsable=r.id
    WHERE r.id=? AND r.version_id=?`,[req.params.person,row.id])
   if(!p || p.decision) fail(409,'El responsable ya no admite cambios de enlace.')
   const {token,hash}=newToken()
   const revoke=req.body?.revocar===true
   await db.execute('UPDATE responsables_propuesta SET revocado=?,token_hash=? WHERE id=?',[revoke,hash,p.id])
   await db.execute("UPDATE recordatorios_propuesta SET estado='omitido',enlace_cifrado=NULL WHERE responsable=? AND estado='pendiente'",[p.id])
   await event(db,row.id,revoke?'enlace_revocado':'enlace_renovado',req,p.id)
   return revoke ? {} : {url:reviewUrl(origin,token),person:p}
  })
  const channel=req.body?.reenviar
  const resultDelivery=result.person && channelsAllowed.includes(channel)
   ? [await dispatch(pool,channel,result.person,row,result.url,'Reenvío de propuesta.',false,req)] : []
  res.json({url:result.url,resultados:resultDelivery})
 })
 app.post(prefix+'/version/:id/order',async(req,res)=>{
  if(req.role!=='administrador') fail(403,'Se requiere administrador.')
  const row=await authorizedVersion(req)
  const start=clean(req.body?.fecha,10)
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start) || !Number.isFinite(Date.parse(start)) ||
   new Date(start).toISOString().slice(0,10)!==start || !clean(req.body?.tecnico,180)) fail(422,'Ingresa técnico y fecha válidos.')
  const result=await transaction(pool,async db=>{
   await db.execute('SELECT revision FROM control_version WHERE id=1 FOR UPDATE')
   const v=await version(db,row.id,true)
   const existing=await one(db,'SELECT trabajo FROM ordenes_propuesta WHERE version_id=?',[v.id])
   if(existing) return existing
   if(v.estado!=='aprobado') fail(409,'La versión requiere aprobación completa.')
   const p=await one(db,'SELECT p.propietario,v.origen FROM versiones_propuesta v JOIN presupuestos p ON p.id=v.propuesta WHERE v.id=?',[v.id])
   const id='OT-'+randomUUID()
   await db.execute('INSERT INTO commercial_job VALUES (?)',[id])
   await db.execute(`INSERT INTO trabajos (id,propietario,presupuesto,nombre,categoria,estado,responsable,fecha)
    VALUES (?,?,?,?,?,?,?,?)`,[id,p.propietario,p.origen,v.titulo || v.propuesta,'Propuesta digital','Aprobado',clean(req.body.tecnico,180),start])
   await db.execute("UPDATE presupuestos SET estado='Aprobado' WHERE id=?",[p.origen])
   await db.execute('INSERT INTO ordenes_propuesta (version_id,trabajo) VALUES (?,?)',[v.id,id])
   await db.execute("UPDATE versiones_propuesta SET estado='orden' WHERE id=?",[v.id])
   await db.execute('UPDATE control_version SET revision=revision+1 WHERE id=1')
   await event(db,v.id,'orden_generada',req)
   return {trabajo:id}
  })
  res.json(result)
 })
 async function access(db,req,lock=false) {
  const token=(req.get('Authorization') ?? '').match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]
  if(!token) fail(404,'Enlace inválido.')
  const hash=tokenHash(token)
  const initial=await one(db,'SELECT version_id FROM responsables_propuesta WHERE token_hash=?',[hash])
  if(!initial) fail(404,'Enlace inválido o revocado.')
  const v=await version(db,initial.version_id,lock)
  const person=await one(db,'SELECT id,nombre,revocado,posicion FROM responsables_propuesta WHERE token_hash=?'+(lock?' FOR UPDATE':''),[hash])
  if(!person || person.revocado || ['reemplazado','cancelado','vencido'].includes(v.estado)) fail(410,'El enlace ya no está vigente.')
  return {v,person}
 }
 async function publicView(db,v,person) {
  const record=await one(db,'SELECT decision,fecha,operacion FROM decisiones_propuesta WHERE responsable=?',[person.id])
  const list=await people(db,v.id)
  const previous=v.modalidad==='secuencial' && list.some(p=>p.posicion<person.posicion&&p.decision!=='aceptar')
  const {id, ...visible}=await document(db,v)
  return {...visible, responsable:person.nombre,decision:record ?? null,
   puedeDecidir:openStatus(v.estado)&&!record&&!previous,
   aprobaciones:list.filter(p=>p.decision==='aceptar').length, responsables:list.length}
 }
 app.get(portal,async(req,res)=>{
  const {v,person}=await access(pool,req)
  res.json(await publicView(pool,v,person))
 })
 app.get(portal+'/pdf',async(req,res)=>{
  const {v}=await access(pool,req)
  pdfResponse(res,await proposalPdf(await document(pool,v)))
 })
 app.post(portal+'/view',async(req,res)=>{
  await transaction(pool,async db=>{
   const {v,person}=await access(db,req,true)
   if(!await one(db,"SELECT id FROM eventos_propuesta WHERE version_id=? AND responsable=? AND tipo='consultada' LIMIT 1",[v.id,person.id])){
    await event(db,v.id,'consultada',req,person.id)
   }
   if(v.estado==='pendiente')await db.execute("UPDATE versiones_propuesta SET estado='revision' WHERE id=?",[v.id])
  })
  res.sendStatus(204)
 })
 app.post(portal,async(req,res)=>{
  const {decision,confirmar,observaciones}=req.body ?? {}
  if(confirmar!==true || !decisions.includes(decision) || (decision==='cambios'&&!clean(observaciones,1500))) fail(422,'Confirma la decisión e indica los cambios cuando corresponda.')
  const view=await transaction(pool,async db=>{
   const {v,person}=await access(db,req,true)
   const current=await publicView(db,v,person)
   if(current.decision?.decision===decision) return current
   if(!current.puedeDecidir) fail(409,'Ya existe una decisión o la propuesta está cerrada.')
   await db.execute('INSERT INTO decisiones_propuesta (responsable,operacion,decision,observaciones) VALUES (?,?,?,?)',
    [person.id,randomUUID(),decision,clean(observaciones,1500)])
   const list=await people(db,v.id)
   v.estado=approvalStatus(v.modalidad,v.minimo,list.map(p=>p.decision))
   await db.execute('UPDATE versiones_propuesta SET estado=? WHERE id=?',[v.estado,v.id])
   await event(db,v.id,v.estado,req,person.id)
   return publicView(db,v,person)
  })
  res.json(view)
 })
}
