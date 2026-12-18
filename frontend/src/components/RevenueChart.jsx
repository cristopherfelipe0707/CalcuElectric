import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const money = value => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(value) || 0);

// Grafico de ingresos vs gastos en el panel principal (carga diferida con Recharts)
export default function RevenueChart({ data }) {
  return <ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{top:10,right:6,bottom:0,left:0}}><CartesianGrid stroke="#283648" strokeDasharray="3 4" vertical={false}/><XAxis dataKey="month" tick={{fill:'#8290a3',fontSize:10}} axisLine={false} tickLine={false}/><YAxis tick={{fill:'#8290a3',fontSize:9}} axisLine={false} tickLine={false} tickFormatter={v=>v>=1000000?`${(v/1000000).toFixed(1)}M`:`${Math.round(v/1000)}k`} width={38}/><Tooltip formatter={value=>money(value)} contentStyle={{background:'#101925',border:'1px solid #354258',borderRadius:8,fontSize:10,color:'#e6edf5'}}/><Bar dataKey="ingresos" fill="#c6f65b" radius={[3,3,0,0]} maxBarSize={22}/><Bar dataKey="costos" fill="#60a5fa" radius={[3,3,0,0]} maxBarSize={22}/></BarChart></ResponsiveContainer>;
}
