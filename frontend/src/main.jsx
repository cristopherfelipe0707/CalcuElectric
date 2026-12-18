import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

import {localStart} from './components/Commercial.jsx'
import './easy.css'
import {start} from './services/workspace.js'
import {Access} from './components/Database.jsx'
import {ReviewPortal} from './components/Proposals.jsx'
// Punto de entrada: si entra por /propuesta carga el portal del cliente, si no arranca la app principal
const root=createRoot(document.getElementById('root'))
if(location.pathname==='/propuesta'){
 const key='calc-review:'+location.pathname
 const token=location.hash.slice(1)||sessionStorage.getItem(key)||''
 if(/^[A-Za-z0-9_-]{43}$/.test(token))sessionStorage.setItem(key,token)
 if(location.hash)history.replaceState(null,'',location.pathname)
 root.render(<ReviewPortal token={token}/>)
}else{
 Promise.resolve(localStart).then(start).then(()=>root.render(<React.StrictMode><App/></React.StrictMode>))
 .catch(e=>root.render(<Access message={e.message}/>))
}
