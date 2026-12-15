import type { CanvasRpcArgs } from '@/lib/canvas/contracts/rpc'
import type { Json } from './database.types'

export type CanvasDatabaseFunctions = { [K in keyof CanvasRpcArgs]: { Args: CanvasRpcArgs[K]; Returns: Json } }
type ReadOnlyTable<Row> = { Row: Row; Insert: never; Update: never; Relationships: [] }
type Geometry = { width: number | null; height: number | null; duration_ms: number | null }

/** Browser roles have no direct DML on these relations; all writes pass through atomic commands. */
export interface CanvasDatabaseTables {
  canvas_site_features: ReadOnlyTable<{ site_id: string; editor_enabled: boolean; assistant_enabled: boolean; media_enabled: boolean }>
  canvases: ReadOnlyTable<Geometry & { id: string; site_id: string; created_by_user_id: string; created_at: string;
    updated_at: string; title: string; head_version: number; archived_at: string | null; source_canvas_id: string | null; source_version: number | null }>
  canvas_versions: ReadOnlyTable<Geometry & { site_id: string; canvas_id: string; version: number; created_at: string;
    created_by_user_id: string; producer: 'editor' | 'agent'; change_kind: string; summary: string | null; title: string;
    source_html: string; sha256: string; bytes: number; runtime_version: string | null; template: string | null }>
  canvas_operations: ReadOnlyTable<{ site_id: string; actor_id: string; operation_id: string; input_hash: string; command: string;
    target_id: string | null; result_id: string | null; result_version: number | null; outcome: Json; created_at: string }>
}