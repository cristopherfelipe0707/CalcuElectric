import {businessRoutes,matches,hashPassword} from './business.js'
import express from 'express';
import mysql from 'mysql2/promise';
import {timingSafeEqual,createHmac,randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {poolValidation, toRecord} from './commercial-data.js';
import {proposalRoutes,throttle} from './proposals.js'
import {createServer} from 'node:http'
import {publicPortal} from './public-portal.js'

// Conexion a MySQL (con TLS si DB_SSL=true, para bases remotas como Filess.io)
const app=express();
const database=mysql.createPool({
 host:process.env.DB_HOST??'127.0.0.1',port:Number(process.env.DB_PORT??3306),
 user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME,
 ssl:process.env.DB_SSL==='true'?{minVersion:'TLSv1.2'}:undefined,serverPublicKey:process.env.LOCAL_DB_KEY,decimalNumbers:true,dateStrings:true,timezone:'Z'
});
database.on('connection',connection=>connection.query("SET SESSION time_zone = '+00:00'"))
const credentials=[['administrador',process.env.COMMERCIAL_ADMIN_PASSWORD],['tecnico',process.env.COMMERCIAL_TECH_PASSWORD]]
 .filter(([,password])=>password);
if(credentials.length!==2)throw Error('Configura COMMERCIAL_ADMIN_PASSWORD y COMMERCIAL_TECH_PASSWORD.');
app.use(express.json({limit:'12mb',verify:(req,_res,buffer)=>{
 if(req.url.split('?')[0]==='/api/proposal-hooks/whatsapp')req.rawHook=buffer
}}));
// Verificacion rapida en memoria para tokens y firmas
function equal(a,b){
 const left=Buffer.from(a),right=Buffer.from(b);
 return left.length===right.length&&timingSafeEqual(left,right);
}
// Sesiones activas en memoria (duran 8 horas y se limpian cada minuto)
const launch=process.env.LOCAL_LAUNCH;
const sessions=new Map()
setInterval(()=>{
 for(const [token,session] of sessions)if(session.until<=Date.now())sessions.delete(token)
},60000).unref()
function issue(login,role){
 const token=randomBytes(32).toString('hex')
 sessions.set(token,{login,role,until:Date.now()+8*3600000})
 return token
}
// Inicio rapido local usado por el lanzador (.bat) para abrir sesion sin pedir clave
if(launch){
 const sign=value=>createHmac('sha256',launch).update(value).digest('hex');
 const used=new Set();
 app.get('/api/local/ready/:nonce',async(req,res)=>{
   if(!/^[a-f0-9]{64}$/.test(req.params.nonce))return res.sendStatus(400);
   await database.query('SELECT job_id FROM commercial_job LIMIT 1');
   await database.query('SELECT job_id FROM commercial_actual LIMIT 1');
   res.send(sign(req.params.nonce));
 });
 app.post('/api/local/start',(req,res)=>{
   const [expires,signature]=String(req.body?.ticket).split('.');
   if(!/^\d{13}$/.test(expires)||Number(expires)<Date.now()||used.has(expires)||
      !signature||!equal(signature,sign('inicio:'+expires)))return res.sendStatus(401);
   used.add(expires);
   setTimeout(()=>used.delete(expires),91000).unref();
   res.set('Cache-Control','no-store').json({session:issue('administrador','administrador')});
 });
}
// Middleware de autenticacion: valida Bearer token o Basic Auth contra MySQL
const limitLogin=throttle(20,60000)
app.use('/api/commercial',async(req,res,next)=>{
 const header=req.get('Authorization')??'';
 const token=header.startsWith('Bearer ')?header.slice(7):''
 const active=sessions.get(token)
 if(active?.until>Date.now()){
  req.user=active.login
  req.role=active.role
  req.token=token
  return next()
 }
 if(active)sessions.delete(token)
 const supplied=header.startsWith('Basic ')?Buffer.from(header.slice(6),'base64').toString('utf8'):'';
 const i=supplied.indexOf(':')
 if(i<1)return res.sendStatus(401)
 if(req.path==='/login'){
  const allowed=await new Promise(resolve=>{
   res.once('finish',()=>resolve(false))
   limitLogin(req,res,()=>resolve(true))
  })
  if(!allowed)return
 }
 const [[account]]=await database.execute('SELECT * FROM usuarios WHERE login=? AND activo=1',[supplied.slice(0,i)])
 if(!account||!matches(supplied.slice(i+1),account.clave_hash))return res.sendStatus(401)
 req.user=account.login
 req.role=account.rol
 next()
});
// Rutas de login, cierre de sesion, negocio y propuestas
app.post('/api/commercial/login',(req,res)=>res.json({session:issue(req.user,req.role)}))
app.post('/api/commercial/logout',(req,res)=>{sessions.delete(req.token);res.sendStatus(204)})
businessRoutes(app,database)
proposalRoutes(app,database)
// Gestion de cuentas de usuario (solo administrador)
app.get('/api/commercial/accounts',async(req,res)=>{
 if(req.role!=='administrador')return res.sendStatus(403)
 res.json((await database.query('SELECT login,nombre,rol,activo FROM usuarios ORDER BY login'))[0])
})
app.patch('/api/commercial/accounts',async(req,res)=>{
 if(req.role!=='administrador')return res.sendStatus(403)
 const {login,role,active}=req.body
 if(typeof login!=='string'||login===req.user||login==='administrador'||!['administrador','tecnico'].includes(role)||typeof active!=='boolean'||!/^[a-z0-9._-]+$/.test(login))return res.sendStatus(422)
 await database.execute('UPDATE usuarios SET rol=?,activo=? WHERE login=?',[role,active,login])
 for(const [id,s] of sessions)if(s.login===login)sessions.delete(id)
 res.json({ok:true})
})
app.post('/api/commercial/accounts',async(req,res)=>{
 if(req.role!=='administrador')return res.sendStatus(403)
 const {login,password,role,name}=req.body
 if(typeof login!=='string'||!/^[a-z0-9._-]{3,40}$/.test(login)||typeof password!=='string'||password.length<10||!['administrador','tecnico'].includes(role))return res.sendStatus(422)
 const [r]=await database.execute('INSERT IGNORE INTO usuarios(login,rol,nombre,clave_hash) VALUES (?,?,?,?)',[login,role,name||login,hashPassword(password)])
 res.sendStatus(r.affectedRows?201:409)
})
// Actualizar nombre o clave del usuario que inicio sesion
app.put('/api/commercial/profile',async(req,res)=>{
 const {name,password}=req.body
 if(!name||typeof password!=='string'||password.length<10)return res.sendStatus(422)
 await database.execute('UPDATE usuarios SET nombre=?,clave_hash=? WHERE login=?',[name,hashPassword(password),req.user])
 for(const [id,s] of sessions)if(s.login===req.user)sessions.delete(id)
 res.json({ok:true})
})
app.get('/api/commercial/session',async(req,res)=>{
 await database.query('SELECT job_id FROM commercial_actual LIMIT 1');
 res.set('Cache-Control','no-store').json({role:req.role});
});
// Consulta y registro de costos reales de obras cerradas (base del comparador)
app.get('/api/commercial/actuals',async(req,res)=>{
 const {code,mode,unit}=req.query;
 if(typeof code!=='string'||typeof unit!=='string'||!['labor','materials'].includes(mode))return res.sendStatus(400);
 const [rows]=await database.execute(
   'SELECT * FROM commercial_actual WHERE service_code=? AND mode=? AND unit=? AND closed_on<=CURRENT_DATE ORDER BY closed_on DESC',
   [code,mode,unit]);
  const records=rows.map(toRecord)
 if(req.role!=='administrador'){
  const ids=new Map()
  for(const item of records){
   if(!ids.has(item.jobId))ids.set(item.jobId,'Referencia '+(ids.size+1))
   item.jobId=ids.get(item.jobId)
   delete item.lineId
  }
 }
 res.json(records);
});
app.put('/api/commercial/actuals',async(req,res)=>{
 if(req.role!=='administrador')return res.sendStatus(403);
 const values=poolValidation(req.body);
 if(!values)return res.sendStatus(422);
 const conn=await database.getConnection();
 try{
  await conn.beginTransaction();
  await conn.execute('INSERT INTO commercial_job(job_id) VALUES (?) ON DUPLICATE KEY UPDATE job_id=VALUES(job_id)',[values[0]]);
  await conn.execute(`INSERT INTO commercial_actual (job_id,line_id,service_code,mode,unit,closed_on,
    quantity,installation,pipe,difficulty,points,circuits,meters,material_cost,hours,hourly_rate,transport_cost,other_cost)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) AS incoming ON DUPLICATE KEY UPDATE
    closed_on=incoming.closed_on,quantity=incoming.quantity,installation=incoming.installation,
    pipe=incoming.pipe,difficulty=incoming.difficulty,points=incoming.points,circuits=incoming.circuits,
    meters=incoming.meters,material_cost=incoming.material_cost,hours=incoming.hours,
    hourly_rate=incoming.hourly_rate,transport_cost=incoming.transport_cost,other_cost=incoming.other_cost`,values);
  await conn.commit();
  res.json({saved:true});
 }catch(error){await conn.rollback();throw error;}
 finally{conn.release();}
});
// Archivos estaticos del frontend, portal publico de propuestas y manejo de errores
app.use('/api',(_req,res)=>res.sendStatus(404));
app.get('/propuesta',(_req,res)=>res.set({'Referrer-Policy':'no-referrer','Cache-Control':'no-store',
 'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}).sendFile('index.html',{root:resolve(process.env.LOCAL_DIST||'dist')}))
app.use(express.static(resolve(process.env.LOCAL_DIST||'dist')));
app.use((error,_req,res,_next)=>{
 if(error.status && error.status>=400 && error.status<500)return res.status(error.status).json({error:error.message})
 console.error(error.code??error.name);
 res.status(500).json({error:'Error de persistencia comercial'});
});
// Puerto separado solo para el portal publico detras de proxy HTTPS (Caddy)
const publicPort=process.env.PROPOSAL_PORTAL_PORT
if(publicPort){
 const port=Number(publicPort)
 if(!Number.isInteger(port)||port<1024||port>65535||port===Number(process.env.PORT??4173))throw Error('PROPOSAL_PORTAL_PORT debe ser un puerto local distinto del administrativo.')
 const gateway=createServer(publicPortal(app))
 await new Promise((ready,reject)=>gateway.once('error',reject).listen(port,'127.0.0.1',ready))
 console.log('Portal de revisión disponible para el proxy en 127.0.0.1:'+port)
}
app.listen(Number(process.env.PORT??4173),'127.0.0.1',()=>console.log('CalcuElectric comercial disponible en localhost.'));





