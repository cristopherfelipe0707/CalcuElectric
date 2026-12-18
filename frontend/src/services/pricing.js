// Calcula subtotal, descuento acotado, neto, IVA y total de la cotizacion
export function calculateTotals(items, discount = 0, taxRate = 0.19) {
  const subtotal = Math.round(items.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.price) || 0), 0));
  const appliedDiscount = Math.min(subtotal, Math.max(0, Number(discount) || 0));
  const net = subtotal - appliedDiscount;
  const tax = Math.round(net * Math.max(0, Number(taxRate) || 0));
  return { subtotal, discount: appliedDiscount, net, tax, total: net + tax };
}

// Precio de tableros mono y trifasicos (4 a 24 circuitos)
export function boardPrice({ phase = 'mono', circuits = 4, materials = true }) {
  const count = Number(circuits);
  if (!Number.isInteger(count) || count < 4 || count > 24) return null;
  const prices = {
    mono: { materials: [220000, 30000], labor: [100000, 15000] },
    tri: { materials: [420000, 40000], labor: [180000, 20000] }
  };
  const [base, extra] = prices[phase]?.[materials ? 'materials' : 'labor'] || [];
  if (base == null) return null;
  return base + (count - 4) * extra;
}

// Precio de venta segun costo y margen objetivo sobre la venta
export function suggestedPrice(cost, targetMarginPercent) {
  const base = Math.max(0, Number(cost) || 0);
  const margin = Number(targetMarginPercent) / 100;
  if (!Number.isFinite(margin) || margin < 0 || margin >= 1) return null;
  return Math.ceil(base / (1 - margin));
}

// Ganancia real comparando venta neta contra costo real
export function actualProfit(netSale, realCost) {
  return (Number(netSale) || 0) - (Number(realCost) || 0);
}

// Presentation only. The quote and commercial history keep one record per service.
// Separa las partidas en mano de obra y materiales para mostrar el desglose
export function quoteGroups(items, services = []) {
  const groups = ['Mano de obra', 'Materiales', 'Servicios pendientes de desglose']
    .map(title => ({ title, lines: [], total: 0 }));
  const parents = new Map(items.map((item, index) => [item.id, index + 1]));
  function add(group, item, price, extra = {}) {
    groups[group].lines.push({...item, price, ...extra});
    groups[group].total += price * item.qty;
  }
  items.forEach((item, index) => {
    const price = Number(item.price);
    if (item.isMaterial) {
      add(1, item, price, {reference: parents.get(item.parentRoute)});
      return;
    }
    const reference = index + 1;
    if (item.parts) {
      add(0,item,item.laborRate,{reference});
      for(const part of item.parts){
        add(1,{...part,id:item.id+'-'+part.code,qty:Number((item.qty*part.qty).toFixed(6))},part.price,
          {reference,isMaterial:true,point:item,part});
      }
      return;
    }
    if (item.pipeSpec || item.mode === 'labor') {
      add(0, item, price, {reference});
      return;
    }
    let labor = item.laborRate ?? services.find(s => s.code === item.code && s.withMaterials === price)?.labor;
    if (labor == null && ['TAB-STD-TRI','TAB-STD-MONO'].includes(item.code))
      labor = boardPrice({phase:item.code.endsWith('TRI')?'tri':'mono',circuits:item.circuits,materials:false});
    if (labor == null && item.code === 'CAN-PTO' && item.cost != null) labor = price - item.cost;
    if (labor == null || !Number.isFinite(Number(labor)) || labor < 0 || labor > price) {
      add(2, item, price, {pending:true,reference});
      return;
    }
    add(0, item, Number(labor), {reference, split:true, materialRate:price-labor});
    add(1, item, price-labor, {reference, component:true, isMaterial:true,
      name:'Materiales de '+item.name, routeMeters:null, conductorSection:null});
  });
  return groups.filter(group => group.lines.length);
}

// Materiales sugeridos por defecto segun el tipo de punto electrico
export function suggestedParts(service, catalog, mechanism='MAT-020') {
  const codes=[service.code==='ELE-002'?'MAT-029':'MAT-028',mechanism];
  return codes.map(code=>catalog.find(m=>m.code===code)).filter(Boolean).map(pointPart);
}

export function pointPart({code,name,price,unit}) {
  return {code,name,price:Number(price),unit,qty:1};
}

// Recalcula el precio unitario de un punto sumando mano de obra y sus materiales
export function pricePoint(line, parts, labor=line.laborRate) {
  const cost=parts.reduce((sum,p)=>sum+p.qty*p.price,0);
  return {...line,parts,laborRate:Number(labor),cost,price:Number(labor)+cost};
}

