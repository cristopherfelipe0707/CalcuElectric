// Filtro para el puerto publico: deja pasar solo las rutas del portal de clientes
const publicReads = new Set(['/propuesta','/api/proposal-review','/api/proposal-review/pdf'])
const publicWrites = new Set(['/api/proposal-review','/api/proposal-review/view'])
const publicAsset = /^\/assets\/[a-zA-Z0-9_-]+\.(js|css|woff2)$/

export function publicPortal(handler) {
 return (req,res) => {
  const path = req.url.split('?',1)[0]
  const allowed = ((req.method==='GET'||req.method==='HEAD')&&(publicReads.has(path)||publicAsset.test(path))) ||
   (req.method==='POST'&&publicWrites.has(path))
  if(!allowed){
   res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'})
   res.end('No encontrado')
   return
  }
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  handler(req,res)
 }
}
