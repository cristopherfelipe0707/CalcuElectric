import { describe, expect, it } from 'vitest';
import { actualProfit, boardPrice, calculateTotals, suggestedPrice } from './pricing.js';

describe('motor comercial', () => {
  it('calcula 10 puntos sin materiales con IVA', () => {
    expect(calculateTotals([{ qty: 10, price: 35000 }])).toEqual({ subtotal: 350000, discount: 0, net: 350000, tax: 66500, total: 416500 });
  });
  it('calcula 10 puntos con materiales con IVA', () => {
    expect(calculateTotals([{ qty: 10, price: 50000 }])).toMatchObject({ subtotal: 500000, total: 595000 });
  });
  it('calcula cotización mixta', () => {
    expect(calculateTotals([{ qty: 2, price: 35000 }, { qty: 3, price: 50000 }]).net).toBe(220000);
  });
  it('calcula tableros monofásicos comerciales', () => {
    expect(boardPrice({ phase: 'mono', circuits: 4, materials: true })).toBe(220000);
    expect(boardPrice({ phase: 'mono', circuits: 8, materials: true })).toBe(340000);
    expect(boardPrice({ phase: 'mono', circuits: 8, materials: false })).toBe(160000);
  });
  it('sugiere precio según margen sobre venta', () => {
    expect(suggestedPrice(300000, 25)).toBe(400000);
  });
  it('refleja una pérdida como resultado negativo', () => {
    expect(actualProfit(350000, 400000)).toBe(-50000);
  });
  it('limita descuento, cantidades y no admite paquetes fuera del rango', () => {
    expect(calculateTotals([{ qty: -4, price: 35000 }], 999999).total).toBe(0);
    expect(boardPrice({ phase: 'mono', circuits: 3, materials: true })).toBeNull();
    expect(boardPrice({ phase: 'mono', circuits: 25, materials: true })).toBeNull();
  });
});

import {quoteGroups} from './pricing.js';
describe('orden de la cotización',()=>{
  it('separa el precio por punto y mantiene los tubos sin duplicar el neto',()=>{
    const items=[
      {id:'p',mode:'materials',price:50000,laborRate:35000,qty:2},
      {id:'t',mode:'materials',price:12000,pipeSpec:{},qty:7},
      {id:'b',isMaterial:true,parentRoute:'t',qty:3,price:790}
    ];
    const groups=quoteGroups(items);
    expect(groups.map(g=>g.total)).toEqual([154000,32370]);
    expect(groups[1].lines[1].reference).toBe(2);
    expect(groups.reduce((s,g)=>s+g.total,0)).toBe(calculateTotals(items).subtotal);
    expect(items[0].price).toBe(50000);
  });
  it('separa tableros y deja visibles las tarifas desconocidas o inconsistentes',()=>{
    const groups=quoteGroups([{code:'TAB-STD-MONO',circuits:4,price:220000,qty:1},
      {price:5000,qty:1},{laborRate:7000,price:6000,qty:1}]);
    expect(groups.map(g=>g.total)).toEqual([100000,120000,11000]);
  });
});

import {pricePoint,suggestedParts} from './pricing.js';
import {initialMaterials,initialServices} from '../data/catalog.js';
describe('materiales editables por punto',()=>{
  for(const service of initialServices.filter(s=>s.unit==='Punto')){
    it('reemplaza el paquete original en '+service.code,()=>{
      const parts=suggestedParts(service,initialMaterials);
      expect(parts).toHaveLength(2);
      const line=pricePoint({...service,id:'p',qty:2,mode:'materials'},parts,service.labor);
      expect(line.price).toBe(service.labor+parts[0].price+parts[1].price);
      const edited=pricePoint(line,[{...parts[0],qty:3,price:1000}],40000);
      const groups=quoteGroups([edited]);
      expect(groups.map(g=>g.total)).toEqual([80000,6000]);
      expect(groups[1].lines[0].qty).toBe(6);
      expect(calculateTotals([edited]).subtotal).toBe(86000);
      expect(pricePoint(edited,[]).price).toBe(40000);
      expect(parts[0].qty).toBe(1);
    });
  }
});
