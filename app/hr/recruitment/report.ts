import { stages, type Workspace } from './model'

export const reportQuery = { section: 'Analytics', page: 1, search: '' } as const

// Project the same aggregate-only payload for the live action and local demos.
export function recruitmentSummary({ role, today, metrics, counts }: Workspace) {
  if (role !== 'owner' && role !== 'recruiter') throw new Error('Recruitment report unavailable')
  const { applications, scheduled, feedback, hires, avgDays, sent, accepted } = metrics
  const summary = {
    today, applications, scheduled, feedback, hires, avgDays,
    stages: stages.map(stage => ({ stage, count: counts[stage] ?? 0 })),
  }
  if (role === 'recruiter') return { ...summary, role } as const
  return {
    ...summary, role, sent, accepted, talent: counts.Talent ?? 0,
    acceptancePercent: sent ? Math.round(accepted / sent * 100) : null,
  } as const
}