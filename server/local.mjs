import {migrate} from './business.js'
import {migrateRemote} from './migrar-remoto.mjs'
import { randomBytes, createHash, createHmac } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import mysql from 'mysql2/promise'

// Configuracion de rutas, puertos y modo (local, remoto o --prueba)
const qa=process.argv[2]==='--prueba'
const prepareOnly=process.argv.includes('--migrar')
const remote=!qa&&Boolean(process.env.DB_HOST)&&!['127.0.0.1','localhost'].includes(process.env.DB_HOST)
const base=qa?resolve('.local/ensayo-3fn'):join(process.env.LOCALAPPDATA,'CalcuElectric')
const data=join(base,'mysql')
const secrets=join(base,'acceso.json')
const init=join(base,'inicio.sql')
const host='127.0.0.1', port=qa?33319:33318, web=qa?5197:5173
const url='http://localhost:'+web
const version='mysql-8.4.13-winx64'
const daemon=resolve('.local',version,'bin/mysqld.exe')
const secret=()=>randomBytes(32).toString('hex')
const run=(exe,args)=>execFileSync(exe,args,{windowsHide:true,stdio:'inherit'})
const sign=(key,value)=>createHmac('sha256',key).update(value).digest('hex')
let keys,root,child
// Descarga y descomprime MySQL portable si se usa el modo local en Windows
function prepareBinary(){
 if(existsSync(daemon))return
 console.log('Preparando MySQL local. La primera descarga puede tardar varios minutos.')
 mkdirSync('.local',{recursive:true})
 const zip=resolve('.local/mysql.zip')
 if(!existsSync(zip))run('curl.exe',['-fL','--retry','2','https://cdn.mysql.com/Downloads/MySQL-8.4/'+version+'.zip','-o',zip])
 if(createHash('sha256').update(readFileSync(zip)).digest('hex')!=='e9cd98b1d23f122987b1afca26ad942efec5891481103d48ae3cde237fa3ea54')throw Error('Archivo mysql.zip incompleto o distinto del esperado. Revisa .local.')
 run('tar.exe',['-xf',zip,'-C','.local'])
}
async function available(number){
 return new Promise((ok,fail)=>{
  const socket=createServer()
  socket.once('error',e=>e.code==='EADDRINUSE'?ok(false):fail(e))
  socket.listen(number,host,()=>socket.close(()=>ok(true)))
 })
}
async function ready(){
 const nonce=secret()
 try{
  const res=await fetch('http://'+host+':'+web+'/api/local/ready/'+nonce,{signal:AbortSignal.timeout(5000),redirect:'error'})
  return res.ok&&await res.text()===sign(keys.launch,nonce)
 }catch{return false}
}
// Abre el navegador con un enlace firmado para entrar directo como admin en el equipo local
function openApp(){
 const expires=String(Date.now()+90000)
 const target=url+'/#inicio='+expires+'.'+sign(keys.launch,'inicio:'+expires)
 if(qa)console.log(target)
 else run('rundll32.exe',['url.dll,FileProtocolHandler',target])
}
// Levanta MySQL local, aplica las 3 migraciones, genera respaldo semanal y crea el usuario calc_app
async function database(){
 prepareBinary()
 const args=['--no-defaults','--datadir='+data,'--port='+port,'--bind-address='+host,'--mysqlx=OFF','--secure-file-priv=NULL']
 if(await available(port)){
  if(!existsSync(join(data,'auto.cnf'))){
   console.log('Creando la base de datos por primera vez...')
   writeFileSync(init,"ALTER USER 'root'@'localhost' IDENTIFIED BY '"+keys.root+"';\n",{mode:0o600})
   run(daemon,[...args,'--initialize-insecure','--console'])
  }
  if(existsSync(init))args.push('--init-file='+init)
  child=spawn(daemon,[...args,'--log-error='+join(base,'mysql.log')],{windowsHide:true,stdio:'ignore'})
  child.on('error',e=>console.error(e.message))
 }
 for(let i=0;i<90;i++){
  try{
   root=await mysql.createConnection({host,port,serverPublicKey:readFileSync(join(data,'public_key.pem'),'utf8'),user:'root',password:keys.root,dateStrings:true,connectTimeout:1500})
   break
  }catch(e){
   if(e.code!=='ECONNREFUSED'||child?.exitCode!=null)throw Error('MySQL no disponible en '+port+'. Revisa '+base+'\\mysql.log ('+e.code+')')
   await wait(500)
  }
 }
 if(!root)throw Error('MySQL no respondió. Revisa '+base)
 const [[row]]=await root.query('SELECT @@datadir AS dir')
 if(resolve(row.dir).toLowerCase()!==resolve(data).toLowerCase())throw Error('El puerto pertenece a otra instancia de MySQL.')
 if(existsSync(init))unlinkSync(init)
 await root.query('CREATE DATABASE IF NOT EXISTS calcuelectric CHARACTER SET utf8mb4')
 await root.query('USE calcuelectric')
 for(const sql of readFileSync('database/001_commercial.sql','utf8').split(';'))if(sql.trim())await root.query(sql)
 const backups=join(base,'respaldos')
 mkdirSync(backups,{recursive:true})
 const before=join(backups,'antes-3fn.json')
 if(!existsSync(before)){
  const original={}
  await root.beginTransaction()
  for(const name of ['commercial_job','commercial_actual'])original[name]=(await root.query('SELECT * FROM ??',[name]))[0]
  await root.commit()
  writeFileSync(before,JSON.stringify(original),{flag:'wx',mode:0o600})
 }
 await migrate(root,readFileSync('database/002_negocio.sql','utf8'),[['administrador',keys.administrador],['tecnico',keys.tecnico]])
 for(const sql of readFileSync('database/003_aprobacion.sql','utf8').split(';'))if(sql.trim())await root.query(sql)
 if(prepareOnly){
  const [[result]]=await root.query('SELECT (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()) tablas,(SELECT COUNT(*) FROM commercial_actual) costos,(SELECT revision FROM control_version WHERE id=1) revision')
  console.log(result)
 }
 const [[{revision}]]=await root.query('SELECT revision FROM control_version WHERE id=1')
 const backup=join(backups,(revision?'mysql-datos-':'mysql-inicial-')+Math.floor(Date.now()/604800000)+'.json')
 if(!existsSync(backup)){
  const dump={}
  await root.beginTransaction()
  const [tables]=await root.query("SHOW FULL TABLES WHERE Table_type='BASE TABLE'")
  for(const table of tables){
   const name=Object.values(table)[0]
   dump[name]=(await root.query('SELECT * FROM ??',[name]))[0]
  }
  await root.commit()
  writeFileSync(backup,JSON.stringify(dump),{flag:'wx',mode:0o600})
 }
 await root.query("CREATE USER IF NOT EXISTS 'calc_app'@'localhost' IDENTIFIED BY ?",[keys.db])
 await root.query("GRANT SELECT, INSERT, UPDATE ON calcuelectric.* TO 'calc_app'@'localhost'")
 for(const table of ['presupuestos','cobros'])await root.query("GRANT DELETE ON calcuelectric."+table+" TO 'calc_app'@'localhost'")
 await root.end()
 root=null
}
// Cierra el servidor y apaga MySQL local de forma ordenada (en remoto sale directo)
async function stop(){
 if(remote)process.exit(0)
 try{
  if(child || await ready()){
   const c=await mysql.createConnection({host,port,serverPublicKey:readFileSync(join(data,'public_key.pem'),'utf8'),user:'root',password:keys.root})
   await c.query('SHUTDOWN')
   await c.end()
   for(let i=0;child&&child.exitCode===null&&i<60;i++)await wait(250)
  }
 }catch(e){console.error('Cierre de MySQL:',e.code)}
 process.exit(0)
}
// Flujo principal: prepara base (remota o local), compila frontend, levanta Express y abre la app
async function main(){
 mkdirSync(base,{recursive:true})
 if(!existsSync(secrets)){
  if(existsSync(join(data,'auto.cnf')))throw Error('Falta acceso.json. Restaura la copia de seguridad en '+base)
  writeFileSync(secrets,JSON.stringify({root:secret(),db:secret(),launch:secret(),administrador:secret(),tecnico:secret()}),{flag:'wx',mode:0o600})
 }
 keys=JSON.parse(readFileSync(secrets,'utf8'))
 if(!await available(web)){
  if(prepareOnly)throw Error('Cierra primero el BAT habitual.')
  if(await ready())return openApp()
  throw Error('Puerto '+web+' ocupado. Cierra el servidor anterior y vuelve a abrir el BAT.')
 }
 if(remote){
  console.log('Conectando a MySQL remoto ('+process.env.DB_HOST+')...')
  await migrateRemote(process.env)
 }else{
  console.log('Iniciando MySQL en este equipo...')
  await database()
 }
 if(prepareOnly)return stop()
 console.log('Preparando CalcuElectric...')
 const out=qa?'dist-ensayo':'dist-local'
 process.env.VITE_COMMERCIAL_API='true'
 if(qa)process.env.CALC_PRUEBA='1'
 run(process.execPath,['node_modules/vite/bin/vite.js','build','--outDir','.local/'+out,'--logLevel','warn'])
 if(remote){
  Object.assign(process.env,{PORT:String(web),LOCAL_LAUNCH:keys.launch,LOCAL_DIST:resolve('.local',out)})
 }else{
  Object.assign(process.env,{PORT:String(web),DB_HOST:host,DB_PORT:String(port),LOCAL_DB_KEY:readFileSync(join(data,'public_key.pem'),'utf8'),DB_USER:'calc_app',DB_PASSWORD:keys.db,DB_NAME:'calcuelectric',
   COMMERCIAL_ADMIN_PASSWORD:keys.administrador,COMMERCIAL_TECH_PASSWORD:keys.tecnico,LOCAL_LAUNCH:keys.launch,LOCAL_DIST:resolve('.local',out)})
 }
 await import('./index.js')
 if(!await ready())throw Error('No se pudo validar la conexión con MySQL.')
 console.log('MySQL conectado. Mantén esta ventana abierta. Para cerrar pulsa ENTER.')
 process.stdin.once('data',stop)
 process.once('SIGINT',stop)
 process.once('SIGBREAK',stop)
 openApp()
}
main().catch(async e=>{
 console.error(e.message)
 if(root)await root.end().catch(()=>{})
 process.exit(1)
})



