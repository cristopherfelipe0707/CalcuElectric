// Suma de los 4 rubros de costo real y calculo de la mediana
export const costFields=['materials','labor','transport','extras'];
export const costTotal=parts=>costFields.reduce((sum,key)=>sum+Number(parts[key]??0),0);
export function median(values){
 const sorted=[...values].sort((a,b)=>a-b), middle=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}
// Puntaje de parecido entre el trabajo nuevo y un antecedente pasado (0 a 100)
const features=[['installation',15],['pipe',10],['difficulty',10],['points',10],['circuits',10],['meters',10],['quantity',20]];
export function similarity(target,record,now=Date.now()){
 let points=0;
 for(const [key,weight] of features){
   const a=target[key],b=record[key];
   if(a==null||a===''||b==null||b==='')continue;
   points+=weight*(typeof a==='number'?1-Math.min(1,Math.abs(a-b)/Math.max(1,a,b)):Number(a===b));
 }
 const age=Math.max(0,(now-Date.parse(record.date))/86400000);
 return Math.round(points+15*Math.max(0,1-age/730));
}
// Arma la recomendacion comercial usando la mediana de costos de trabajos parecidos
export function recommend(target,records,{margin=.25,extras=0,manual=null,now=Date.now()}={}){
 if(!Number.isFinite(margin)||margin<0||margin>=1)throw Error('El margen debe estar entre 0 y menos de 100%.');
 if(!(target.quantity>0)||!Number.isFinite(extras)||extras<0)throw Error('Revisa la cantidad y los gastos adicionales.');
 const comparable=records.filter(r=>r.finalized&&r.complete&&r.code===target.code&&r.mode===target.mode&&r.unit===target.unit&&Number.isFinite(r.quantity)&&r.quantity>0&&Number.isFinite(Date.parse(r.date))&&Date.parse(r.date)<=now&&costFields.every(key=>Number.isFinite(r.costs?.[key])&&r.costs[key]>=0))
 .map(r=>({...r,score:similarity(target,r,now),unitCost:costTotal(r.costs)/r.quantity}))
 .filter(r=>r.score>=45).sort((a,b)=>b.score-a.score||Date.parse(b.date)-Date.parse(a.date));
 const seen=new Set();
 const used=comparable.filter(r=>!seen.has(r.jobId)&&seen.add(r.jobId)).slice(0,10);
 const historical=used.length>=3;
 const hasManual=Number.isFinite(manual)&&manual>=0;
 const source=historical?'history':hasManual?'manual':'catalog';
 const cost=historical?median(used.map(r=>r.unitCost))*target.quantity+extras:hasManual?manual+extras:null;
 const unitPrice=cost==null?target.price:Math.ceil(cost/(1-margin)/target.quantity);
 const sale=unitPrice*target.quantity;
 return {source,used,median:historical?median(used.map(r=>r.unitCost)):null,cost,minimum:cost==null?null:Math.ceil(cost),unitPrice,sale,expectedMargin:cost!=null&&sale>0?(sale-cost)/sale:null};
}

// Reglas para avisar si faltan items tipicos (tableros, protecciones, puesta a tierra)
export const defaultRules=[
 ['traslado','Traslado y combustible','*'],['apoyo','Mano de obra adicional','*'],
 ['herramientas','Arriendo de herramientas','*'],['accesorios','Accesorios EMT','emt'],
 ['altura','Trabajo en altura','altura'],['excavacion','Excavación','subterráne|empalme|excavación'],
 ['fundaciones','Postes y fundaciones','poste|empalme'],['te1','Declaración TE1','tablero|empalme|te1'],
 ['distribuidora','Cargos de distribuidora','empalme']
].map(([id,label,match])=>({id,label,match,enabled:true}));
export function pendingRules(line,rules,decisions,included=[]){
 const description=[line.name,line.category,line.pipe].join(' ').toLowerCase();
 return rules.filter(r=>r.enabled&&!decisions[r.id]&&!included.includes(r.id)&&
   (r.match==='*'||r.match.split('|').some(term=>term&&description.includes(term.trim().toLowerCase()))));
}
// Simula escenarios de margen (-5%, objetivo y +5%)
export function scenarios(sale,costs,changes,goal){
 return [['Base',0],['Favorable',-1],['Desfavorable',1]].map(([name,direction])=>{
   const cost=costFields.reduce((sum,key)=>sum+costs[key]*(1+direction*changes[key]/100),0);
   const profit=sale-cost, margin=sale>0?profit/sale:null;
   return {name,cost,profit,margin,delta:cost-costTotal(costs),warning:profit<0?'Pérdida':margin==null||margin<goal?'Bajo el margen objetivo':''};
 });
}
