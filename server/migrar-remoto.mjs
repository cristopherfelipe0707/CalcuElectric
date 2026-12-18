// Aplica las migraciones SQL a una base MySQL remota (por ejemplo Filess.io).
// Uso CLI: node --env-file=.env server/migrar-remoto.mjs
// Es idempotente: todas las sentencias usan CREATE TABLE IF NOT EXISTS.
import {migrate} from './business.js'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import mysql from 'mysql2/promise'

// Conecta a MySQL remoto y ejecuta los scripts 001, 002 y 003 en orden
export async function migrateRemote(env=process.env){
 const {DB_HOST,DB_PORT,DB_NAME,DB_USER,DB_PASSWORD,DB_SSL,COMMERCIAL_ADMIN_PASSWORD,COMMERCIAL_TECH_PASSWORD}=env
 for(const [name,value] of Object.entries({DB_HOST,DB_NAME,DB_USER,DB_PASSWORD,COMMERCIAL_ADMIN_PASSWORD,COMMERCIAL_TECH_PASSWORD}))
  if(!value)throw Error('Falta la variable '+name+' en .env')

 const conn=await mysql.createConnection({
  host:DB_HOST,port:Number(DB_PORT??3306),user:DB_USER,password:DB_PASSWORD,database:DB_NAME,
  ssl:DB_SSL==='true'?{minVersion:'TLSv1.2'}:undefined,decimalNumbers:true,dateStrings:true,timezone:'Z'
 })
 const statements=file=>readFileSync(file,'utf8').split(';').filter(sql=>sql.trim())
 try{
  console.log('Conectado a',DB_HOST,'/',DB_NAME)
  for(const sql of statements('database/001_commercial.sql'))await conn.query(sql)
  await migrate(conn,readFileSync('database/002_negocio.sql','utf8'),[['administrador',COMMERCIAL_ADMIN_PASSWORD],['tecnico',COMMERCIAL_TECH_PASSWORD]])
  for(const sql of statements('database/003_aprobacion.sql'))await conn.query(sql)
  const [[{tablas}]]=await conn.query('SELECT COUNT(*) tablas FROM information_schema.tables WHERE table_schema=DATABASE()')
  console.log('Migración completa. Tablas en la base:',tablas)
  return tablas
 }finally{await conn.end()}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 await migrateRemote()
}
