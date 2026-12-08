import { isDateOnly } from '@/lib/finance/due-date'

export interface WorkMinutes { id: string; day: string; weekStart: string; minutes: number }
export interface OvertimeRule {
  ordinaryDailyMinutes: number | null
  ordinaryWeeklyMinutes: number | null
  extraDailyCapMinutes: number | null
  extraWeeklyCapMinutes: number | null
}

/** One employee, one effective contract/rule, chronological approved segments from every branch.
 * Split at workday/week/rule boundaries first. Include earlier days of any partially covered week
 * before filtering to the pay period. This simple rule never counts the same minute twice.
 */
export function classifyOvertime(intervals: readonly WorkMinutes[], rule: OvertimeRule) {
  const limits = [rule.ordinaryDailyMinutes,rule.ordinaryWeeklyMinutes,rule.extraDailyCapMinutes,rule.extraWeeklyCapMinutes]
  if (limits.some(n => n !== null && (!Number.isSafeInteger(n) || n < 0))) throw new Error('Invalid overtime rule')
  const remaining = (limit:number|null, used:number) => limit === null ? Infinity : Math.max(0,limit-used)
  const seen=new Set<string>()
  let lastDay='',lastWeek='',dayOrdinary=0,weekOrdinary=0,dayExtra=0,weekExtra=0
  const total={ ordinaryMinutes:0, extraMinutes:0, flaggedMinutes:0 }
  const rows=intervals.map(row=>{
    const {id,day,weekStart,minutes}=row
    if(!id || seen.has(id) || !isDateOnly(day) || !isDateOnly(weekStart) || !Number.isSafeInteger(minutes) || minutes<=0 || minutes>1500 || day<lastDay) throw new Error('Invalid approved segment')
    const offset=Date.parse(day)-Date.parse(weekStart)
    if(offset<0 || offset>=7*86400000 || (lastWeek && weekStart!==lastWeek && Date.parse(weekStart)-Date.parse(lastWeek)<7*86400000)) throw new Error('Invalid workweek boundary')
    seen.add(id)
    if(weekStart!==lastWeek){weekOrdinary=0;weekExtra=0;lastWeek=weekStart}
    if(day!==lastDay){dayOrdinary=0;dayExtra=0;lastDay=day}
    const ordinaryMinutes=Math.min(minutes,remaining(rule.ordinaryDailyMinutes,dayOrdinary),remaining(rule.ordinaryWeeklyMinutes,weekOrdinary))
    const extraMinutes=minutes-ordinaryMinutes
    const overDailyCapMinutes=Math.max(0,extraMinutes-remaining(rule.extraDailyCapMinutes,dayExtra))
    const overWeeklyCapMinutes=Math.max(0,extraMinutes-remaining(rule.extraWeeklyCapMinutes,weekExtra))
    // Both limits are crossed on suffixes of this interval; their overlap is one incident.
    const flaggedMinutes=Math.max(overDailyCapMinutes,overWeeklyCapMinutes)
    dayOrdinary+=ordinaryMinutes;weekOrdinary+=ordinaryMinutes;dayExtra+=extraMinutes;weekExtra+=extraMinutes
    total.ordinaryMinutes+=ordinaryMinutes;total.extraMinutes+=extraMinutes;total.flaggedMinutes+=flaggedMinutes
    return {...row,ordinaryMinutes,extraMinutes,overDailyCapMinutes,overWeeklyCapMinutes,flaggedMinutes}
  })
  return {rows,total}
}