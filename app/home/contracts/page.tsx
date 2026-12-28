'use client'

import {useState} from 'react'
import {Button} from '@/app/components/ui/button'
import {useAuthContext} from '@/app/components/auth/auth-provider'
import {download} from '@/app/contracts/signing/schema'
import {Read} from '@/app/contracts/workspace'
import {usePortalDemo} from '../demo-context'
import {copies,type BuyerCopy} from './actions'

function Agreements({actor}:{actor:string}) {
  const [offset,setOffset]=useState(0)
  const [error,setError]=useState(false)
  async function open(id:string) {
    const file=await copies(actor,0,id).catch(()=>null)
    if (file?.[0]?.pdf && file[0].id===id) {setError(false);download(file[0].pdf,'signed')}
    else setError(true)
  }
  return <section className="space-y-5">
    <h1 className="text-2xl font-semibold">Signed agreements</h1>
    <Read<BuyerCopy[]> key={offset} load={async()=>{
      const data=await copies(actor,offset,null)
      return data?{data}:{error:'Unable to verify access to signed copies.'}
    }}>{rows=><>
      {rows.length===0 && <p>No completed agreements for your verified buyer account.</p>}
      {rows.slice(0,20).map(row=><div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4" key={row.id}>
        <p>{row.title} · Revision {row.revision} · {row.completed_at.slice(0,10)}</p>
        <Button onClick={()=>open(row.id)}>Download signed PDF</Button>
      </div>)}
      {offset>0 && <Button variant="outline" onClick={()=>setOffset(offset-20)}>Previous</Button>}
      {rows.length>20 && <Button variant="outline" onClick={()=>setOffset(offset+20)}>Next</Button>}
    </>}</Read>
    {error && <p role="alert">Copy unavailable. Check your account or reopen your completion email.</p>}
  </section>
}
export default function ContractsHome() {
  const {user}=useAuthContext()
  const demo=usePortalDemo()
  return !demo && user ? <Agreements key={user.id} actor={user.id}/> : <p>Sign in to view your agreements.</p>
}