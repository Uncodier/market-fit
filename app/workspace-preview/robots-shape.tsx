import { ImprentaShape } from '@/app/components/skeletons/imprenta-shape'
import { RobotsPageSkeleton } from '@/app/components/skeletons/robots-page-skeleton'
import { WorkflowSkeleton } from '@/app/components/skeletons/workflow-skeleton'
import { ToolbarShape } from './ToolbarShape'

export default function RobotsShape({ mode }: { mode: string | null }) {
  if (mode !== 'workflow' && mode !== 'imprenta') return <div className="[&>div]:pt-0"><RobotsPageSkeleton /></div>
  return <div data-robots-shape={mode} className="flex h-full min-h-0 flex-col">
    <ToolbarShape />
    {mode === 'workflow' ? <WorkflowSkeleton /> : <ImprentaShape />}
  </div>
}