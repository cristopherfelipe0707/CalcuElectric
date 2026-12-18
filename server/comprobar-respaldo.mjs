// Ejecutar desde la raíz con el BAT abierto. Nunca reemplaza una base existente.
import fs from 'node:fs'
import {join} from 'node:path'
import mysql from 'mysql2/promise'
import assert from 'node:assert/strict'
const qa=process.argv.includes('--prueba')
const base=qa?'.local/ensayo-3fn':join(process.env.LOCALAPPDATA,'CalcuElectric')
const dir=join(base,'respaldos')
const file=fs.readdirSync(dir).filter(n=>/^mysql-datos-\d+\.json$/.test(n)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).at(-1)
if(!file)throw Error('Reabre el BAT después de importar para generar el primer respaldo con datos.')
const dump=JSON.parse(fs.readFileSync(join(dir,file),'utf8'))
const db=await mysql.createConnection({host:'127.0.0.1',port:qa?33319:33318,user:'root',password:JSON.parse(fs.readFileSync(join(base,'acceso.json'))).root,serverPublicKey:fs.readFileSync(join(base,'mysql/public_key.pem'),'utf8'),dateStrings:true})
const target='recuperacion_'+Date.now()
try{
 await db.query('CREATE DATABASE ?? CHARACTER SET utf8mb4',[target])
 await db.query('USE ??',[target])
 const tables=[]
 for(const path of ['database/001_commercial.sql','database/002_negocio.sql','database/003_aprobacion.sql']){
  for(const sql of fs.readFileSync(path,'utf8').split(';')){
   const name=sql.match(/CREATE TABLE IF NOT EXISTS (\w+)/)?.[1]
   if(name){await db.query(sql);tables.push(name)}
  }
 }
 assert(Object.keys(dump).every(name=>tables.includes(name)),'El respaldo contiene tablas desconocidas.')
 await db.beginTransaction()
 const sorted=rows=>rows.map(r=>JSON.stringify(r)).sort()
 let n=0
 for(const name of tables){
  const rows=dump[name] ?? []
  const fields=(await db.query('SHOW COLUMNS FROM ??',[name]))[0].map(f=>f.Field)
  for(let i=0;i<rows.length;i+=200)await db.query('INSERT INTO ?? (??) VALUES ?',[name,fields,rows.slice(i,i+200).map(r=>fields.map(f=>r[f]))])
  const restored=(await db.query('SELECT * FROM ??',[name]))[0]
  if(JSON.stringify(sorted(restored))!==JSON.stringify(sorted(rows)))throw Error('Contenido diferente en '+name)
  n+=rows.length
 }
 await db.commit()
 console.log(file,target,tables.length,'tablas verificadas,',n,'filas idénticas')
}catch(e){await db.rollback();console.error('Falló la validación en',target,e.code||e.message);process.exitCode=1}
finally{await db.end()}
