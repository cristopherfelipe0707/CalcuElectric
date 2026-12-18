import {createHash, randomBytes} from 'node:crypto'

export const tokenHash = token => createHash('sha256').update(token).digest('hex')
export function newToken() {
 const token = randomBytes(32).toString('base64url')
 return {token, hash:tokenHash(token)}
}
export function approvalStatus(mode, minimum, decisions) {
 if(decisions.includes('cambios')) return 'cambios'
 if(decisions.includes('rechazar')) return 'rechazado'
 const accepted = decisions.filter(value => value === 'aceptar').length
 const required = mode === 'individual' ? 1 : mode === 'minimo' ? minimum : decisions.length
 return accepted >= required ? 'aprobado' : accepted ? 'parcial' : 'revision'
}
export function effectiveStatus(version, now = Date.now()) {
 const pending = ['pendiente','revision','parcial'].includes(version.estado)
 return pending && Date.parse(version.vence.replace(' ','T')+'Z') <= now ? 'vencido' : version.estado
}
export const openStatus = status => ['pendiente','revision','parcial'].includes(status)
