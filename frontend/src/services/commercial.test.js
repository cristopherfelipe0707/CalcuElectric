import {describe,it,expect} from 'vitest';
import {median,recommend,pendingRules,defaultRules,scenarios} from './commercial.js';
import {poolValidation,toRecord} from '../../../server/commercial-data.js';

const target={code:'ELE-001',mode:'materials',unit:'Punto',quantity:1,price:35000,installation:'Domiciliaria',pipe:'PVC',difficulty:'Baja',points:1,circuits:0,meters:10};
const date='2026-12-01',now=Date.parse('2026-12-15');
const history=[27000,29000,34000].map((labor,index)=>({...target,jobId:'JOB-'+index,lineId:'L',date,finalized:true,complete:true,costs:{materials:0,labor,transport:0,extras:0}}));
describe('Motor comercial',()=>{
 it('calcula medianas pares e impares y reproduce el ejemplo de título',()=>{
   expect(median([8,4,2,6])).toBe(5);
   expect(recommend(target,history,{now,margin:.25})).toMatchObject({median:29000,cost:29000,minimum:29000,unitPrice:38667});
 });
 it('excluye modo, unidad, servicio, registros abiertos o incompletos',()=>{
   const alternatives=[{mode:'labor'},{unit:'Metro'},{code:'OTRO'},{finalized:false},{complete:false},{costs:{labor:500}}];
   const records=alternatives.map((patch,index)=>({...history[0],jobId:'ALT-'+index,...patch}));
   expect(recommend(target,[...records,...history],{now}).used).toHaveLength(3);
 });
 it('cuenta un antecedente por obra y conserva la tarifa sin historial suficiente',()=>{
   const result=recommend(target,[history[0],history[0],history[1]],{now});
   expect(result).toMatchObject({source:'catalog',unitPrice:35000,cost:null});
   expect(recommend(target,[],{now,manual:30000,extras:2000}).unitPrice).toBe(42667);
   expect(target.price).toBe(35000);
 });
 it('excluye reglas cubiertas, deshabilitadas o atendidas',()=>{
   const results=pendingRules({name:'Canalización EMT en altura'},defaultRules,{altura:'na'},['traslado']);
   expect(results.map(r=>r.id)).toContain('accesorios');
   expect(results.map(r=>r.id)).not.toContain('altura');
   expect(results.map(r=>r.id)).not.toContain('traslado');
   expect(pendingRules({name:'EMT'},[{id:'emt',enabled:false,match:'emt'}],{})).toEqual([]);
 });
 it('advierte pérdidas y calcula variación del costo',()=>{
   expect(scenarios(110,{labor:100,materials:0,transport:0,extras:0},{labor:20,materials:0,transport:0,extras:0},.2)[2]).toMatchObject({profit:-10,delta:20,warning:'Pérdida'});
 });
 it('valida costos reales y reconstruye horas por tarifa',()=>{
   expect(poolValidation({...history[0],hours:2,hourly:13500})).toHaveLength(18);
   expect(poolValidation({...history[0],quantity:0})).toBeNull();
   expect(toRecord({hours:2,hourly_rate:13500}).costs.labor).toBe(27000);
 });
});
