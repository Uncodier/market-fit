import { CanvasApiError, type CanvasTransport } from '@/lib/canvas/transport'

// Only a random operation ID survives a remount. Never store source or object context in browser storage.
const memory=new Map<string,string>()
export const confirmedRejection=(e:unknown)=>e instanceof CanvasApiError&&['version_conflict','patch_conflict','quota_exceeded','asset_unavailable','invalid_binding','archived','operation_mismatch'].includes(e.code)
export class CanvasOperationSlot {
  constructor(private scope:string) {}
  read() { try {return sessionStorage.getItem(this.scope)??memory.get(this.scope)}catch{return memory.get(this.scope)} }
  begin(id:string) { if(this.read())throw new Error('An earlier operation needs reconciliation.'); memory.set(this.scope,id);try{sessionStorage.setItem(this.scope,id)}catch{} }
  clear(id:string) { if(this.read()!==id)return;memory.delete(this.scope);try{sessionStorage.removeItem(this.scope)}catch{} }
  async recover(api:CanvasTransport,signal?:AbortSignal) {
    const id=this.read();if(!id)return
    try {const result=await api.getCanvasOperation(id,signal);if(!result)throw new Error('A previous operation is still unconfirmed. Check again before editing.');this.clear(id)}
    catch(e){if(confirmedRejection(e))this.clear(id);else throw e}
  }
}