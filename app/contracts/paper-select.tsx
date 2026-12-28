import { paper, paperSize, type PaperSize } from './paper'

export function PaperSelect({ value, onChange }: { value:PaperSize; onChange:(size:PaperSize)=>void }) {
  return <label className="block space-y-2">Page size
    <select required className="block w-full rounded-md border bg-background px-3 py-2" value={value}
      onChange={event=>onChange(paperSize.parse(event.target.value))}>
      {paperSize.options.map(size=><option key={size} value={size}>{paper[size].label}</option>)}
    </select>
  </label>
}