// Synthetic identities shared by the HR, clock, payroll and general-ledger previews.
// A fixture selector is never a grant of access to an employee or a real site.
const sites = {
  'demo-saas-en-123': { ns:1, employer:'Acme SaaS Demo', currency:'USD', branches:[['loc-saas-hq','HQ Remote']],
    roster:[['Morgan Reed','Customer success','Team lead'],['Avery Lane','Engineering','Support engineer'],['Jules Park','Engineering','Support engineer']] },
  'demo-ecom-es-456': { ns:2, employer:'Moda Rápida Demo', currency:'EUR', branches:[['loc-ecom-cdmx','Warehouse CDMX'],['loc-ecom-polanco','Store Polanco']],
    roster:[['Lucía Vega','Operaciones','Responsable de almacén'],['Diego Ríos','Ventas','Asesor de tienda'],['Noa Solís','Ventas','Asesora de tienda']] },
  'demo-habituall': { ns:3, employer:'Cowork Demo', currency:'MXN', branches:[['loc-hab-roma','Studio Roma'],['loc-hab-centro','Coworking Centro']],
    roster:[['Elena Luna','Comunidad','Coordinadora'],['Leo Mora','Recepción','Anfitrión'],['Inés Alba','Recepción','Anfitriona']] },
} as const

export function getWorkforceDemo(siteId: string | null | undefined, now = new Date()) {
  if (!siteId || !Object.hasOwn(sites, siteId)) return null
  const site = sites[siteId as keyof typeof sites]
  const day = (offset:number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()+offset)).toISOString().slice(0,10)
  const monday = -((now.getUTCDay()+6)%7)
  const id = (n:number) => `de00000${site.ns}-0000-4000-8000-${String(n).padStart(12,'0')}`
  const branches = site.branches.map(([id,name])=>({id,name}))
  const employees = site.roster.map(([name,department,title],index)=>({id:id(index+1), name, department, title,
    number:`EMP-${String(index+1).padStart(3,'0')}`, branchId:branches[index%branches.length].id,
    managerId:index===1?id(1):null, active:index<2 }))
  const closedStart = day(monday-14), draftStart = day(monday-7)
  return { siteId, employer:site.employer, currency:site.currency, branches, employees, today:day(0),
    draftStart,draftEnd:day(monday-1),closedStart,closedEnd:day(monday-8),paidOn:day(monday-7),
    closedRunId:id(Number(closedStart.replaceAll('-',''))+100000000), draftRunId:id(Number(draftStart.replaceAll('-',''))+100000000),
    closed:{gross:2000, withholding:200,net:1800,contribution:100,paidWages:900} }
}

export type WorkforceDemo = NonNullable<ReturnType<typeof getWorkforceDemo>>

/** The same approved intervals drive both the time review and the weekly payslip. */
export function demoApprovedWeek(demo:WorkforceDemo, start:string) {
  if (start !== demo.closedStart && start !== demo.draftStart) return []
  return demo.employees.filter(employee=>employee.active).flatMap((employee,index)=>Array.from({length:5},(_,i)=>{
    const day = new Date(Date.parse(`${start}T00:00:00Z`)+i*86400000).toISOString().slice(0,10)
    const missing = start===demo.draftStart && index===1 && i===4
    const suffix = `${employee.id}:${day}`
    return {employee,day,start:missing?null:`${day}T09:00:00Z`,end:`${day}T17:00:00Z`,approvedHours:missing?0:8,
      intervalId:missing?null:`demo-interval:${suffix}`,approvalId:missing?null:`demo-approval:${suffix}`}
  }))
}

export function isWorkforceDemoSite(siteId:string|null|undefined) {
  return !!siteId && Object.hasOwn(sites,siteId)
}