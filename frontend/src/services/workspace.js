import {loadData} from './storage.js'
// Sincroniza el estado de la app con el backend Express/MySQL (o localStorage en modo demo)
export const remote=import.meta.env.VITE_COMMERCIAL_API==='true'
let version=0, last='', pending, busy=false, error='', listener=()=>{}
export let workspace={}
let confirmed=new Map(),status='MySQL conectado'
function report(message){
 status=message
 listener(message)
}
// Arma las cabeceras con el token de sesion guardado en sessionStorage
export function headers(){
 return {'Content-Type':'application/json',Authorization:sessionStorage.getItem('calc-local')||''}
}
async function request(body){
 const response=await fetch('/api/commercial/workspace',{headers:headers(),method:body?'PUT':'GET',body:body&&JSON.stringify(body),cache:'no-store'})
 if(!response.ok){
  const problem=await response.json().catch(()=>({}))
  throw Error(problem.error||'No se pudo guardar o leer MySQL. Comprueba la sesión.')
 }
 return response.json()
}
// Carga inicial del espacio de trabajo y migracion de datos locales antiguos si hace falta
export async function start(){
 if(!remote)return
 if(!headers().Authorization)throw Error('Ingresa con tu cuenta o abre la aplicación desde el BAT.')
 workspace=await request()
 version=workspace.revision
 const marker='calc-import-v2'
 const previous=localStorage.getItem('obracontrol-demo-v1')
 const draft=localStorage.getItem('calc-draft')
 if(!version){
  if(!workspace.admin)throw Error('Abre primero la aplicación con el administrador local.')
  if(previous){
   const source=JSON.parse(previous)
   if(!source||Array.isArray(source)||typeof source!=='object'||['clients','jobs','quotes','expenses','hours','services','materials'].some(k=>k in source&&!Array.isArray(source[k])))throw Error('El formato de la copia anterior requiere revisión. No se importó.')
  }
  const first={data:loadData(true),draft:draft?JSON.parse(draft):null,settings:{
    simple:localStorage.getItem('calc-mode')!=='advanced',
    dark:localStorage.getItem('calc-dark')==='true',large:localStorage.getItem('calc-large')==='true'}}
  await request({...first,revision:0})
  workspace=await request()
  version=workspace.revision
  localStorage.setItem(marker,'ok')
 }else if(workspace.admin&&!localStorage.getItem(marker)&&(previous||draft)){
  workspace.legacy=true
 }
 confirmed=new Map(workspace.data.quotes.map(q=>[q.id,q.status]))
}
export function observe(fn){
 listener=fn
 fn(status)
 return ()=>{listener=()=>{}}
}
// Envia cambios al servidor en cola secuencial para evitar pisar revisiones
export function sync(state){
 if(!remote)return
 const raw=JSON.stringify(state)
 if(raw===last)return
 const init=!last
 last=raw
 if(init)return
 pending=state
 if(!error)void send()
}
async function send(){
 if(busy)return
 busy=true
 report('Guardando en MySQL…')
 try{
  while(pending){
   const snapshot=pending
   pending=null
   // Las partidas emitidas son inmutables. El servidor conserva las propuestas omitidas.
   const quotes=snapshot.data.quotes.filter(q=>!confirmed.has(q.id)||confirmed.get(q.id)!==q.status)
   const result=await request({...snapshot,data:{...snapshot.data,quotes},revision:version})
   for(const q of quotes)confirmed.set(q.id,q.status)
   version=result.revision
  }
  report('Guardado en MySQL')
 }catch(e){
  error=e.message
  report('Sin guardar · '+error)
 }finally{busy=false}
}
// Descarga un respaldo local en JSON del estado actual
export function download(){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([last],{type:'application/json'}))
 a.download='calcuelectric-rescate.json'
 a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
export function blocked(){return busy||!!pending||!!error}
if(remote)window.addEventListener('beforeunload',event=>{
 if(blocked()){event.preventDefault();event.returnValue=true}
})
