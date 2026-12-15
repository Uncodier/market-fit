import { Button } from '@/app/components/ui/button'
import { Progress } from '@/app/components/ui/progress'
import { assetKind } from '@/lib/canvas/source-formats'
import { canvasAssetLabel } from '@/lib/canvas/asset-label'
import { AssetTypeArtwork } from './ShelfTiles'
import styles from './shelf-tiles.module.css'

export type UploadTileState =
  | { phase: 'uploading'; percent: number | null }
  | { phase: 'saving' | 'finalizing' }
  | { phase: 'failed'; message: string; retryable: boolean }

export function AssetUploadTile({ file, state, onRetry }: { file: File; state: UploadTileState; onRetry?: () => void }) {
  const kind = assetKind(file.type), name = canvasAssetLabel(file.name, kind)
  const percent = state.phase === 'uploading' ? state.percent : null
  const label = state.phase === 'failed' ? state.message : state.phase === 'finalizing' ? 'Finalizing…'
    : state.phase === 'saving' ? 'Saving in this browser…' : percent === null ? 'Uploading…' : `Uploading ${percent}%`
  return <div className={styles.tile}>
    <div className={styles.poster} aria-hidden="true"><AssetTypeArtwork kind={kind} mime={file.type}/></div>
    <div className={styles.caption}>
      <span className={styles.name} title={name}>{name}</span>
      <span className="text-xs text-muted-foreground" role={state.phase === 'failed' ? 'alert' : undefined}>{label}</span>
      {state.phase !== 'failed' && <Progress className="mt-1 h-1.5" value={percent} aria-label={`${state.phase === 'saving' ? 'Save' : 'Upload'} progress for ${name}`}
        aria-valuetext={label} indicatorClassName={percent === null ? '!w-1/2 !translate-x-0 motion-safe:animate-pulse' : undefined} />}
      {state.phase === 'failed' && state.retryable && onRetry && <Button type="button" size="sm" variant="outline" onClick={onRetry}>Retry upload</Button>}
    </div>
  </div>
}