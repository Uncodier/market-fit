import { useId, type DragEventHandler, type ReactNode } from 'react'
import { CanvasLayers, FileText, FileVideo, Image as ImageIcon, Speaker } from '@/app/components/ui/icons'
import type { CanvasAssetKind } from '@/lib/canvas/source-formats'
import styles from './shelf-tiles.module.css'

type TileProps = {
  name: string; label?: string; kind: string; detail?: string; selected?: boolean; disabled?: boolean
  onClick: () => void; onDoubleClick?: () => void; onDragStart?: DragEventHandler<HTMLButtonElement>; children: ReactNode
}

export function ShelfGrid({ children }: { children: ReactNode }) {
  return <div className={styles.grid}>{children}</div>
}

export function ShelfTile({ name, label, kind, detail, selected, disabled, onClick, onDoubleClick, onDragStart, children }: TileProps) {
  const id=useId()
  return <button type="button" className={styles.tile} aria-label={label ?? name} aria-describedby={detail?`${id}-kind ${id}-detail`:`${id}-kind`} aria-pressed={selected} disabled={disabled}
    title={detail ? `${name} · ${detail}` : name} draggable={!disabled && !!onDragStart}
    onDragStart={disabled ? undefined : onDragStart} onClick={onClick} onDoubleClick={onDoubleClick}>
    <span className={styles.poster} aria-hidden="true" data-kind={kind.toLowerCase()}>
      {children}<span id={`${id}-kind`} className={styles.badge}>{kind}</span>
    </span>
    <span className={styles.caption}><span className={styles.name}>{name}</span>
      {detail && <span id={`${id}-detail`} className={styles.detail}>{detail}</span>}
    </span>
  </button>
}

const icons = { image: ImageIcon, svg: CanvasLayers, video: FileVideo, audio: Speaker, file: FileText }

/** A format swatch, not a fabricated frame or waveform when bytes are unavailable. */
export function AssetTypeArtwork({ kind, mime }: { kind: CanvasAssetKind; mime?: string }) {
  const Icon = kind === 'font' ? null : icons[kind]
  return <span className={styles.swatch} data-kind={kind}>
    {Icon ? <Icon size={28}/> : <b>Aa</b>}
    {kind === 'file' && mime === 'application/pdf' && <small>PDF</small>}
  </span>
}