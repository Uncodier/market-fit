import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { RobotDashboardScopeContext } from '@/app/context/robot-dashboard-scope'
import { ProcessGroupItem } from '@/app/components/simple-messages-view/components/ProcessGroupItem'
import { groupTimelineProcess } from '@/app/components/simple-messages-view/group-timeline-process'
import { useCloudToolDeliverables } from '@/app/robots/use-cloud-tool-deliverables'
import { useInstanceLogs } from '@/app/components/simple-messages-view/hooks/useInstanceLogs'

const params = new URLSearchParams(location.search)
const currentSiteId = params.get('site')
const activeRobotInstance = { id: params.get('instance'), site_id: currentSiteId, status: 'completed' }

function Chat({ onHistoryChange }) {
  const { logs, isLoadingLogs, loadInstanceLogs, expandedToolGroups, toggleToolGroup,
    collapsedToolDetails, toggleToolDetails } = useInstanceLogs({ activeRobotInstance, currentSiteId, onHistoryChange })
  const timeline = groupTimelineProcess(logs.map(data => ({ type: 'log', timestamp: data.created_at, data })))
  return <section aria-label="Chat history" aria-busy={isLoadingLogs}>
    {isLoadingLogs ? <p role="status">Loading history</p> : <ol>{timeline.map(({ type, data }) => type === 'process_group'
      ? <li key={data.groupId}><ProcessGroupItem group={data} selectedInstanceId={activeRobotInstance.id}
          isDarkMode={false} isExpanded={expandedToolGroups.has(data.groupId)} onToggleExpand={toggleToolGroup}
          collapsedToolDetails={collapsedToolDetails} onToggleToolDetails={toggleToolDetails} /></li>
      : <li key={data.id}>{data.message}</li>)}</ol>}
    <button onClick={() => void loadInstanceLogs()}>Refresh history</button>
  </section>
}

function Workspace() {
  const { files, observeLogs } = useCloudToolDeliverables(activeRobotInstance.id, currentSiteId)
  const [open, setOpen] = useState(false)
  return <main>
    <ul aria-label="Cloud files">{files.map(file => <li key={file.fileId}>{file.name}</li>)}</ul>
    <button onClick={() => setOpen(true)}>Open chat</button>
    {open && <Chat onHistoryChange={observeLogs} />}
  </main>
}

createRoot(document.getElementById('root')).render(
  <RobotDashboardScopeContext.Provider value={{ siteId: currentSiteId, actorId: 'fixture', revision: 1 }}>
    <Workspace />
  </RobotDashboardScopeContext.Provider>
)