import React, { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useMessageSending } from '@/app/components/simple-messages-view/hooks/useMessageSending'
import { actor, instance } from './providers'

// Deliberately no disabled state, retry logic, storage access or status effects here.
function Composer() {
  const messageRef = useRef('')
  const [accepted, setAccepted] = useState(false)
  const [returned, setReturned] = useState(0)
  const sending = useMessageSending({ actor, activeRobotInstance: instance, selectedActivity: 'ask',
    selectedContext: {}, skillSelection: { skill_mode: 'auto', skill_slugs: [] }, messageRef })
  const check = sending.turnStatus.check
  return <main>
    <label>Draft<input onChange={e => { messageRef.current = e.target.value }} /></label>
    <button onClick={async () => {
      await sending.handleSendMessage(() => setAccepted(true))
      setReturned(n => n + 1)
    }}>Send</button>
    <p id="accepted">{String(accepted)}</p>
    <p id="returned">{returned}</p>
    <p id="phase">{check?.phase ?? 'none'}</p>
    <p id="request">{check?.turn.requestId ?? ''}</p>
    <output id="notice" />
  </main>
}

createRoot(document.querySelector('#root')).render(<Composer />)