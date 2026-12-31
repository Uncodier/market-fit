"use client"

import { useMemo, useState } from 'react'
import { cloudViewerUrl } from './cloud-tool-deliverables'
import { useReceiptRead } from './use-cloud-tool-deliverables'
import { ZipViewer } from '@/app/components/simple-messages-view/components/ZipViewer'
import { FileText, Folder, ChevronDown, ChevronRight } from '@/app/components/ui/icons'

export interface CloudFileFolder {
  url: string
  title?: string | null
  name?: string
}

function groupFolders(url: string, files: CloudFileFolder[]) {
  const groups = new Map<string, { title?: string | null; name?: string; revisions: Map<number, string> }>()
  for (const file of [{ url } as CloudFileFolder, ...files]) {
    const normalized = cloudViewerUrl(file.url)
    const [path, query] = normalized?.split('?') ?? [file.url, '']
    const version = Number(new URLSearchParams(query).get('version'))
    const group = groups.get(path) ?? { title: null, revisions: new Map<number, string>() }
    if (!group.name && file.name) group.name = file.name
    if (!group.title && file.title) group.title = file.title
    if (!group.revisions.has(version)) group.revisions.set(version, normalized ?? file.url)
    groups.set(path, group)
  }
  return Array.from(groups, ([key, group]) => ({ key, title: group.title, name: group.name,
    revisions: [...group.revisions.entries()].sort(([a], [b]) => b - a),
  }))
}

export function CloudFilesViewer({ url, files, onFileSelect, className, toolbarTarget, filesToggleTarget, instanceId, siteId }: {
  instanceId?: string
  siteId?: string
  url: string
  files: CloudFileFolder[]
  onFileSelect?: (path: string) => void
  className?: string
  toolbarTarget?: HTMLElement | null
  filesToggleTarget?: HTMLElement | null
}) {
  const [chosenUrl, setChosenUrl] = useState<string | null>(null)
  const [collapsedKey, setCollapsedKey] = useState<string | null>(null)
  const [expandedFiles, setExpandedFiles] = useState<Record<string, boolean>>({})
  const { data, error, mutate, isValidating } = useReceiptRead(instanceId ?? null, siteId ?? null, false)
  const folders = useMemo(() => groupFolders(url, [...files, ...(data ?? [])]), [url, files, data])
  const selectedUrl = chosenUrl && folders.some(folder => folder.revisions.some(([, link]) => link === chosenUrl))
    ? chosenUrl : cloudViewerUrl(url) ?? url
  const select = (link: string) => {
    if (link !== selectedUrl) { setChosenUrl(link); onFileSelect?.('') }
  }
  const navigation = (tree: React.ReactNode, singleFileName?: string) => (
    <div className="space-y-1">
      <p className="px-2 py-2 text-xs font-medium text-muted-foreground">Files</p>
      {folders.map((file, index) => {
        const active = file.revisions.some(([, link]) => link === selectedUrl)
        if (file.revisions[0][0] > 0) {
          const title = file.name || (active && singleFileName) || file.title || `File ${index + 1}`
          const expanded = expandedFiles[file.key] ?? active
          const Chevron = expanded ? ChevronDown : ChevronRight
          return <div key={file.key}>
            <div className={`flex items-center rounded-md ${active ? 'bg-muted' : ''}`}>
              <button type="button" aria-label={`Versions of ${title}`} aria-expanded={expanded}
                onClick={() => setExpandedFiles(prev => ({ ...prev, [file.key]: !expanded }))}
                className="shrink-0 rounded p-1.5 hover:bg-muted"><Chevron size={14} /></button>
              <button type="button" title={title} aria-current={active ? 'page' : undefined}
                onClick={() => select(file.revisions[0][1])}
                className="flex min-w-0 flex-1 items-center !justify-start gap-1.5 rounded py-1.5 pr-2 text-left text-sm hover:bg-muted">
                <FileText size={14} className="!m-0 shrink-0" /><span className="min-w-0 truncate">{title}</span>
              </button>
            </div>
            {expanded && <div role="group" aria-label="Saved versions" className="ml-4 my-1 space-y-0.5 border-l border-border pl-2">
              {file.revisions.map(([version, link], i) => <button type="button" key={version}
                aria-pressed={link === selectedUrl} onClick={() => select(link)}
                className="flex w-full !justify-start rounded px-2 py-1 text-left text-xs text-muted-foreground hover:bg-muted/50 aria-pressed:bg-muted aria-pressed:text-foreground">
                Version {version}{i === 0 ? ' (latest)' : ''}
              </button>)}
            </div>}
          </div>
        }
        const expanded = active && collapsedKey !== file.key
        const Chevron = expanded ? ChevronDown : ChevronRight
        const title = file.title?.replace(/^File (\d+)$/, 'Delivery $1') || `Delivery ${index + 1}`
        return <div key={file.key}>
          <button type="button" aria-current={active ? 'page' : undefined} aria-expanded={expanded}
            onClick={() => {
              setCollapsedKey(active && expanded ? file.key : null)
              if (!active) select(file.revisions[0][1])
            }}
            className={`flex w-full min-w-0 items-center !justify-start gap-1.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? 'bg-muted text-foreground font-medium' : 'text-muted-foreground'}`}>
            <Chevron className="!m-0 h-3.5 w-3.5 shrink-0" />
            <Folder className="!m-0 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 truncate text-left" title={title}>{title}</span>
          </button>
          {expanded && <div className="ml-3.5 my-1 border-l border-border pl-1">
            {tree}
          </div>}
        </div>
      })}
    </div>
  )
  return <>
    {error && <p role="status" className="text-xs text-muted-foreground">File history unavailable.{' '}
      <button type="button" disabled={isValidating} onClick={() => void mutate()}>Retry</button></p>}
    <ZipViewer url={selectedUrl} className={className} onFileSelect={onFileSelect} folderNavigation={navigation} folderCount={folders.reduce((count, folder) => count + folder.revisions.length, 0)} toolbarTarget={toolbarTarget} filesToggleTarget={filesToggleTarget} />
  </>
}