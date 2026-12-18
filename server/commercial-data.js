// Valida los datos de costo real antes de guardarlos en commercial_actual
export function poolValidation(record){
 if(!record||record.finalized!==true||record.complete!==true)return null;
 const {jobId,lineId,code,mode,unit,date,quantity,installation,pipe,difficulty,points,circuits,meters,costs,hours,hourly}=record;
 const ids=[[jobId,80],[lineId,100],[code,150],[unit,40]];
 if(ids.some(([value,max])=>typeof value!=='string'||!value.trim()||value.length>max))return null;
 if(!['labor','materials'].includes(mode)||!['Domiciliaria','Comercial'].includes(installation)||
    !['No aplica','PVC','EMT'].includes(pipe)||!['Baja','Media','Alta'].includes(difficulty))return null;
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
    new Date(date).toISOString().slice(0,10)!==date||Date.parse(date)>Date.now())return null;
 const values=[quantity,points,circuits,meters,costs?.materials,Number(hours),Number(hourly),costs?.transport,costs?.extras];
 if(hours===''||hourly===''||quantity<=0||!Number.isInteger(points)||!Number.isInteger(circuits)||
    values.some(value=>!Number.isFinite(value)||value<0||value>=1e9))return null;
 return [jobId,lineId,code,mode,unit,date,quantity,installation,pipe,difficulty,...values.slice(1)];
}
// Convierte una fila de MySQL al formato que espera el comparador en el frontend
export function toRecord(row){
 return {jobId:row.job_id,lineId:row.line_id,code:row.service_code,mode:row.mode,unit:row.unit,
 date:row.closed_on,quantity:row.quantity,installation:row.installation,pipe:row.pipe,
 difficulty:row.difficulty,points:row.points,circuits:row.circuits,meters:row.meters,
 finalized:true,complete:true,costs:{materials:row.material_cost,labor:row.hours*row.hourly_rate,
 transport:row.transport_cost,extras:row.other_cost}};
}
