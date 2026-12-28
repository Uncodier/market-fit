import type { WorkforceDemo } from '@/lib/demo-data/workforce'
import { demoContracts } from '../contracts/demo'
import { candidateWorkspace, workspace, type Application, type Filters, type Opening } from './model'

type Offer = NonNullable<Application['offer']>

export function candidateDemo(demo:WorkforceDemo,candidate:string,application?:string) {
  const data=recruitmentDemo(demo,{section:'Overview',search:'',page:1})
  const submissions=data.rows.filter(row=>row.candidate===candidate && !row.erased)
  const row=application ? submissions.find(r=>r.id===application) : submissions[0]
  return row ? candidateWorkspace.parse({...data,submissions,rows:[row],total:1}) : null
}

export function recruitmentDemo(demo: WorkforceDemo, filters: Filters) {
  const { employees, today, branches, currency } = demo
  const id = (n: number) => `${employees[0].id.slice(0, -6)}${String(n + 100).padStart(6, '0')}`
  const day = (offset: number) => new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10)
  const contract = demoContracts(demo).find(c => c.employee_id === employees[0].id && c.status === 'active')
  const openings = [
    ['Customer support specialist', 'support', 'Open', demo.siteId==='demo-habituall' ? [
      'Help members feel at home at Studio Roma. You’ll be the first person they turn to when a meeting room booking changes, a guest arrives early or a new team moves in.',
      'What you’ll do\n- Welcome new members and walk them through the space.\n- Resolve booking and access questions in person and by email.\n- Work with the operations team to fix recurring issues and follow up with members.',
      'What you bring\n- Experience supporting customers in hospitality, retail or a shared workspace.\n- Clear written communication and a calm approach to busy days.',
    ].join('\n\n') : 'Help customers resolve product questions and share feedback with the team.'],
    ['Operations coordinator', 'operations', 'Open', demo.siteId==='demo-habituall' ?
      'Keep Coworking Centro running smoothly by coordinating room setups, team schedules and supplier visits. You’ll work with the front desk to prepare the space for events and make sure each shift has what it needs.' :
      'Coordinate schedules and daily operations across branches.'],
    ['Team lead', 'team-lead', 'Internal', 'Coach a team and plan staffing.'],
    ['Training specialist', 'training', 'Draft', 'Develop onboarding workshops and coach new colleagues.'],
    ['Community coordinator', 'community', 'Paused', 'Host team events and coordinate local partnerships.'],
    ['Service analyst', 'service', 'Closed', 'Track service quality and identify recurring issues.'],
  ] as const
  const jobs: Opening[] = openings.map(([title, slug, state, description], i) => {
    const branch = branches[i % branches.length]
    return {
      id: id(i), title, slug, state, description, department: employees[i % employees.length].department,
      branch: branch.id, branchName: branch.name, created:day(-35-i), location: branch.name, capacity: 2, filled: i === 2 ? 1 : 0, active: true, revision: id(10 + i),
    }
  })
  function interview(n: number, date: string, rating: number | null = null, cancelled = false) {
    return {
      id: id(n), starts: `${date}T12:00:00Z`, ends: `${date}T13:00:00Z`,
      interviewer: employees[1].id, cancelled, rating,
    }
  }
  function offer(n: number, state: Offer['state'], expires = day(5)): Offer {
    return { id: id(n), state, starts: day(14), expires, currency, unit: 'hourly', rate: 25 }
  }
  function entry(n: number, name: string, job: number | null, stage: Application['stage'], created: string,
    extra: Partial<Application> = {}): Application {
    return {
      id: id(n), candidate: id(n + 100), job: job === null ? null : id(job), name, stage, created,
      email: `${name.split(' ')[0].toLowerCase()}@example.test`, consent: true, version: 1,
      employee: null, contract: null, offer: null, interviews: [], closed_reason: null, ...extra,
    }
  }
  const all = [
    entry(20, 'Robin Ray', 0, 'Applied', today, { candidate: id(30) }),
    entry(21, 'Robin Ray', 1, 'Interview', day(-15), { candidate: id(30), interviews: [interview(53, demo.draftStart)] }),
    entry(22, 'Sam Bell', 0, 'Interview', day(-2), {
      candidate: id(31), interviews: [interview(54, day(1)), interview(56, day(2), null, true)],
    }),
    entry(23, 'Alex Lake', 0, 'Offer', day(-9), { candidate: id(32), offer: { ...offer(40, 'Accepted'), starts: today } }),
    entry(24, employees[0].name, 2, 'Hired', day(-30), {
      candidate: id(33), email: 'lead@example.test', employee: employees[0].id, contract: contract?.id ?? null,
      offer: { ...offer(41, 'Accepted', demo.closedStart), starts: demo.closedStart, rate: contract?.rate ?? 25 },
    }),
    entry(25, 'Jamie Reed', 1, 'Screening', day(-1)),
    entry(26, 'Drew Patel', 1, 'Rejected', day(-6), { closed_reason: 'The role requires experience with shift planning.' }),
    entry(27, 'Taylor Chen', 0, 'Withdrawn', day(-4), { closed_reason: 'No longer available for the required schedule.', consent: false }),
    entry(28, 'Noel Cruz', 1, 'Declined', day(-11), { offer: offer(42, 'Declined', day(-2)) }),
    entry(29, 'Riley Hall', 0, 'Offer', day(-14), { offer: offer(43, 'Expired', day(-1)) }),
    entry(60, 'Emery Park', null, 'Talent', day(-1)),
    entry(61, 'Harper Singh', 1, 'Interview', day(-8), { interviews: [interview(55, day(-3), 4)] }),
    entry(62, 'Jordan Grey', 1, 'Offer', day(-7), { offer: offer(44, 'Sent') }),
    entry(63, 'Casey Rivera', 0, 'Offer', day(-5), { offer: offer(45, 'Draft') }),
    entry(64, 'Kris Wong', 1, 'Offer', day(-8), { offer: offer(46, 'Approved') }),
  ].filter(row=>!filters.opening || row.job===filters.opening)
    .sort((a, b) => b.created.localeCompare(a.created) || b.id.localeCompare(a.id))

  const counts: Record<string, number> = {}
  for (const row of all) counts[row.stage] = (counts[row.stage] ?? 0) + 1
  const interviews = all.flatMap(row => row.interviews.filter(i => !i.cancelled))
  const offers = all.flatMap(row => row.offer ? [row.offer] : [])
  const metrics = {
    applications: all.filter(row => row.job).length,
    hires: counts.Hired ?? 0,
    avgDays: counts.Hired ? (Date.parse(demo.closedStart) - Date.parse(day(-30))) / 86400000 : null,
    accepted: offers.filter(o => o.state === 'Accepted').length,
    sent: offers.filter(o => ['Sent', 'Accepted', 'Declined', 'Expired'].includes(o.state)).length,
    feedback: interviews.filter(i => i.ends < today && i.rating === null).length,
    scheduled: interviews.filter(i => i.ends > today).length,
  }
  const search = filters.search.trim().toLowerCase()
  const matches = all.filter((row, i) => {
    if (filters.section === 'Jobs' || filters.section === 'Analytics') return false
    if (filters.section === 'Applications' && !row.job) return false
    if (filters.section === 'Interviews' && !row.interviews.some(slot => !slot.cancelled)) return false
    if (filters.section === 'Offers' && !row.offer) return false
    if (filters.section === 'Candidates' && all.findIndex(a => a.candidate === row.candidate && (!filters.job || a.job===filters.job)) !== i) return false
    if (filters.job && row.job !== filters.job) return false
    if (filters.stage && row.stage !== filters.stage) return false
    const title = jobs.find(j => j.id === row.job)?.title ?? ''
    return row.id === search || `${row.name} ${title} ${row.stage}`.toLowerCase().includes(search)
  })
  if (filters.sort==='oldest') matches.reverse()
  if (filters.sort==='name_asc' || filters.sort==='name_desc') {
    const direction=filters.sort==='name_asc'?1:-1
    matches.sort((a,b)=>direction*a.name.localeCompare(b.name))
  }
  const offset = (filters.page - 1) * 25
  return workspace.parse({
    role: 'owner', today, jobs:jobs.filter(j=>!filters.opening||j.id===filters.opening), counts, metrics, rows: matches.slice(offset, offset + 25), total: matches.length,
    portal: {
      slug: 'demo', name: demo.employer, about: demo.siteId==='demo-habituall' ?
        'We create shared workspaces in Mexico City where independent professionals and growing teams work side by side. Join the people who make each space feel like home.' :
        'Meet our team and explore open roles.',
      notice: 'Fictional data only.', published: true, talent: true, revision: id(50), retention: 365,
    },
  })
}