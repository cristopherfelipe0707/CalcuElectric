import fs from 'node:fs'
import path from 'node:path'
import mysql from 'mysql2/promise'
import assert from 'node:assert/strict'
process.env.PLAYWRIGHT_BROWSERS_PATH=path.resolve('.local/browsers')
const {chromium,firefox}=await import('../.local/test/node_modules/playwright/index.mjs')
const base='http://127.0.0.1:5197',dir='.local/ensayo-3fn/'
const keys=JSON.parse(fs.readFileSync(dir+'acceso.json'))
const db=await mysql.createConnection({host:'127.0.0.1',port:33319,user:'calc_app',password:keys.db,database:'calcuelectric',serverPublicKey:fs.readFileSync(dir+'mysql/public_key.pem','utf8')})
const api=async(body)=>{
 const r=await fetch(base+'/api/commercial/workspace',{method:body?'PUT':'GET',headers:{Authorization:'Basic '+Buffer.from('administrador:'+keys.administrador).toString('base64'),'Content-Type':'application/json'},body:JSON.stringify(body)})
 assert.equal(r.status,200);return r.json()
}
const log=[],tag=Date.now()
async function test(engine,simple,n){
 const s=await api()
 const title='RNF04-'+tag+'-'+engine+'-'+simple+'-'+n
 assert(!s.draft?.quote?.items?.length||s.draft.quote.title.startsWith('RNF04-'),'Hay un borrador de prueba ajeno')
 const service=s.data.services.find(i=>i.unit==='Punto'&&i.labor>0)
 const parts=s.data.materials.slice(0,2).map(({code,name,price,unit})=>({code,name,price,unit,qty:1}))
 const cost=parts.reduce((a,i)=>a+i.price,0),price=service.labor+cost
 const items=Array.from({length:100},(_,i)=>({id:'prueba-'+i,code:service.code,name:service.name+' '+(i+1),qty:1,unit:'Punto',price,cost,mode:'materials',laborRate:service.labor,parts}))
 s.draft={quote:{title,items,clientId:s.data.clients[0].id,pricingMode:'materials',discount:0,tax:true,notes:''},step:4,tab:'services'}
 s.settings={simple,dark:false,large:false}
 await api(s)
 const b=await (engine==='Chrome'?chromium.launch({channel:'chrome'}):firefox.launch())
 const page=await b.newPage({viewport:{width:1366,height:768},locale:'es-CL'})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url().split('?')[0])})
 page.setDefaultTimeout(6000)
 const btn=name=>page.getByRole('button',{name}).first()
 const frames=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
 const measure=async(button)=>{
  const response=page.waitForResponse(r=>r.url().endsWith('/workspace')&&r.request().method()==='PUT')
  const start=performance.now()
  await button.click()
  const r=await response
  assert.equal(r.status(),200)
  await r.finished()
  await page.getByText('Guardado en MySQL',{exact:true}).waitFor()
  await frames()
  return Math.round(performance.now()-start)
 }
 try{
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:15000})
  await page.getByLabel('Usuario').fill('administrador')
  await page.getByLabel('Contraseña').fill(keys.administrador)
  await btn('Ingresar').click()
  const open=btn(simple?'Continuar presupuesto':'Nueva cotización')
  await open.waitFor()
  const start=performance.now()
  await open.click()
  const plus=page.getByRole('button',{name:/Sumar una unidad a/})
  await plus.first().waitFor()
  await frames()
  const load=Math.round(performance.now()-start)
  assert.equal(await plus.count(),100)
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
  const edit=await measure(plus.first())
  if(simple)await measure(btn('Revisar precio'))
  const save=await measure(btn('Guardar presupuesto'))
  const [[row]]=await db.execute('SELECT p.id,COUNT(DISTINCT d.linea) n,SUM(d.cantidad*d.precio) net FROM presupuestos p JOIN detalle_presupuestos d ON p.id=d.presupuesto WHERE titulo=? AND borrador=0 GROUP BY p.id',[title])
  assert.equal(row.n,100);assert.equal(+row.net,101*price)
  const [[detail]]=await db.execute('SELECT COUNT(*) n FROM insumos_punto WHERE presupuesto=?',[row.id])
  assert.equal(detail.n,200)
  const total=101*price+Math.round(101*price*0.19)
  await page.reload()
  await btn(simple?'Mis presupuestos':/^Presupuestos\b/).click()
  const tr=page.getByRole('row').filter({hasText:title})
  await tr.waitFor()
  assert((await tr.innerText()).includes(total.toLocaleString('es-CL')))
  await tr.getByRole('button',{name:'Ver / imprimir'}).click()
  await page.locator('.print-shell').waitFor()
  assert((await page.locator('.print-shell').innerText()).includes(total.toLocaleString('es-CL')))
  assert.equal(overflow,0)
  assert.deepEqual(errors,[])
  const result={engine,version:b.version(),simple,n,id:row.id,load,edit,save,overflow,total}
  console.log(result);log.push(result)
  fs.writeFileSync('qa/resultados-'+tag+'.json',JSON.stringify(log,null,2))
 }catch(e){console.log(errors,(await page.locator('body').innerText().catch(()=>'' )).slice(0,430));throw e}
 finally{await b.close()}
}
try{
 for(let n=1;n<=Number(process.argv[2]||3);n++)for(const engine of ['Firefox','Chrome'])for(const simple of [true,false])await test(engine,simple,n)
}finally{await db.end()}



