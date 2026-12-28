'use client'

import { useState, useTransition } from 'react'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { withdrawContact } from './actions'

export function WithdrawalForm({slug}:{slug:string}) {
  const [pending,start]=useTransition()
  const [done,setDone]=useState<boolean>()
  if (done) return <p role="status">Future contact permission has been withdrawn for this submission. Your current application has not been cancelled.</p>
  return <form method="post" className="grid gap-4" onSubmit={event=>{
    event.preventDefault()
    const code=new FormData(event.currentTarget).get('code')
    start(async()=>{
      try { setDone(await withdrawContact(slug,code)) } catch { setDone(false) }
    })
  }}>
    <label className="grid gap-2">Private withdrawal code
      <Input name="code" type="password" autoComplete="off" required minLength={64} maxLength={64} pattern="[a-f0-9]{64}"/>
    </label>
    {done===false && <p role="alert">Unable to confirm withdrawal. Check the code or contact the employer.</p>}
    <Button type="submit" disabled={pending}>Withdraw future contact permission</Button>
  </form>
}