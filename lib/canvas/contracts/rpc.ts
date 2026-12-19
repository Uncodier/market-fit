import type { CanvasCommand, CanvasCreateInput } from './index'
import type { CanvasMediaRpcArgs } from '../media/rpc-types'

export type CanvasDatabaseCommand = ({ action: 'create' } & CanvasCreateInput) | (CanvasCommand & { canvas_id: string })

/** PostgREST names/arguments shared by the web adapter and the generated-type registry.
 * Results are JSONB and are narrowed at runtime before crossing the HTTP boundary. */
export type CanvasRpcArgs = CanvasMediaRpcArgs & {
  read_canvas_features: { p_site_id: string }
  begin_native_canvas_speech: {
    p_site_id: string; p_instance_id: string; p_action_id: string; p_owner: string
    p_canvas_id: string; p_version: number; p_model: string; p_duration_ms: number
    p_source: { id: string; digest: string; mime: 'video/mp4' | 'video/webm'; bytes: number; object_id: string; object_version: string }
  }
  canvas_command: { p_site_id: string; p_command: CanvasDatabaseCommand; p_operation_id: string }
  canvas_operation: { p_site_id: string; p_operation_id: string }
  canvas_collection: {
    p_site_id: string; p_query: string; p_status: 'active' | 'archived'; p_before_id: string | null;
    p_before_updated_at: string | null; p_limit: number
  }
  canvas_snapshot: { p_site_id: string; p_canvas_id: string; p_version: number | null }
  canvas_history: { p_site_id: string; p_canvas_id: string; p_before_version: number | null; p_limit: number }
}