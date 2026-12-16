import type { Json } from './database.types'

export type InstanceHistoryViews = {
  instance_log_history: {
    Row: { id: string; site_id: string | null; instance_id: string | null; user_id: string | null;
      trusted_user_action: boolean; log_type: string; level: string; message: string | null; details: Json;
      tool_name: string | null; parent_log_id: string | null; created_at: string; details_deferred: boolean }
    Relationships: []
  }
  instance_log_file_receipts: {
    Row: { id: string; site_id: string | null; instance_id: string; created_at: string; file_id: string;
      name: string | null; version: number; archive_url: string | null; download_url: string | null }
    Relationships: []
  }
  instance_log_execution_details: {
    Row: { id: string; site_id: string; instance_id: string; message: string; log_type: string; tool_name: string | null;
      details: Json; tool_args: Json; tool_result: Json; screenshot_base64: string | null }
    Relationships: []
  }
}