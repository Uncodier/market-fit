import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useCloudToolDeliverables } from '@/app/robots/use-cloud-tool-deliverables'
import { useInstanceLogs } from '@/app/components/simple-messages-view/hooks/useInstanceLogs'

const params = new URLSearchParams(location.search)
const currentSiteId = params.get('site')
const activeRobotInstance = { id: params.get('instance'), site_id: currentSiteId, status: 'completed' }

function Chat({ onHistoryChange }) {
  const { logs, isLoadingLogs, loadInstanceLogs } = useInstanceLogs({ activeRobotInstance, currentSiteId, onHistoryChange })
  return <section aria-label="Chat history" aria-busy={isLoadingLogs}>
    {isLoadingLogs ? <p role="status">Loading history</p> : <ol>{logs.map(log => <li key={log.id}>{log.message}</li>)}</ol>}
    <button onClick={() => void loadInstanceLogs()}>Refresh history</button>
  </section>
}

function Workspace() {
  const delivery = useCloudToolDeliverables(activeRobotInstance.id, currentSiteId)
  // Also run against the original passive SWR observer, which returned just the files.
  const files = Array.isArray(delivery) ? delivery : delivery.files
  const [open, setOpen] = useState(false)
  return <main>
    <ul aria-label="Cloud files">{files.map(file => <li key={file.fileId}>{file.name}</li>)}</ul>
    <button onClick={() => setOpen(true)}>Open chat</button>
    {open && <Chat onHistoryChange={delivery.observeLogs} />}
  </main>
}

createRoot(document.getElementById('root')).render(<Workspace />)