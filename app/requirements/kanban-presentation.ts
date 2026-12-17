import type { Requirement, RequirementStatusType } from './types'
export type { Requirement, RequirementStatusType } from './types'

export const REQUIREMENT_STATUSES = [
  { id: 'backlog', name: 'Backlog' },
  { id: 'in-progress', name: 'In Progress' },
  { id: 'on-review', name: 'On Review' },
  { id: 'done', name: 'Done' },
  { id: 'validated', name: 'Validated' },
  { id: 'canceled', name: 'Canceled' }
] as const

// Colors for priorities
export const PRIORITY_COLORS: Record<string, string> = {
  'high': 'bg-red-50/60 text-red-600/70 dark:bg-red-900/20 dark:text-red-400/70 border border-red-200/30 dark:border-red-800/30',
  'medium': 'bg-yellow-50/60 text-yellow-600/70 dark:bg-yellow-900/20 dark:text-yellow-400/70 border border-yellow-200/30 dark:border-yellow-800/30',
  'low': 'bg-blue-50/60 text-blue-600/70 dark:bg-blue-900/20 dark:text-blue-400/70 border border-blue-200/30 dark:border-blue-800/30'
}

export interface RequirementFilters {
  priority: string[]
  status: string[]
  segments: string[]
  completionStatus: string[]
}

export interface KanbanViewProps {
  requirements: Requirement[]
  emptyTitle: string
  emptyDescription: string
  onUpdateRequirementStatus: (requirementId: string, newStatus: RequirementStatusType) => Promise<void>
  onGroupMove?: (id: string, field: 'priority' | 'type', target: string) => Promise<void>
  readOnly?: boolean
  segments: Array<{ id: string; name: string, description: string }>
  onRequirementClick: (requirement: Requirement, ordered?: Requirement[]) => void
  filters?: RequirementFilters
  onOpenFilters?: () => void
}

export const KanbanColumnStyles = `
.kanban-writing-mode-vertical {
  writing-mode: vertical-lr;
  text-orientation: mixed;
  transform: rotate(180deg);
  white-space: nowrap;
  letter-spacing: 0.1em;
}
`;

