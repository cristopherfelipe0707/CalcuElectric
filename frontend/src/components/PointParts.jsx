import {money} from '../data/catalog.js'
import {pointPart} from '../services/pricing.js'

// Selector para agregar un material adicional al desglose de un punto electrico
export function AddPart({parts,catalog,change}) {
 const choices=catalog.filter(m=>!parts.some(p=>p.code===m.code))
 return <label className="part-pick">Agregar material al punto
   <select value="" onChange={e=>{
     const product=choices.find(m=>m.code===e.target.value)
     if(product)change([...parts,pointPart(product)])
   }}>
    <option value="">Elegir otro material…</option>
    {choices.map(m=><option key={m.code} value={m.code}>{m.name} · {money(m.price)} / {m.unit}</option>)}
   </select>
 </label>
}

// Fila editable de cada material incluido en el punto (cantidad, precio y eliminar)
export function PartRow({part,parts,change,count=1,reference}){
 const edit=patch=>change(parts.map(p=>p.code===part.code?{...p,...patch}:p))
 const total=Number((count*part.qty).toFixed(6))
 const label=(reference?'#'+reference+' · ':'')+part.name
 return <div className="part-row">
   <div><strong>{label}</strong><small>{count} × {part.qty} = {total} {part.unit}</small></div>
   <label>Cant. por punto<input aria-label={'Cantidad por punto de '+label} type="number" min="0.01" step="0.01" value={part.qty||''} onChange={e=>edit({qty:Math.max(0,Number(e.target.value))})}/></label>
   <label>Precio unitario<input aria-label={'Precio unitario de '+label} type="number" min="0" step="1" value={part.price} onChange={e=>edit({price:Math.max(0,Math.round(Number(e.target.value)))})}/></label>
   <strong>{money(total*part.price)}</strong>
   <button type="button" aria-label={'Quitar '+label} onClick={()=>{if(confirm('¿Quitar '+part.name+' de este punto?'))change(parts.filter(p=>p.code!==part.code))}}>Quitar</button>
 </div>
}
