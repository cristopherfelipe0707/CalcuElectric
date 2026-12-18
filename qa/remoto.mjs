// Prueba de humo de la API contra la base MySQL configurada en .env (p. ej. Filess.io).
// Uso: node --env-file=.env qa/remoto.mjs
import {spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'

const port=4199
const base='http://127.0.0.1:'+port
const server=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']})
let log=''
server.stdout.on('data',d=>log+=d);server.stderr.on('data',d=>log+=d)
const results=[]
const check=(name,ok,detail='')=>{results.push(ok);console.log((ok?'OK   ':'FALLA ')+name+(detail?' - '+detail:''))}
try{
 for(let i=0;i<40;i++){
  try{if((await fetch(base+'/')).status<500)break}catch{await wait(250)}
 }
 const basic=(u,p)=>({Authorization:'Basic '+Buffer.from(u+':'+p).toString('base64')})
 const home=await fetch(base+'/');check('Sirve la interfaz compilada',home.ok&&(await home.text()).includes('<div id="root">'))
 const bad=await fetch(base+'/api/commercial/login',{method:'POST',headers:basic('administrador','incorrecta')});check('Rechaza clave incorrecta',bad.status===401,String(bad.status))
 const noauth=await fetch(base+'/api/commercial/accounts');check('Rechaza peticion sin credenciales',noauth.status===401,String(noauth.status))
 const admin=await fetch(base+'/api/commercial/login',{method:'POST',headers:basic('administrador',process.env.COMMERCIAL_ADMIN_PASSWORD)})
 check('Login administrador',admin.ok,String(admin.status))
 const tech=await fetch(base+'/api/commercial/login',{method:'POST',headers:basic('tecnico',process.env.COMMERCIAL_TECH_PASSWORD)})
 check('Login tecnico',tech.ok,String(tech.status))
 const {session}=await admin.json();const auth={Authorization:'Bearer '+(session.token??session)}
 const who=await fetch(base+'/api/commercial/session',{headers:auth});check('Sesion vigente',who.ok,String(who.status))
 const accounts=await fetch(base+'/api/commercial/accounts',{headers:auth});const list=accounts.ok?await accounts.json():[]
 check('Lista cuentas en MySQL remoto',accounts.ok&&list.length>=2,list.map(a=>a.login+':'+a.rol).join(', '))
 const actuals=await fetch(base+'/api/commercial/actuals?code=PE-001&mode=labor&unit=punto',{headers:auth});const found=actuals.ok?await actuals.json():null;check('Consulta costos reales (sin datos aun)',actuals.ok,String(actuals.status))
}catch(e){check('Ejecucion',false,e.message)}
finally{server.kill()}
if(results.includes(false)){console.log('\nRegistro del servidor:\n'+log);process.exit(1)}
console.log('\nTodas las pruebas pasaron ('+results.length+').')
