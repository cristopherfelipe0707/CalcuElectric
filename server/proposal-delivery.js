import nodemailer from 'nodemailer'
import PDFDocument from 'pdfkit'

// Arma el PDF de la propuesta comercial para el cliente usando PDFKit
export function proposalPdf(version) {
 return new Promise((resolve,reject) => {
  const pdf = new PDFDocument({size:'A4',margin:44})
  const chunks = []
  pdf.on('data', chunk => chunks.push(chunk))
  pdf.on('error', reject)
  pdf.on('end', () => resolve(Buffer.concat(chunks)))
  pdf.fontSize(22).text(version.empresa)
  pdf.fontSize(14).text(version.propuesta+' · Versión '+version.numero)
  pdf.fontSize(11).text(version.cliente).text(version.titulo || '')
  pdf.text('Emitida: '+version.emitida+' UTC · Vence: '+version.vence+' UTC')
  if(version.plazo) pdf.text('Plazo: '+version.plazo)
  pdf.moveDown()
  for(const line of version.partidas) {
   pdf.text(line.descripcion+' · '+line.cantidad+' '+(line.unidad || '')+' × $'+line.precio)
  }
  pdf.moveDown().text('Subtotal $'+version.subtotal+'   Descuento $'+version.descuento)
  pdf.text('IVA $'+version.iva).fontSize(15).text('Total $'+version.total)
  pdf.fontSize(11).moveDown().text(version.condiciones || '').text(version.contacto_empresa)
  pdf.end()
 })
}

const escapeHtml = value => String(value).replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
// Define si el envio es real o simulado (cuando se corre con --prueba o sin SMTP)
export function deliveryMode() {
 return process.env.CALC_PRUEBA === '1' || process.env.PROPOSAL_SMTP_ENABLED !== 'true'
  ? 'prueba' : 'smtp'
}
// Despacha el enlace y resumen por SMTP, Telegram o WhatsApp Cloud API
export async function sendProposal(channel, person, version, url, message, attach) {
 const linkMessage = 'Hola '+person.nombre+'. '+version.empresa+' comparte '+version.propuesta+
  ' (versión '+version.numero+'). Vence '+version.vence+' UTC. '+url
 if(channel === 'enlace') return {estado:'enlace_generado'}
 if(channel === 'whatsapp') {
  if(!person.telefono) throw Error('Falta el número internacional.')
  return {estado:'asistido', enlace:'https://wa.me/'+person.telefono.slice(1)+'?text='+encodeURIComponent(linkMessage)}
 }
 if(!person.consentimiento) throw Error('Falta autorización del destinatario.')
 if(channel === 'whatsapp_cloud') {
  if(!person.telefono)throw Error('Falta el número internacional.')
  const {PROPOSAL_WA_TOKEN:token,PROPOSAL_WA_PHONE:id,PROPOSAL_WA_VERSION:api,
   PROPOSAL_WA_TEMPLATE:template,PROPOSAL_WA_LANGUAGE:language}=process.env
  if(process.env.CALC_PRUEBA==='1' || !token)return {estado:'simulado'}
  if(!url.startsWith('https://'))throw Error('Falta configurar la URL pública HTTPS.')
  if(!/^\d+$/.test(id??'')||!/^v\d+\.\d+$/.test(api??'')||!template||!language)throw Error('Configuración de WhatsApp incompleta.')
  const response=await fetch('https://graph.facebook.com/'+api+'/'+id+'/messages',{
   method:'POST',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify({messaging_product:'whatsapp',to:person.telefono.slice(1),type:'template',
    template:{name:template,language:{code:language},components:[{type:'body',parameters:[{type:'text',text:linkMessage}]}]}})
  })
  const data=await response.json()
  if(!response.ok || !data.messages?.[0]?.id)throw Error('WhatsApp rechazó el envío.')
  return {estado:'enviado',referencia:data.messages[0].id}
 }
 if(channel === 'telegram') {
  if(!person.chat) throw Error('Falta la conversación autorizada.')
  const token = process.env.PROPOSAL_TELEGRAM_TOKEN
  if(process.env.CALC_PRUEBA === '1' || !token) return {estado:'simulado'}
  if(!url.startsWith('https://'))throw Error('Falta configurar la URL pública HTTPS.')
  const response = await fetch('https://api.telegram.org/bot'+token+'/sendMessage',{
   method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(12000),
   body:JSON.stringify({chat_id:person.chat,text:linkMessage+'\n'+message,link_preview_options:{is_disabled:true}})
  })
  const data = await response.json()
  if(!response.ok || !data.ok) throw Error('Telegram rechazó la solicitud.')
  return {estado:'enviado',referencia:String(data.result.message_id)}
 }
 if(!person.email) throw Error('Falta el correo.')
 const simulated = deliveryMode() === 'prueba'
 if(!simulated && (!process.env.PROPOSAL_SMTP_HOST || !process.env.PROPOSAL_SMTP_FROM || !process.env.PROPOSAL_PUBLIC_URL?.startsWith('https://'))) {
  throw Error('Falta configurar SMTP o la URL pública HTTPS.')
 }
 const port = Number(process.env.PROPOSAL_SMTP_PORT || 587)
 const smtp = nodemailer.createTransport(simulated ? {streamTransport:true,buffer:true} : {
  host:process.env.PROPOSAL_SMTP_HOST,port,secure:port===465,requireTLS:port!==465,
  auth:process.env.PROPOSAL_SMTP_USER ? {user:process.env.PROPOSAL_SMTP_USER,pass:process.env.PROPOSAL_SMTP_PASS} : undefined,
  connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000
 })
 const body = [linkMessage,version.cliente,version.titulo,'Total CLP $'+version.total,
  'Emitida '+version.emitida+' UTC',message,version.contacto_empresa].filter(Boolean)
 const result = await smtp.sendMail({
  from:process.env.PROPOSAL_SMTP_FROM || 'calcuelectric@example.invalid',to:person.email,
  subject:'Propuesta '+version.propuesta, text:body.join('\n'),
  html:'<div style="max-width:600px;margin:auto;font:16px Arial">'+body.slice(1).map(t=>'<p>'+escapeHtml(t)+'</p>').join('')+
   '<p><a style="display:inline-block;padding:14px;background:#14734c;color:white" href="'+escapeHtml(url)+'">Revisar propuesta</a></p></div>',
  attachments:attach ? [{filename:'propuesta.pdf',content:await proposalPdf(version)}] : []
 })
 if(!simulated && !result.accepted?.length) throw Error('SMTP no aceptó el destinatario.')
 return {estado:simulated?'simulado':'enviado',referencia:result.messageId}
}
