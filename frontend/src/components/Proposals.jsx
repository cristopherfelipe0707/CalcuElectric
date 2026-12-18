import {useEffect,useState} from 'react'
import {headers} from '../services/workspace.js'
import {money} from '../data/catalog.js'
import './proposals.css'

// Configuracion de estados, modos de aprobacion y canales de envio de propuestas
const prefix='/api/commercial/proposals'
const labels={pendiente:'Pendiente de aprobación',revision:'En revisión',parcial:'Parcialmente aprobada',aprobado:'Aprobada',
 rechazado:'Rechazada',cambios:'Modificación solicitada',vencido:'Vencida',cancelado:'Cancelada',reemplazado:'Reemplazada',orden:'Orden de trabajo creada'}
const modes={individual:'Individual',unanime:'Unánime',minimo:'Cantidad mínima',secuencial:'Secuencial'}
const channelNames={enlace:'Enlace directo',email:'Correo',whatsapp:'WhatsApp asistido',whatsapp_cloud:'WhatsApp Business',telegram:'Telegram'}
const channelStates={solicitado:'Intento registrado, confirmación pendiente',asistido:'Requiere confirmar en WhatsApp',enlace_generado:'Enlace preparado',simulado:'Prueba sin envío real',enviado:'Aceptado por el proveedor',entregado:'Entregado',leido:'Leído',error:'No se pudo enviar'}
const newPerson=(name='',email='')=>({nombre:name,email,telefono:'',chat:'',consentimiento:false})
const time=value=>new Date(value.replace(' ','T')+'Z').toLocaleString('es-CL')
async function request(url,body,auth=headers()) {
 const result=await fetch(url,{headers:auth,method:body?'POST':'GET',body:body&&JSON.stringify(body)})
 if(!result.ok) {
  const problem=await result.json().catch(()=>({}))
  throw Error(problem.error || 'No se pudo completar la operación.')
 }
 return result
}
async function savePdf(url,auth) {
 const blob=await (await request(url,null,auth)).blob()
 const link=document.createElement('a')
 link.href=URL.createObjectURL(blob)
 link.download='propuesta.pdf'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
function Lines({version:v}) {
 return <>
  <div className="proposal-lines" role="region" aria-label="Partidas" tabIndex={0}>
   <table className="data-table"><thead><tr><th>Servicio</th><th>Cantidad</th><th>Valor unitario</th></tr></thead>
    <tbody>{v.partidas.map((p,i)=><tr key={i}><td>{p.descripcion}</td><td>{p.cantidad} {p.unidad}</td><td>{money(p.precio)}</td></tr>)}</tbody>
   </table>
  </div>
  <dl className="proposal-totals">
   <div><dt>Subtotal</dt><dd>{money(v.subtotal)}</dd></div><div><dt>Descuento</dt><dd>{money(v.descuento)}</dd></div>
   <div><dt>IVA</dt><dd>{money(v.iva)}</dd></div><div><dt>Total</dt><dd>{money(v.total)}</dd></div>
  </dl>
 </>
}
// Portal publico que ve el cliente en /propuesta para revisar, descargar PDF y aprobar o rechazar
export function ReviewPortal({token}) {
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const [choice,setChoice]=useState(''),[notes,setNotes]=useState(''),[confirmed,setConfirmed]=useState(false)
 const auth={'Authorization':'Bearer '+token,'Content-Type':'application/json'}
 const act=async body=>{
  setError('');setBusy(true)
  try {setData(await (await request('/api/proposal-review',body,auth)).json())}
  catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 useEffect(()=>{
  if(!token){setError('Abre el enlace individual que recibiste.');return}
  request('/api/proposal-review/view',{},auth).catch(()=>{}).then(()=>act())
 },[token])
 return <main className="proposal-portal">
  {error&&<p role="alert">{error}</p>}
  {!data ? <h1>{busy?'Cargando propuesta…':'Revisión de propuesta'}</h1> : <>
   <header><p>{data.empresa}</p><h1>{data.titulo || 'Propuesta eléctrica'}</h1>
    <p>{data.propuesta} · Versión {data.numero} · {data.cliente}</p>
   </header>
   <p role="status"><strong>{labels[data.estado]}</strong> · {data.aprobaciones} de {data.responsables} responsables han aprobado</p>
   <p>Emitida {time(data.emitida)} · Vigente hasta {time(data.vence)}</p>
   {data.plazo&&<p>Plazo estimado {data.plazo}</p>}
   <Lines version={data}/>
   {data.condiciones&&<p className="proposal-notes">{data.condiciones}</p>}
   <p>{data.contacto_empresa}</p>
   <button className="btn secondary" onClick={()=>savePdf('/api/proposal-review/pdf',auth).catch(e=>setError(e.message))}>Descargar PDF</button>
   <h2>Respuesta de {data.responsable}</h2>
   {data.decision&&<p role="status">Decisión registrada · {data.decision.decision} · {data.decision.operacion}</p>}
   {data.puedeDecidir&&<form onSubmit={e=>{e.preventDefault();void act({decision:choice,observaciones:notes,confirmar:confirmed})}}>
    <label>Tu decisión<select required value={choice} onChange={e=>{setChoice(e.target.value);setConfirmed(false)}}>
     <option value="">Seleccionar</option><option value="aceptar">Aceptar</option><option value="rechazar">Rechazar</option><option value="cambios">Solicitar modificaciones</option>
    </select></label>
    <label>Observaciones<textarea required={choice==='cambios'} maxLength={1500} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
    <label className="proposal-check"><input type="checkbox" required checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo mi decisión para esta versión</label>
    <button className="btn primary" disabled={busy}>Registrar decisión</button>
   </form>}
  </>}
 </main>
}

// Vista interna para enviar propuestas, generar enlaces por responsable y ver el historial de respuestas
export function Proposals({data,admin}) {
 const [id,setId]=useState(''),[history,setHistory]=useState([]),[summary,setSummary]=useState([])
 const [smtp,setSmtp]=useState(''),[mode,setMode]=useState('individual'),[persons,setPersons]=useState([newPerson()])
 const [channels,setChannels]=useState(['enlace']),[preview,setPreview]=useState(null),[links,setLinks]=useState([])
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[filter,setFilter]=useState('')
 const [statusFilter,setStatusFilter]=useState('')
 const original=data.quotes.find(q=>q.id===id)
 const latest=history[0]
 const latestClosed=['aprobado','orden'].includes(latest?.estado)
 const sameClient=data.quotes.filter(q=>q.clientId&&q.clientId===original?.clientId)
 async function read(quoteId) {
  const overview=await (await request(prefix)).json()
  const detail=quoteId ? await (await request(prefix+'/'+encodeURIComponent(quoteId))).json() : {versiones:[]}
  setSummary(overview.propuestas)
  setSmtp(overview.correo)
  setHistory(detail.versiones)
 }
 useEffect(()=>{read('').catch(e=>setError(e.message))},[])
 async function run(operation) {
  setBusy(true);setError('')
  try {await operation()} catch(e){setError(e.message)}
  finally{setBusy(false)}
 }
 function select(quoteId) {
  setId(quoteId);setHistory([]);setPreview(null);setLinks([])
  const q=data.quotes.find(item=>item.id===quoteId)
  const c=data.clients.find(item=>item.id===q?.clientId)
  setPersons([newPerson(c?.name,c?.email)])
  void run(()=>read(quoteId))
 }
 const chooseChannel=(name,on)=>setChannels(previous=>on?[...previous,name]:previous.filter(c=>c!==name))
 const updatePerson=(i,key,value)=>setPersons(previous=>previous.map((p,n)=>n===i?{...p,[key]:value}:p))
 const visible=summary.filter(v=>(v.propuesta+' '+v.cliente).toLowerCase().includes(filter.toLowerCase())&&(!statusFilter||v.estado===statusFilter))
 return <section className="panel proposal-panel">
  <details><summary>Enviar propuesta al cliente y ver respuestas {summary.some(v=>v.avisos>0)&&'· Hay avisos'}</summary>
   <p>Correo {smtp==='prueba'?'en modo de prueba':'SMTP configurado para envío'}.</p>
   {error&&<p role="alert">{error}</p>}
   <div className="proposal-fields">
    <label>Buscar cliente o número<input value={filter} onChange={e=>setFilter(e.target.value)}/></label>
    <label>Estado comercial<select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">Todos</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label>Presupuesto<select disabled={busy} value={id} onChange={e=>select(e.target.value)}><option value="">Seleccionar</option>{data.quotes.map(q=><option key={q.id} value={q.id}>{q.id} · {q.title}</option>)}</select></label>
    <button className="btn secondary" disabled={busy} onClick={()=>run(()=>read(id))}>Actualizar seguimiento</button>
   </div>
   {visible.length>0&&<details><summary>Seguimiento comercial · {visible.length} versiones</summary>
    <p>{visible.filter(v=>['aprobado','orden'].includes(v.estado)).length} aprobadas · {visible.filter(v=>v.estado==='orden').length} órdenes · {money(visible.filter(v=>['aprobado','orden'].includes(v.estado)).reduce((sum,v)=>sum+v.total,0))} aprobados</p>
    <ul>{visible.map(v=><li key={v.id}><button className="text-link" disabled={busy} onClick={()=>select(v.propuesta)}>{v.propuesta} v{v.numero} · {v.cliente} · {labels[v.estado]} · {v.aprobaciones}/{v.responsables}</button></li>)}</ul>
   </details>}
   {original&&!original.clientId&&<p>Para emitir un enlace, guarda un presupuesto asociado al cliente.</p>}
   {original?.clientId&&!latestClosed&&(preview?<section>
    <h3>Confirmar emisión</h3>
    <p>{preview.responsables.map(p=>p.nombre).join(', ')} · {modes[preview.modalidad]} · {preview.canales.map(c=>channelNames[c]).join(', ')}</p>
    <p>Vigente hasta {new Date(preview.vence).toLocaleString('es-CL')} · {money(data.quotes.find(q=>q.id===preview.origen)?.total)}</p>
    {preview.mensaje&&<p className="proposal-notes">{preview.mensaje}</p>}
    <details><summary>Ver partidas incluidas</summary><ul>{data.quotes.find(q=>q.id===preview.origen)?.items.map(i=><li key={i.id}>{i.qty} {i.unit} · {i.name} · {money(i.price)} por unidad</li>)}</ul></details>
    {latest&&<p>La emisión de esta versión invalida los enlaces anteriores.</p>}
    <button className="btn secondary" onClick={()=>setPreview(null)}>Volver</button>
    <button className="btn primary" disabled={busy} onClick={()=>run(async()=>{
     const result=await (await request(prefix+'/'+encodeURIComponent(id),preview)).json()
     setLinks(result.entregas);setPreview(null);await read(id)
    })}>Emitir y preparar envío</button>
   </section>:<form onSubmit={e=>{
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    if(!channels.length){setError('Elige al menos un canal.');return}
    setPreview({...Object.fromEntries(f),vence:new Date(f.get('vence')).toISOString(),modalidad:mode,
     responsables:persons,canales:channels,anterior:latest?.id ?? null,pdf:f.has('pdf'),recordatorios:f.has('recordatorios')})
   }}>
    <div className="proposal-fields">
     <label>Documento de esta versión<select name="origen" defaultValue={id} key={id}>{sameClient.map(q=><option key={q.id} value={q.id}>{q.id} · {q.title} · {money(q.total)}</option>)}</select></label>
     <label>Vencimiento<input name="vence" type="datetime-local" required/></label>
     <label>Plazo estimado<input name="plazo" maxLength={180}/></label>
     <label>Modalidad<select value={mode} onChange={e=>{setMode(e.target.value);if(e.target.value==='individual')setPersons(p=>p.slice(0,1))}}>{Object.entries(modes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     {mode==='minimo'&&<label>Aprobaciones requeridas<input name="mínimos" type="number" min="1" max={persons.length} required/></label>}
    </div>
    {persons.map((p,i)=><fieldset key={i}><legend>Responsable {i+1}</legend><div className="proposal-fields">
     <label>Nombre<input value={p.nombre} required maxLength={180} onChange={e=>updatePerson(i,'nombre',e.target.value)}/></label>
     {channels.includes('email')&&<label>Correo<input type="email" required value={p.email} onChange={e=>updatePerson(i,'email',e.target.value)}/></label>}
     {(channels.includes('whatsapp')||channels.includes('whatsapp_cloud'))&&<label>Teléfono internacional<input required placeholder="+56912345678" value={p.telefono} onChange={e=>updatePerson(i,'telefono',e.target.value)}/></label>}
     {channels.includes('telegram')&&<label>Conversación autorizada<input required inputMode="numeric" value={p.chat} onChange={e=>updatePerson(i,'chat',e.target.value)}/></label>}
     {(channels.includes('email')||channels.includes('telegram')||channels.includes('whatsapp_cloud'))&&<label className="proposal-check"><input type="checkbox" required checked={p.consentimiento} onChange={e=>updatePerson(i,'consentimiento',e.target.checked)}/>Contacto autorizado</label>}
     {i>0&&<button className="btn secondary" type="button" onClick={()=>setPersons(list=>list.filter((_,n)=>i!==n))}>Quitar responsable {i+1}</button>}
    </div></fieldset>)}
    {mode!=='individual'&&persons.length<10&&<button className="btn secondary" type="button" onClick={()=>setPersons(list=>[...list,newPerson()])}>Agregar responsable</button>}
    <fieldset><legend>Canales</legend>
     {Object.entries(channelNames).map(([k,v])=><label className="proposal-check" key={k}><input type="checkbox" checked={channels.includes(k)} onChange={e=>chooseChannel(k,e.target.checked)}/>{v}</label>)}
     {channels.includes('email')&&<label className="proposal-check"><input name="pdf" type="checkbox"/> Adjuntar PDF al correo</label>}
    </fieldset>
    {channels.includes('email')&&<details><summary>Recordatorios por correo</summary>
     <label className="proposal-check"><input name="recordatorios" type="checkbox"/> Programar recordatorios</label>
     <div className="proposal-fields"><label>Horas desde emisión<input name="horasDespues" type="number" min="1" max="720" defaultValue="48"/></label>
     <label>Horas antes de vencer<input name="horasAntes" type="number" min="1" max="720" defaultValue="24"/></label></div>
    </details>}
    <label>Mensaje personalizado<textarea name="mensaje" maxLength={1500}/></label>
    <button className="btn primary" disabled={busy}>Revisar antes de enviar</button>
   </form>)}
   {links.map(person=><div key={person.id}><strong>{person.nombre}</strong> · <a href={person.url} target="_blank" rel="noreferrer">Abrir enlace individual</a>
    <ul>{person.resultados.map(r=><li key={r.canal}>{channelNames[r.canal]} · {channelStates[r.estado]} {r.enlace&&<a href={r.enlace} target="_blank" rel="noreferrer">Abrir WhatsApp</a>}</li>)}</ul>
   </div>)}
   {history.map(v=><details key={v.id}>
    <summary>Versión {v.numero} · {labels[v.estado]} · {money(v.total)}</summary>
    <button className="btn secondary" onClick={()=>run(()=>savePdf(prefix+'/version/'+v.id+'/pdf'))}>Descargar PDF</button>
    <button className="btn secondary" onClick={()=>run(async()=>{await request(prefix+'/version/'+v.id+'/seen',{});await read(id)})}>Marcar avisos como leídos</button>
    {['pendiente','revision','parcial','cambios'].includes(v.estado)&&
     <button className="btn secondary" disabled={busy} onClick={()=>{
      if(confirm('¿Cancelar la versión y cerrar sus enlaces?'))void run(async()=>{
       await request(prefix+'/version/'+v.id+'/cancel',{});setLinks([]);await read(id)
      })
     }}>Cancelar versión</button>}
    <Lines version={v}/>
    {v.responsables.map(p=><p key={p.id}>{p.nombre} · {p.decision||'Pendiente'} {p.observaciones&&' · '+p.observaciones}
     {!p.decision&&['pendiente','revision','parcial'].includes(v.estado)&&<>
      <button className="btn secondary" onClick={()=>run(async()=>{const r=await (await request(prefix+'/version/'+v.id+'/link/'+p.id,{})).json();setLinks([{id:p.id,nombre:p.nombre,url:r.url,resultados:[]}]);await read(id)})}>Renovar enlace</button>
      {v.envios.some(e=>e.nombre===p.nombre&&e.canal==='email')&&<button className="btn secondary" disabled={busy} onClick={()=>{
       if(confirm('¿Reenviar por correo? Se invalidará el enlace anterior.'))void run(async()=>{
        const r=await (await request(prefix+'/version/'+v.id+'/link/'+p.id,{reenviar:'email'})).json()
        setLinks([{id:p.id,nombre:p.nombre,url:r.url,resultados:r.resultados}]);await read(id)
       })
      }}>Reenviar por correo</button>}
      {!p.revocado&&<button className="btn secondary" onClick={()=>run(async()=>{await request(prefix+'/version/'+v.id+'/link/'+p.id,{revocar:true});setLinks([]);await read(id)})}>Revocar enlace</button>}
     </>}
    </p>)}
    {v.envios.length>0&&<ul>{v.envios.map((r,i)=><li key={i}>{r.nombre} · {channelNames[r.canal]} · {channelStates[r.estado]} · {time(r.fecha)}</li>)}</ul>}
    <details><summary>Historial de actividad y avisos</summary><ul>{v.eventos.map(e=><li key={e.id}>{time(e.fecha)} · {labels[e.tipo] || e.tipo}</li>)}</ul></details>
    {admin&&v.estado==='aprobado'&&<form onSubmit={e=>{
     e.preventDefault()
     const fields=Object.fromEntries(new FormData(e.currentTarget))
     if(!confirm('¿Crear la orden de trabajo para esta versión?'))return
     void run(async()=>{await request(prefix+'/version/'+v.id+'/order',fields);location.reload()})
    }}><label>Técnico responsable<input name="tecnico" required/></label><label>Fecha de inicio<input required type="date" name="fecha"/></label><button disabled={busy} className="btn primary">Crear orden de trabajo</button></form>}
   </details>)}
  </details>
 </section>
}
