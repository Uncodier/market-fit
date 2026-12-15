import { sortRobotInstances, splitVisibleInstances } from '@/lib/navigation/robots-instance'

export function robotHeaderWindow<T extends { id: string; status?: string; updated_at?: string; created_at?: string }>(
  tabInstances: T[], selected: string, maxVisibleTabs: number, loading: boolean,
) {
  const newTab = (tabInstances.length === 0 || loading) && selected === 'new'
  const measured = Number.isFinite(maxVisibleTabs)
  const limit = newTab ? maxVisibleTabs - 1 : maxVisibleTabs
  const { visible, hidden } = splitVisibleInstances(sortRobotInstances(tabInstances), selected, measured ? limit : 1)
  const overflowAvatars = hidden.slice(0, 3)
  // Infinity is the pre-measurement sentinel, not a request for every avatar on the site.
  const summaryIds = measured ? [...visible, ...overflowAvatars].map(row => row.id) : []
  return { visible, hidden, overflowAvatars, summaryIds }
}