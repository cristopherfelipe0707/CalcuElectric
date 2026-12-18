import {useState,useEffect} from 'react'
import {createId} from '../utils/id.js'
import {headers,observe,blocked,workspace,download} from '../services/workspace.js'
// Formulario de inicio de sesion cuando se entra al servidor sin el .bat
export function Access({message}){
 const [msg,setMsg]=useState(message)
 async function login(e){
  e.preventDefault()
  const form=new FormData(e.currentTarget)
  const token='Basic '+btoa(String.fromCharCode(...new TextEncoder().encode(form.get('login')+':'+form.get('password'))))
  const r=await fetch('/api/commercial/login',{method:'POST',headers:{Authorization:token}})
  if(!r.ok)return setMsg('Revisa el usuario y la contraseña.')
  sessionStorage.setItem('calc-local','Bearer '+(await r.json()).session)
  location.reload()
 }
 return <form className="panel db-access" onSubmit={login}><h1>CalcuElectric</h1><p>{msg}</p>
 <label>Usuario<input required name="login"/></label><label>Contraseña<input name="password" type="password" required/></label>
 <button className="btn primary">Ingresar</button><p>También puedes abrir el BAT en este equipo.</p></form>
}
// Vista "Mi cuenta": cambio de clave, creacion de usuarios, estado de MySQL y respaldo
export function Database(){
 const [users,list]=useState([])
 const refresh=async()=>{if(workspace.admin){
  const r=await fetch('/api/commercial/accounts',{headers:headers()})
  if(r.ok)list(await r.json())
 }}
 const change=async(u,role,active)=>{
  if(!confirm('¿Cambiar el acceso de '+u.login+'? Se cerrarán sus sesiones.'))return
  const r=await fetch('/api/commercial/accounts',{method:'PATCH',headers:headers(),body:JSON.stringify({login:u.login,role,active})})
  if(r.ok)await refresh()
 }
 const [status,set]=useState('MySQL conectado'),[msg,show]=useState('')
 useEffect(()=>observe(set),[])
 async function submit(e){
  e.preventDefault()
  const form=e.currentTarget
  const profile=form.name==='profile'
  const r=await fetch('/api/commercial/'+(profile?'profile':'accounts'),{method:profile?'PUT':'POST',headers:headers(),body:JSON.stringify(Object.fromEntries(new FormData(form)))})
  if(!r.ok)return show('Revisa los datos. El usuario debe ser único y la contraseña debe tener 10 caracteres como mínimo.')
  form.reset()
  if(profile){sessionStorage.removeItem('calc-local');location.reload()}
  else {show('Usuario creado.');await refresh()}
 }
 return <div className="db-strip">
 <span role="status">{status}</span>
 {status.startsWith('Sin guardar')&&<button onClick={download}>Descargar copia de rescate</button>}
 {workspace.legacy&&<p>Hay datos antiguos en este navegador. MySQL ya contiene registros. Se conservaron ambas copias sin mezclarlas.</p>}
 <details onToggle={e=>{if(e.currentTarget.open)void refresh()}}><summary>Mi cuenta · {workspace.user}</summary>
 <button className="btn secondary" onClick={async()=>{if(!blocked()){await fetch('/api/commercial/logout',{method:'POST',headers:headers()});sessionStorage.removeItem('calc-local');location.reload()}}}>Cerrar sesión</button>
 <form name="profile" onSubmit={submit}><label>Nombre<input name="name" required/></label><label>Nueva contraseña<input name="password" type="password" required minLength={10}/></label><button className="btn secondary">Actualizar mi perfil</button></form>
 {workspace.admin&&<form name="account" onSubmit={submit}><h3>Crear cuenta</h3><label>Usuario<input name="login" required pattern="[a-z0-9_\-]{3,40}"/></label><label>Perfil<select name="role"><option>tecnico</option><option>administrador</option></select></label><label>Contraseña inicial<input name="password" type="password" minLength={10} required/></label><button className="btn secondary">Crear usuario</button></form>}
 {users.filter(u=>u.login!==workspace.user&&u.login!=='administrador').map(u=><div className="commercial-actions" key={u.login}><strong>{u.login}</strong><select aria-label={'Perfil de '+u.login} value={u.rol} onChange={e=>change(u,e.target.value,!!u.activo)}><option>tecnico</option><option>administrador</option></select><button className="btn secondary" onClick={()=>change(u,u.rol,!u.activo)}>{u.activo?'Desactivar':'Activar'}</button></div>)}
 <p>{msg}</p></details></div>
}


// Registro de horas trabajadas por obra
export function Hours({data,persist}){
 function submit(e){
  e.preventDefault()
  const f=Object.fromEntries(new FormData(e.currentTarget))
  persist({...data,hours:[...data.hours,{...f,id:createId(),hours:+f.hours,hourly:+f.hourly}]})
  e.currentTarget.reset()
 }
 return <details className="panel"><summary>Registrar horas por trabajo</summary>
 <p>Control de tiempo. No se suma otra vez al costo real del servicio.</p>
 <form className="field-grid" onSubmit={submit}>
 <label className="field">Obra<select name="jobId" required><option value="">Elegir trabajo</option>{data.jobs.map(j=><option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
 <label className="field">Día<input type="date" required name="date"/></label>
 <label className="field">Horas trabajadas<input required name="hours" type="number" step=".001" min=".001" max="24"/></label>
 <label className="field">Valor hora<input required name="hourly" type="number" min="0"/></label>
 <button className="btn primary">Guardar horas</button></form>
 {data.hours.map(h=><p key={h.id}>{h.date} · {data.jobs.find(j=>j.id===h.jobId)?.name} · {h.hours} h × $ {h.hourly}</p>)}</details>
}
