import {workspace as sqlWorkspace} from '../services/workspace.js'
import {useEffect,useState} from 'react';
import {money} from '../data/catalog.js';
import {costFields, recommend, pendingRules, defaultRules, scenarios} from '../services/commercial.js';

// Etiquetas de costos y conexion automatica si viene el ticket #inicio= desde el .bat
const labels={materials:'Materiales',labor:'Mano de obra',transport:'Transporte',extras:'Otros costos directos'};
const zero=Object.fromEntries(costFields.map(key=>[key,0]));
function defaults(line){
 if(!line)return {}
 return {installation:/comercial/i.test(line.name)?'Comercial':'Domiciliaria',difficulty:'Baja',points:line.unit==='Punto'?Number(line.qty):0,circuits:line.circuits??0,meters:Number(line.routeMeters??(line.unit==='Metro'?line.qty:0)),pipe:/EMT/i.test(line.name)?'EMT':/PVC|conduit/i.test(line.name)?'PVC':'No aplica'}
}
const features={installation:'Tipo de instalación',pipe:'Canalización',difficulty:'Dificultad',points:'Puntos',circuits:'Circuitos',meters:'Metros'};
const choices={installation:['Domiciliaria','Comercial'],pipe:['No aplica','PVC','EMT'],difficulty:['Baja','Media','Alta']};
const percentage=value=>value==null?'—':(value*100).toFixed(1)+' %';
const remote=import.meta.env.VITE_COMMERCIAL_API==='true';
let authorization=remote?sessionStorage.getItem('calc-local')||'':'';
export const localStart=remote&&location.hash.startsWith('#inicio=')?connectLocal():null;
async function connectLocal(){
 const ticket=location.hash.slice(8);
 history.replaceState(null,'',location.pathname+location.search);
 const res=await fetch('/api/local/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})});
 if(!res.ok)throw Error('Abre nuevamente el BAT para conectar MySQL.');
 authorization='Bearer '+(await res.json()).session;
 sessionStorage.setItem('calc-local',authorization);
}
async function api(path,body,credentials=authorization){
 const headers={Authorization:credentials};
 if(body) headers['Content-Type']='application/json';
 const response=await fetch('/api/commercial/'+path,{headers,method:body?'PUT':'GET',body:body?JSON.stringify(body):undefined});
  if(response.status===401){
   if(credentials.startsWith('Bearer '))throw Error('Sesión vencida. Vuelve a abrir el BAT y usa la pestaña nueva.');
   throw Error('Ingresa credenciales comerciales válidas.');
 }
 if(response.status===403)throw Error('El perfil técnico tiene permiso de lectura.');
 if(!response.ok)throw Error('No se pudo completar la operación con MySQL.');
 return response.json();
}
function featureFields(values,change){
 return Object.entries(features).map(([key,label])=><label className="field" key={key}>{label}{choices[key]?
 <select value={values[key]??''} onChange={e=>change(key,e.target.value)}><option value="">Seleccionar</option>{choices[key].map(v=><option key={v}>{v}</option>)}</select>:
 <input type="number" min="0" step={key==="meters"?"any":"1"} value={values[key]??''} onChange={e=>change(key,e.target.value===''?'':Number(e.target.value))}/>}</label>);
}

// Pantalla para registrar los costos reales ejecutados de una partida o trabajo
export function ActualCosts({data,update,initialJob='',simple}){
 const [jobId,setJob]=useState(initialJob),[lineId,setLine]=useState(''),[fields,setFields]=useState({}),[message,setMessage]=useState('');
 const jobs=data.jobs.filter(job=>['Finalizado','Pagado'].includes(job.status));
 const job=jobs.find(j=>j.id===jobId),quote=data.quotes.find(q=>q.id===job?.quoteId);
 const items=(quote?.items??[]).filter(i=>!i.isMaterial);
 const line=items.find(i=>i.id===lineId);
 const change=(key,value)=>setFields(previous=>({...previous,[key]:value}));
 function pick(id){
   setLine(id);
   setFields(job?.actualCosts?.[id]??{quantity:items.find(i=>i.id===id)?.qty,date:'',hours:'',...(simple?defaults(items.find(i=>i.id===id)):{})});
 }
 async function save(event){
   event.preventDefault();
   const hourly=Number(fields.hourly), hours=Number(fields.hours);
   const costs={materials:Number(fields.materials),labor:hours*hourly,transport:Number(fields.transport),extras:Number(fields.extras)};
   if(!line||!fields.date||Date.parse(fields.date)>Date.now()||!(Number(fields.quantity)>0)||
      Object.keys(features).some(key=>fields[key]==null||fields[key]==='')||
      Object.values(costs).some(v=>!Number.isFinite(v)||v<0)){
     setMessage('Completa los costos, la fecha y las características de la partida. Ingresa 0 cuando no corresponda.');return;
   }
   const record={...fields,...Object.fromEntries(costFields.filter(k=>k!=='labor').map(k=>[k,costs[k]])),jobId,lineId,code:line.code,unit:line.unit,mode:line.mode,quantity:Number(fields.quantity),costs,finalized:true,complete:true};
   try{
     if(remote)await api('actuals',record);
     update('jobs',jobId,{actualCosts:{...job.actualCosts,[lineId]:record}});
     setMessage('Costo real guardado para esta partida.');
   }catch(error){setMessage(error.message);}
 }
 return <article className="panel commercial-panel"><h2>Anotar cuánto gasté por servicio</h2><CommercialAccess simple={simple}/>
 <div className="field-grid"><label className="field">Trabajo finalizado<select value={jobId} onChange={e=>{setJob(e.target.value);setLine('');setMessage('')}}><option value="">Elegir trabajo</option>{jobs.map(j=><option key={j.id} value={j.id}>{j.name}</option>)}</select></label>
 <label className="field">Servicio del presupuesto<select value={lineId} onChange={e=>pick(e.target.value)}><option value="">Elegir un servicio</option>{items.map((i,index)=><option key={i.id} value={i.id}>{index+1}. {i.name}</option>)}</select></label></div>
 {line&&<form onSubmit={save}><p>Registra solo importes atribuibles a esta partida. Distribuye los gastos compartidos antes de ingresarlos. Excluye de esta base los insumos que se cotizan en filas separadas.</p><div className="field-grid">
 <label className="field">Fecha de cierre<input required type="date" value={fields.date??''} onChange={e=>change('date',e.target.value)}/></label>
 {Object.entries({quantity:'Cantidad ejecutada',materials:'Materiales netos',hours:'Horas reales',hourly:'Costo por hora',transport:'Transporte asignado',extras:'Otros costos asignados'}).map(([key,label])=><label className="field" key={key}>{label}<input required type="number" min={key==='quantity'?.01:0} step="any" value={fields[key]??''} onChange={e=>change(key,e.target.value)}/></label>)}
 {featureFields(fields,change)}</div>{sqlWorkspace.admin===false?<p>El administrador registra los costos reales.</p>:<button className="btn primary">Guardar costo real</button>}</form>}
 <p role="status">{message}</p></article>;
}

// Panel de recomendacion de precio, reglas de omision y simulador de margen en la cotizacion
export function CommercialReview({data,quote,update,add,saveRules,simple}){
 const [id,setId]=useState(''),[settings,setSettings]=useState({margin:25,extras:0,manual:''});
 const [fields,setFields]=useState({}),[answer,setAnswer]=useState(null),[price,setPrice]=useState(''),[message,setMessage]=useState('');
 const [decisions,setDecisions]=useState({}),[amounts,setAmounts]=useState({});
 const [costs,setCosts]=useState(zero),[changes,setChanges]=useState({materials:10,labor:10,transport:10,extras:10});
 const entries=quote.items.filter(i=>!i.isMaterial).map(i=>i.parts?{...i,price:i.laborRate}:i),line=entries.find(i=>i.id===id);
 const rules=data.commercialRules??defaultRules;
 const decision=decisions[id]??{};
 const sale=Math.max(0,quote.items.reduce((sum,i)=>sum+i.qty*i.price,0)-Number(quote.discount||0));
 const goal=Number(settings.margin)/100;
 async function calculate(){
   try{
     const records=remote?await api('actuals?'+new URLSearchParams({code:line.code,mode:line.mode,unit:line.unit})):
       data.jobs.filter(j=>['Finalizado','Pagado'].includes(j.status)).flatMap(j=>Object.values(j.actualCosts??{}));
     const next=recommend({...line,...fields,quantity:Number(line.qty)},records,{margin:goal,extras:Number(settings.extras),manual:settings.manual===''?null:Number(settings.manual)});
     setAnswer({...next,lineId:id,quantity:line.qty,prior:line.price});setPrice(next.unitPrice);setMessage('');
   }catch(error){setMessage(error.message);setAnswer(null);}
 }
 const actionable=answer&&line&&answer.lineId===id&&answer.quantity===line.qty&&answer.prior===line.price;
 function decide(rule,value){
   if(value==='charge'){
     const amount=Number(amounts[rule.id]);
     if(!(amount>0))return;
     add({id:id+'-extra-'+rule.id,code:'EXTRA-'+rule.id,name:rule.label,unit:'Servicio',qty:1,price:amount,mode:'labor'});
   }
   setDecisions(previous=>({...previous,[id]:{...previous[id],[rule.id]:value}}));
 }
 return <article className="panel commercial-panel"><h2>Precio basado en trabajos anteriores</h2><CommercialAccess simple={simple}/>{simple&&<p>Opcional. Elija un servicio y revise los datos propuestos antes de comparar.</p>}<label className="field">Servicio a comparar<select value={id} onChange={e=>{setId(e.target.value);setAnswer(null);const picked=entries.find(i=>i.id===e.target.value);setFields(simple?defaults(picked):picked?{circuits:picked.circuits??'',meters:picked.routeMeters!=null&&picked.routeMeters!==''?Number(picked.routeMeters):picked.unit==='Metro'?Number(picked.qty):'',points:picked.unit==='Punto'?Number(picked.qty):'',pipe:/EMT/i.test(picked.name)?'EMT':/PVC|conduit/i.test(picked.name)?'PVC':''}:{});setMessage('')}}><option value="">Elegir un servicio</option>{entries.map((i,n)=><option value={i.id} key={i.id}>{n+1}. {i.name}</option>)}</select></label>
 {line&&<>{line.parts&&<p>La sugerencia ajusta solo la mano de obra. Los materiales se suman por separado.</p>}<div className="field-grid">{featureFields(fields,(key,value)=>{setFields({...fields,[key]:value});setAnswer(null)})}
 {Object.entries({margin:'Ganancia esperada sobre la venta (%)',extras:'Costo adicional de esta partida',manual:'Costo manual total si falta historial'}).map(([key,label])=><label className="field" key={key}>{label}<input type="number" min="0" max={key==='margin'?99.99:undefined} value={settings[key]} onChange={e=>{setSettings({...settings,[key]:e.target.value});setAnswer(null)}}/></label>)}</div>
 <button type="button" className="btn primary" onClick={calculate}>Consultar precio sugerido</button><p role="status">{message}</p>
 {actionable&&<section><p>{answer.source==='history'?'Precio basado en trabajos anteriores':'Historial insuficiente. Base: '+(answer.source==='manual'?'costo manual':'tarifa del presupuesto')}</p>
 <p>Tarifa habitual {money(line.laborRate!=null&&line.mode==='labor'?line.laborRate:line.price)} por unidad · Costo estimado {answer.cost==null?'sin estimación':money(answer.cost)} · Mínimo {answer.minimum==null?'—':money(answer.minimum)}</p>
 <p>Precio recomendado {money(answer.unitPrice)} por unidad · Total {money(answer.sale)} · Margen esperado {percentage(answer.expectedMargin)}</p>
 {!!answer.used.length&&<ul>{answer.used.map(r=><li key={r.jobId}>{r.jobId} · {r.date} · {money(r.unitCost)} por unidad · Similitud {r.score}/100</li>)}</ul>}
 <div className="commercial-actions"><label className="field">Precio neto unitario<input type="number" min="0" value={price} onChange={e=>setPrice(e.target.value)}/></label>
 <button className="btn primary" disabled={price===''||Number(price)<0} onClick={()=>{update(id,i=>({...i,...(i.parts?{laborRate:Number(price)}:{}),price:Number(price),commercialPrice:Number(price)}));setMessage('Precio aplicado: '+money(Number(price))+' por unidad.');setAnswer(null)}}>Usar precio sugerido</button><button className="btn secondary" onClick={()=>setAnswer(null)}>Mantener mi precio</button></div></section>}
 <h3>Posibles costos omitidos</h3>
 {pendingRules(line,rules,decision,line.includedCosts??[]).filter(r=>!quote.items.some(i=>i.id===id+'-extra-'+r.id)).map(rule=><div className="commercial-actions" key={rule.id}><strong>{rule.label}</strong><input aria-label={'Importe '+rule.label} type="number" min="1" placeholder="Monto neto" value={amounts[rule.id]??''} onChange={e=>setAmounts({...amounts,[rule.id]:e.target.value})}/><button className="btn secondary" disabled={!(Number(amounts[rule.id])>0)} onClick={()=>decide(rule,'charge')}>Agregar</button><button className="btn secondary" onClick={()=>decide(rule,'included')}>Ya incluido</button><button className="btn secondary" onClick={()=>decide(rule,'na')}>No corresponde</button></div>)}</>}
 {!simple&&<> <details><summary>Configurar reglas</summary><p>Usa * para todos los servicios o separa palabras de la categoría con |.</p>{rules.map(r=><label key={r.id} className="commercial-rule"><input type="checkbox" checked={r.enabled} onChange={e=>saveRules(rules.map(x=>x.id===r.id?{...x,enabled:e.target.checked}:x))}/> {r.label}<input aria-label={'Categorías de '+r.label} value={r.match} onChange={e=>saveRules(rules.map(x=>x.id===r.id?{...x,match:e.target.value}:x))}/></label>)}</details>
 <h3>Simulador del presupuesto</h3><p>Venta neta después de descuento {money(sale)}. Ingresa tus costos base y el porcentaje de variación de cada uno.</p>
 <div className="field-grid">{costFields.map(key=><div key={key}><label className="field">{labels[key]}<input type="number" min="0" value={costs[key]} onChange={e=>setCosts({...costs,[key]:Math.max(0,Number(e.target.value))})}/></label><label className="field">Variación de {labels[key].toLowerCase()} (%)<input type="number" min="0" max="100" value={changes[key]} onChange={e=>setChanges({...changes,[key]:Math.min(100,Math.max(0,Number(e.target.value)))})}/></label></div>)}</div>
 <div className="commercial-actions">{scenarios(sale,costs,changes,goal).map(r=><div key={r.name}><strong>{r.name}</strong><p>Costo {money(r.cost)} · Utilidad {money(r.profit)}</p><p>Margen {percentage(r.margin)} · Variación {money(r.delta)}</p>{r.warning&&<strong className="negative">{r.warning}</strong>}</div>)}</div></>}
 </article>;
}

// Controles para activar el modo guiado o cerrar sesion
function CommercialAccess({simple}){
 const [user,setUser]=useState('administrador'),[password,setPassword]=useState(''),[status,setStatus]=useState('');
 const [connection,setConnection]=useState(authorization?'Comprobando conexión…':'');
 const automatic=authorization.startsWith('Bearer ');
 useEffect(()=>{
   if(!remote||!authorization)return;
   let active=true;
   const check=()=>api('session').then(session=>{
     if(active)setConnection(automatic?'✓ Conectado automáticamente. No necesitas configurar nada.':'Conectado como '+session.role);
   }).catch(error=>{
     if(active)setConnection(error.message.includes('vencida')?error.message:'No se pudo conectar con el historial. Vuelve a abrir el BAT.');
   });
   check();
   window.addEventListener('focus',check);
   return ()=>{active=false;window.removeEventListener('focus',check)};
 },[automatic,authorization]);
   if(!remote)return null;
 async function login(event){
   event.preventDefault();
   const token='Basic '+btoa(String.fromCharCode(...new TextEncoder().encode(user+':'+password)));
   try{
     const session=await api('session',null,token);
     sessionStorage.removeItem('calc-local');authorization=token;
     setPassword('');
     setStatus('Conectado como '+session.role);
   }catch(error){setStatus(error.message);}
 }
 const notice=<p role="status">{connection||'Para conectarte automáticamente, abre Ejecutar ObraControl Pro.bat y usa la pestaña nueva.'}</p>;
 if(automatic)return notice;
 return <>{notice}<details><summary>{authorization?'Cambiar de perfil o cerrar sesión':'Iniciar sesión manualmente'}</summary><form onSubmit={login} className="commercial-actions">
 <label className="field">Perfil<select value={user} onChange={e=>setUser(e.target.value)}><option>administrador</option><option>tecnico</option></select></label>
 <label className="field">Contraseña comercial<input type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
 <button className="btn secondary">Conectar</button>
 <button className="btn secondary" type="button" onClick={()=>{sessionStorage.removeItem('calc-local');authorization='';setConnection('');setStatus('Sesión comercial cerrada')}}>Cerrar sesión</button>
 <span role="status">{status}</span></form></details></>;
}





