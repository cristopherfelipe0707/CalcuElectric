import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto'
import {effectiveStatus,openStatus} from './approval-rules.js'
import {sendProposal} from './proposal-delivery.js'

// Cifrado simetrico para guardar enlaces de recordatorio pendientes en la base
function key() {
 const secret=process.env.PROPOSAL_REMINDER_KEY || process.env.LOCAL_LAUNCH
 if(!secret || secret.length<32)throw Object.assign(Error('Configura la clave de recordatorios del servidor.'),{status:422})
 return createHash('sha256').update(secret).digest()
}
function encrypt(text) {
 const iv=randomBytes(12)
 const cipher=createCipheriv('aes-256-gcm',key(),iv)
 return Buffer.concat([iv,cipher.update(text,'utf8'),cipher.final(),cipher.getAuthTag()])
}
function decrypt(bytes) {
 const reader=createDecipheriv('aes-256-gcm',key(),bytes.subarray(0,12))
 reader.setAuthTag(bytes.subarray(-16))
 return Buffer.concat([reader.update(bytes.subarray(12,-16)),reader.final()]).toString()
}
// Programa recordatorios automaticos para responsables que aun no responden
export async function scheduleReminders(db,body,options,recipients) {
 if(body.recordatorios!==true)return
 if(!options.channels.includes('email'))throw Object.assign(Error('Los recordatorios requieren correo autorizado.'),{status:422})
 const hour=3600000
 const after=Number(body.horasDespues || 48), before=Number(body.horasAntes || 24)
 if(![after,before].every(n=>Number.isInteger(n)&&n>=1&&n<=720))throw Object.assign(Error('Usa entre 1 y 720 horas.'),{status:422})
 const now=Date.now(), expires=Date.parse(options.expires.replace(' ','T')+'Z')
 const planned=[['sin_respuesta',now+after*hour],['vence_pronto',expires-before*hour]]
  .filter(([,date])=>date>now&&date<expires)
 if(planned.length===2 && Math.abs(planned[0][1]-planned[1][1])<12*hour) planned.pop()
 if(!planned.length)throw Object.assign(Error('La vigencia debe permitir al menos un recordatorio futuro.'),{status:422})
 for(const p of recipients) {
  if(!p.email||!p.consentimiento)continue
  for(const [rule,date] of planned)await db.execute(
   'INSERT INTO recordatorios_propuesta (responsable,regla,ejecutar,enlace_cifrado) VALUES (?,?,?,?)',
   [p.id,rule,new Date(date).toISOString().slice(0,23).replace('T',' '),encrypt(p.url)])
 }
}
// Revisa recordatorios vencidos y dispara el envio pendiente
export async function processReminders(pool) {
 const [pending]=await pool.query(`SELECT id FROM recordatorios_propuesta
  WHERE estado='pendiente' AND ejecutar <= UTC_TIMESTAMP(3) ORDER BY ejecutar LIMIT 20`)
 for(const {id} of pending) {
  const [claim]=await pool.execute(`UPDATE recordatorios_propuesta SET estado='procesando' WHERE id=? AND estado='pendiente'`,[id])
  if(!claim.affectedRows)continue
  const [[r]]=await pool.execute(`SELECT q.enlace_cifrado, r.id responsable, r.posicion, r.version_id, r.nombre,r.email,r.revocado,r.consentimiento,
   v.propuesta,v.empresa,v.contacto_empresa,v.numero,v.cliente,v.titulo,v.emitida,v.vence,v.total,v.modalidad,v.estado,d.decision
   FROM recordatorios_propuesta q JOIN responsables_propuesta r ON r.id=q.responsable
   JOIN versiones_propuesta v ON v.id=r.version_id LEFT JOIN decisiones_propuesta d ON d.responsable=r.id WHERE q.id=?`,[id])
  let outcome={estado:'omitido'}
  try {
   let earlier=0
   if(r.modalidad==='secuencial'){
    const [[count]]=await pool.execute(`SELECT COUNT(*) n FROM responsables_propuesta r
    LEFT JOIN decisiones_propuesta d ON d.responsable=r.id WHERE r.version_id=? AND r.posicion<?
    AND (d.decision IS NULL OR d.decision<>'aceptar')`,[r.version_id,r.posicion])
    earlier=count.n
   }
   if(!r.decision && !r.revocado && r.consentimiento && r.email && !earlier && openStatus(effectiveStatus(r))) {
    outcome=await sendProposal('email',r,r,decrypt(r.enlace_cifrado),'Recordatorio de revisión de tu propuesta.',false)
   }
  } catch {outcome={estado:'error'}}
  await pool.execute('UPDATE recordatorios_propuesta SET estado=?,enlace_cifrado=NULL WHERE id=?',[outcome.estado,id])
  if(outcome.estado!=='omitido'){
   await pool.execute('INSERT INTO envios_propuesta (responsable,canal,estado,referencia) VALUES (?,?,?,?)',
    [r.responsable,'email',outcome.estado,outcome.referencia ?? null])
   await pool.execute('INSERT INTO eventos_propuesta (version_id,responsable,tipo) VALUES (?,?,?)',
    [r.version_id,r.responsable,'recordatorio_'+outcome.estado])
  }
 }
}
export function startReminders(pool) {
 let running=false
 const interval=setInterval(async()=>{
  if(running)return
  running=true
  try {await processReminders(pool)}
  catch(error){console.error('Recordatorios:',error.code ?? error.name)}
  finally {running=false}
 },30000)
 interval.unref()
}
