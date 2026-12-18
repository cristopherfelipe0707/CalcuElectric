import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
process.env.PLAYWRIGHT_BROWSERS_PATH=path.resolve('.local/browsers')
const {chromium,firefox}=await import('../.local/test/node_modules/playwright/index.mjs')
const {administrador}=JSON.parse(readFileSync('.local/ensayo-3fn/acceso.json'))
const engine=process.argv[4]==='firefox'?'Firefox':'Chrome'
const browser=await (engine==='Firefox'?firefox.launch():chromium.launch({channel:'chrome'}))
const base='http://localhost:5197'
const browserErrors=[]
try {
 const desk=await browser.newPage()
 desk.setDefaultTimeout(9000)
 desk.on('pageerror',e=>browserErrors.push(e.message))
 await desk.goto(base)
 await desk.getByLabel('Usuario').fill('administrador')
 await desk.getByLabel('Contraseña').fill(administrador)
 await desk.getByRole('button',{name:'Ingresar'}).click()
 const quotes=desk.getByRole('button',{name:/^(Mis presupuestos|Presupuestos)/}).first()
 await quotes.waitFor()
 if(process.argv[3]==='sencillo'&&!(await desk.getByRole('button',{name:'Mis presupuestos'}).isVisible())){
  const toggle=desk.getByRole('button',{name:'Modo sencillo',exact:true}).first()
  await toggle.click()
  await desk.getByRole('button',{name:'Mis presupuestos'}).waitFor()
 }
 await quotes.click()
 await desk.getByText(/Enviar propuesta al cliente y ver respuestas/).click()
 await desk.locator('.proposal-panel .proposal-fields select').last().selectOption(process.argv[2])
 await desk.getByLabel('Vencimiento').fill(new Date(Date.now()+172800000).toISOString().slice(0,16))
 await desk.getByRole('button',{name:'Revisar antes de enviar'}).click()
 await desk.getByRole('button',{name:'Emitir y preparar envío'}).click()
 const link=desk.getByRole('link',{name:'Abrir enlace individual'})
 await link.waitFor()
 const mobile=await browser.newPage({viewport:{width:390,height:844},...(engine==='Chrome'?{isMobile:true,hasTouch:true}:{})})
 mobile.setDefaultTimeout(7000)
 mobile.on('pageerror',e=>browserErrors.push(e.message))
 await mobile.goto(await link.getAttribute('href'))
 await mobile.locator('.proposal-portal select').selectOption('aceptar')
 await mobile.getByLabel('Confirmo mi decisión para esta versión').check()
 await mobile.getByRole('button',{name:'Registrar decisión'}).click()
 await mobile.getByText(/Decisión registrada/).waitFor()
 assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
 const download=mobile.waitForEvent('download')
 await mobile.getByRole('button',{name:'Descargar PDF'}).click()
 assert.equal(await (await download).failure(),null)
 await desk.getByRole('button',{name:'Actualizar seguimiento'}).click()
 await desk.getByText(/Versión 1 · Aprobada/).waitFor()
 assert.deepEqual(browserErrors,[])
 console.log('A06 · '+engine+' '+browser.version()+' · '+(process.argv[3]||'modo existente')+' · emisión interna, aprobación a 390 px, PDF y seguimiento')
} finally {await browser.close()}
