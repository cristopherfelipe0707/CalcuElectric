import {useState} from 'react'
import {FilePlus2, Files, HardHat, Users, Package, Wallet, House, Settings, CircleHelp, Zap, Lamp, Plug, Cable, PanelsTopLeft, Wrench, List, MapPin} from 'lucide-react'
import {money} from '../data/catalog.js'

const links=[
 ['cotizador','Nuevo presupuesto',FilePlus2],['quotes','Mis presupuestos',Files],
 ['jobs','Mis trabajos',HardHat],['clients','Mis clientes',Users],
 ['materials','Materiales',Package],['profit','Mis ganancias',Wallet]
]
const help={
 dashboard:'Elija una de las seis opciones. Puede volver aquí con Inicio.',
 quotes:'Elija Aprobado en Estado para crear el trabajo. Ver / imprimir conserva su borrador.',
 jobs:'Asigne fecha y responsable. Al finalizar, anote lo que recibió sin IVA y los costos de cada servicio al pie de la página.',
 clients:'Use Agregar cliente para guardar los datos. Puede buscar por nombre.',
 materials:'Busque por nombre. Los valores son referencias por unidad.',
 profit:'Compare los cobros con los costos registrados. Revise aparte los gastos generales.',
 expenses:'Anote cada gasto una sola vez.'
}
// Barra superior y ayudas contextuales del modo guiado (paso a paso)
export function EasyHeader({page,step,go,toggle,dark,setDark,large,setLarge,query,setQuery}){
 const [panel,set]=useState('')
 const show=id=>set(panel===id?'':id)
 return <div className="easybar">
 <div className="walk"><button onClick={()=>{set('');go('dashboard')}}><House/> Inicio</button>
 {page!=='dashboard'&&page!=='cotizador'&&<button onClick={()=>go(page==='expenses'?'profit':'dashboard')}>← Volver</button>}
 <b>CalcuElectric</b><button onClick={()=>show('help')} aria-expanded={panel==='help'}><CircleHelp/> Ayuda</button>
 <button onClick={()=>show('settings')} aria-expanded={panel==='settings'}><Settings/> Configuración</button></div>
 {panel==='settings'&&<div className="walk"><button onClick={()=>setLarge(!large)}>{large?'Letra normal':'Aumentar letra'}</button><button onClick={()=>setDark(!dark)}>{dark?'Tema claro':'Tema oscuro'}</button><button onClick={toggle}>Modo avanzado</button></div>}
 {panel==='help'&&<p>{help[page]||['Seleccione un cliente o continúe sin cliente. El borrador se guarda '+(import.meta.env.VITE_COMMERCIAL_API==='true'?'en MySQL.':'en este navegador.'),'Elija quién compra los materiales. Si cambia la opción deberá volver a agregar los trabajos.','Elija una categoría y pulse Agregar en el servicio deseado.','Use + y − o escriba las cantidades. Cambiar el recorrido, diámetro o cable vuelve a calcular los materiales asociados.','Compare con trabajos anteriores si lo desea. Para obtener un PDF elija Guardar como PDF en la ventana de impresión.'][step-1]}</p>}
 {['quotes','clients','materials'].includes(page)&&<input aria-label="Buscar" placeholder="Buscar…" value={query} onChange={e=>setQuery(e.target.value)}/>}
 </div>
}
// Pantalla de inicio en modo guiado con accesos directos
export function Home({go,draft}){
 return <><div className="wizard"><strong>Modo sencillo{import.meta.env.VITE_COMMERCIAL_API==='true'&&sessionStorage.getItem('calc-local')?' · MySQL':''}</strong><h1>¿Qué desea hacer hoy?</h1></div>
 <div className="tiles home">{links.map(([id,label,Icon])=><button key={id} onClick={()=>go(id)}><Icon/>{draft&&id==='cotizador'?'Continuar presupuesto':label}</button>)}</div></>
}
// Selector rapido de categorias para armar la cotizacion sin buscar en listas largas
export function Categories({mode,pick}){
 const categories=[
 ['Iluminación',Lamp,/luminaria|luz|interruptor|punto/i],['Enchufes',Plug,/enchufe|punto/i],
 ['Circuitos',Zap,/circuito|cableado|línea|canalización/i],['Canalizaciones',Cable,/canalización/i],
 ['Tableros',PanelsTopLeft,true,'board'],['Reparaciones',Wrench,/reemplazo|visita/i],
 ['Empalmes',MapPin,true,'splice'],['Instalación completa',House,/./],
 ['Otros servicios',List,/./]
 ]
 if(mode==='materials')categories.push(['Materiales',Package,true,'materials'])
 return <div className="tiles">{categories.map(([name,Icon,pattern,tab='services'])=><button key={name} onClick={()=>pick(tab,pattern)}><Icon/>{name}</button>)}</div>
}
// Resumen de cobros y movimientos de dinero
export function PaymentSummary({data,go}){
 return <article className="panel"><h2>Cobros y costos por trabajo</h2>
 {data.jobs.filter(j=>['Finalizado','Pagado'].includes(j.status)).map(j=>{
 const lines=data.quotes.find(q=>q.id===j.quoteId)?.items||[]
 const records=Object.values(j.actualCosts||{})
 const cost=records.reduce((s,r)=>s+Object.values(r.costs).reduce((a,b)=>a+Number(b),0),0)
 const paid=j.received!==''&&j.received!=null
 return <p key={j.id}><b>{j.name}</b> · Recibido sin IVA {paid?money(j.received):'pendiente'} · Costos anotados {money(cost)} ({records.length} de {lines.filter(l=>!l.isMaterial).length} servicios) {paid&&records.length>0&&' · Saldo parcial '+money(j.received-cost)}</p>
 })}
 <p>El saldo parcial excluye los materiales en filas separadas y los gastos generales.</p>
 <button className="btn secondary" onClick={()=>go('expenses')}>Ver y anotar gastos</button></article>
}


