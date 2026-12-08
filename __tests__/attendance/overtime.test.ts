import { classifyOvertime } from '@/lib/payroll/overtime'

const rule={ordinaryDailyMinutes:480,ordinaryWeeklyMinutes:2400,extraDailyCapMinutes:120,extraWeeklyCapMinutes:360}
const work=(day:string,hours:number,weekStart='2026-01-05',id=day)=>({id,day,weekStart,minutes:hours*60})
it('checks daily and weekly caps together across branches without reducing payable time',()=>{
  const {rows,total}=classifyOvertime([work('2026-01-05',10),work('2026-01-06',10),work('2026-01-07',6,undefined,'east'),work('2026-01-07',5,undefined,'west'),work('2026-01-08',9)],rule)
  expect(rows[3]).toMatchObject({extraMinutes:180,overDailyCapMinutes:60,overWeeklyCapMinutes:60,flaggedMinutes:60})
  expect(rows[4]).toMatchObject({extraMinutes:60,overDailyCapMinutes:0,overWeeklyCapMinutes:60,flaggedMinutes:60})
  expect(total).toEqual({ordinaryMinutes:32*60,extraMinutes:8*60,flaggedMinutes:120})
})
it('does not infer a daily overtime threshold from a flexible weekly contract',()=>{
  const {rows}=classifyOvertime([work('2026-01-05',9),work('2026-01-06',9),work('2026-01-07',9),work('2026-01-08',9),work('2026-01-09',6),work('2026-01-12',9,'2026-01-12')],{...rule,ordinaryDailyMinutes:null})
  expect(rows.map(r=>r.extraMinutes)).toEqual([0,0,0,0,120,0])
})
it('does not silently double count input or shift a contract week',()=>{
  const row=work('2026-01-05',8)
  expect(()=>classifyOvertime([row,row],rule)).toThrow('Invalid approved segment')
  expect(()=>classifyOvertime([row,work('2026-01-06',1,'2026-01-06')],rule)).toThrow('Invalid workweek')
})