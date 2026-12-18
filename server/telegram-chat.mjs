const token=process.env.PROPOSAL_TELEGRAM_TOKEN?.trim()
if(!token || !/^\d+:[A-Za-z0-9_-]+$/.test(token)){
 console.error('Guarda el token de BotFather en PROPOSAL_TELEGRAM_TOKEN dentro de .env.')
 process.exit(1)
}
const code=process.argv[2]
if(!code || !/^[A-Za-z0-9_-]{4,48}$/.test(code)){
 console.error('Indica un código al ejecutar el comando. Envía ese mismo código al bot desde tu conversación privada.')
 process.exit(1)
}
async function telegram(method,body) {
 const response=await fetch('https://api.telegram.org/bot'+token+'/'+method,{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)
 })
 const payload=await response.json()
 if(response.status===401 || response.status===404)throw Error('Telegram rechazó el token. Revísalo en BotFather.')
 if(response.status===409)throw Error('Telegram tiene un webhook activo o hay otra consulta en curso. Usa el chat.id de tu integración actual.')
 if(!response.ok || !payload.ok)throw Error('Telegram no pudo completar la consulta.')
 return payload.result
}
try{
 const bot=await telegram('getMe',{})
 const updates=await telegram('getUpdates',{limit:100,timeout:0})
 const ids=new Set(updates.filter(u=>u.message?.chat?.type==='private' && u.message.text?.trim()===code)
  .map(u=>String(u.message.chat.id)))
 console.log('Bot: @'+bot.username)
 if(ids.size===1)console.log('ID de conversación: '+[...ids][0])
 else{
  console.error(ids.size?'Usa un código nuevo y envíalo desde un solo chat.':'Envía el código como mensaje privado al bot y repite el comando.')
  process.exitCode=1
 }
}catch(error){
 console.error(error.message)
 process.exitCode=1
}
