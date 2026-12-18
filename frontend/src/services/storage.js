import { initialMaterials, initialServices } from '../data/catalog.js';

// Persistencia local en el navegador (se usa cuando corre solo Vite sin API)
const seed = {services:initialServices,materials:initialMaterials,clients:[{id:'CLI-001',name:'Constructora Los Robles',rut:'76.123.456-7',phone:'+56 9 6123 4567',email:'contacto@losrobles.cl',commune:'Ñuñoa',address:'Av. Grecia 1840'}],jobs:[],quotes:[],expenses:[],hours:[]};
const KEY='obracontrol-demo-v1';
export function loadData(strict=false){try{const saved=JSON.parse(localStorage.getItem(KEY)||'{}');const savedMaterials=Array.isArray(saved.materials)?saved.materials.map(item=>{
 if (!['MAT-012','MAT-013'].includes(item.code)||item.unit!=='Tubo 6 m') return item;
 return {...item,name:item.name.replace('6 m','3 m'),unit:'Tubo 3 m',price:Math.round(item.price/2)};
}):seed.materials;const newCatalogItems=seed.materials.filter(item=>!savedMaterials.some(savedItem=>savedItem.code===item.code));const savedServices=Array.isArray(saved.services)?saved.services:seed.services;const additionalServices=seed.services.filter(item=>!savedServices.some(existing=>existing.code===item.code));return {...seed,...saved,services:[...savedServices,...additionalServices],materials:[...savedMaterials,...newCatalogItems]}}catch(e){if(strict)throw e;return seed}}
export function saveData(data){localStorage.setItem(KEY,JSON.stringify(data));}
