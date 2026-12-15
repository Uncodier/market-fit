import { Button } from '@/app/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table'
import type { CanvasVersion } from '@/lib/canvas/contracts'

type Props = {
  versions: CanvasVersion[]
  selected: number | 'latest'
  loading: boolean
  onSelect: (version: number) => void
}

export function CanvasVersionsTable({ versions, selected, loading, onSelect }: Props) {
  return <div className="max-h-48 overflow-auto rounded-xl border bg-card shadow-sm">
    <Table aria-label="Saved versions" aria-busy={loading}>
      <TableHeader className="bg-muted/50">
        <TableRow>
          <TableHead scope="col" className="h-9 w-[4.5rem] px-2 text-xs">Version</TableHead>
          <TableHead scope="col" className="h-9 px-2 text-xs">Change</TableHead>
          <TableHead scope="col" className="h-9 w-[36%] px-2 text-xs">Saved</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {!versions.length && <TableRow><TableCell colSpan={3} className="py-3 text-center text-xs text-muted-foreground">
          {loading ? 'Loading versions…' : 'No versions to display.'}
        </TableCell></TableRow>}
        {versions.map(version => {
          const active = selected === version.version
          const date = new Date(version.created_at)
          return <TableRow key={version.version} data-state={active ? 'selected' : undefined}>
            <TableCell className="px-2 py-2">
              <Button type="button" size="sm" variant={active ? 'secondary' : 'outline'} className="max-w-full !px-2"
                aria-label={`Compare v${version.version}`} aria-pressed={active} onClick={() => onSelect(version.version)}>
                <span className="truncate">v{version.version}</span>
              </Button>
            </TableCell>
            <TableCell className="break-words px-2 py-2">
              <span className="block font-medium">{version.summary || version.change_kind}</span>
              {version.author_user_id && <span className="block truncate text-xs text-muted-foreground" title={version.author_user_id}>Author: {version.author_user_id}</span>}
            </TableCell>
            <TableCell className="px-2 py-2 text-xs">
              <time dateTime={version.created_at} title={date.toLocaleString()} className="block break-words">{date.toLocaleDateString()}</time>
              <span className="text-muted-foreground">{version.producer === 'agent' ? 'Agent' : 'Editor'}</span>
            </TableCell>
          </TableRow>
        })}
      </TableBody>
    </Table>
  </div>
}