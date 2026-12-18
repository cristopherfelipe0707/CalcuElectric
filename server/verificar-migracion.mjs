import fs from 'node:fs'
import {join} from 'node:path'
import mysql from 'mysql2/promise'
const qa=process.argv.includes('--prueba')
const base=qa?'.local/ensayo-3fn':join(process.env.LOCALAPPDATA,'CalcuElectric')
const db=await mysql.createConnection({host:'127.0.0.1',port:qa?33319:33318,user:'calc_app',password:JSON.parse(fs.readFileSync(join(base,'acceso.json'))).db,database:'calcuelectric',serverPublicKey:fs.readFileSync(join(base,'mysql/public_key.pem'),'utf8'),dateStrings:true})
try{
 await db.beginTransaction()
 const [[{revision}]]=await db.query('SELECT revision FROM control_version WHERE id=1')
 const [tables]=await db.query("SHOW FULL TABLES WHERE Table_type='BASE TABLE'")
 console.log({revision,tablas:tables.length})
 const dump={}
 for(const t of tables){
  const name=Object.values(t)[0]
  dump[name]=(await db.query('SELECT * FROM ??',[name]))[0]
  console.log(name,dump[name].length)
 }
 console.log({borradores:dump.presupuestos.filter(q=>q.borrador).length,emitidos:dump.presupuestos.filter(q=>!q.borrador).length})
 await db.commit()
 if(revision>0&&process.argv.includes('--respaldar')){
  const file=join(base,'respaldos','mysql-datos-'+Math.floor(Date.now()/604800000)+'.json')
  if(!fs.existsSync(file))fs.writeFileSync(file,JSON.stringify(dump),{flag:'wx',mode:0o600})
 }
}finally{await db.end()}
