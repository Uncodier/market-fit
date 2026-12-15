import { useEffect, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { exportTimesheets } from './actions'
import { period } from './contract'
import { approvedCsv } from './csv'
import { useTimesheetCopy, TimesheetSection } from './presentation'

export function Export({ siteId }: { siteId: string }) {
  const { text } = useTimesheetCopy()
  const [from, setFrom] = useState('')
  const [through, setThrough] = useState('')
  const [message, setMessage] = useState<'exportEmpty' | 'exportError' | number | null>(null)
  const [busy, setBusy] = useState(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  async function download() {
    setBusy(true)
    setMessage(null)
    try {
      const rows = await exportTimesheets({ siteId, from, through })
      if (!active.current) return
      if (!rows.length) {
        setMessage('exportEmpty')
        return
      }
      const url = URL.createObjectURL(new Blob([approvedCsv(rows)], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `approved-time-${from}-${through}.csv`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setMessage(rows.length)
    } catch {
      setMessage('exportError')
    } finally {
      setBusy(false)
    }
  }

  return <TimesheetSection id="export" title={text('export')} description={text('exportHint')}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label>{text('from')}<Input type="date" value={from} disabled={busy} onChange={e => setFrom(e.target.value)}/></label>
      <label>{text('through')}<Input type="date" value={through} disabled={busy} onChange={e => setThrough(e.target.value)}/></label>
    </div>
    <div><Button size="sm" disabled={busy || !period.safeParse({ siteId, from, through }).success} onClick={download}>{text('download')}</Button></div>
    {message !== null && <p role={message === 'exportError' ? 'alert' : 'status'}>{typeof message === 'number' ? text('exportCount', { count: message }) : text(message)}</p>}
  </TimesheetSection>
}
