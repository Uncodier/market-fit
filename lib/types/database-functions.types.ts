import type { AccountingDatabaseFunctions } from './database-accounting.types'
import type { CanvasDatabaseFunctions } from './database-canvas.types'
import type { BillingDatabaseFunctions } from './database-billing.types'
import type { MarketplaceDatabaseFunctions } from './database-marketplace.types'
import type { Json } from './database.types'
import type { RobotDashboardArgs, RobotDashboardSummary } from './database-robot-dashboard.types'

type ShareMember = { member_id: string; binding: string; acl_revision: number; display_name: string; explicit_access: boolean; inherited_access: boolean; can_grant: boolean }
type ShareDecision = { p_member_id: string; p_binding: string; p_expected_revision: number; p_granted: boolean }

export interface DatabaseFunctions<TSite> extends AccountingDatabaseFunctions, BillingDatabaseFunctions, MarketplaceDatabaseFunctions, CanvasDatabaseFunctions {
  get_robot_dashboard_summaries: { Args: RobotDashboardArgs; Returns: RobotDashboardSummary[] }
  read_my_shared_records: {
    Args: { p_site_id: string; p_after?: string | null }
    Returns: { record_id: string; title: string | null; body: string | null }[]
  }
  read_my_shared_categories: {
    Args: { p_site_id: string; p_after?: string | null }
    Returns: { category_id: string; title: string | null; body: string | null }[]
  }
  list_category_access_members: { Args: { p_category_id: string }; Returns: ShareMember[] }
  set_category_member_access: { Args: { p_category_id: string } & ShareDecision; Returns: undefined }
  list_record_access_members: {
    Args: { p_record_id: string }
    Returns: ShareMember[]
  }
  set_record_member_access: {
    Args: { p_record_id: string } & ShareDecision
    Returns: undefined
  }
  save_my_record_diagram: {
    Args: { p_actor_id: string; p_record_id: string; p_expected_revision: number; p_viewport: Json; p_nodes: Json; p_edges: Json }
    Returns: { revision: number; changed_node_ids: string[] }[]
  }
  list_instance_access_members: {
    Args: { p_instance_id: string }
    Returns: { user_id: string; display_name: string; has_access: boolean; explicit_access: boolean; can_manage: boolean }[]
  }
  set_instance_member_access: {
    Args: { p_instance_id: string; p_user_id: string; p_granted: boolean }
    Returns: undefined
  }
  notify_instance_mention: {
    Args: { p_instance_id: string; p_log_id: string; p_user_id: string; p_extend_access: boolean }
    Returns: undefined
  }
  pending_conversation_count: {
    Args: { p_site_id: string }
    Returns: number
  }
  moderate_pending_conversations: {
    Args: { p_site_id: string; p_action: 'accept' | 'reject'; p_selected_conversation_id?: string | null }
    Returns: Json
  }
  can_access_conversation_moderation: {
    Args: { p_site_id: string }
    Returns: boolean
  }
  is_bulk_chat_proposal: {
    Args: { message_role: string; metadata: Json }
    Returns: boolean
  }
  read_performance_report: {
    Args: { p_site_id: string; p_start: string; p_end: string; p_segment_id?: string | null }
    Returns: Json
  }
  record_relation_history_page: {
    Args: { p_category_id: string; p_field: string; p_target_id: string; p_after_id?: string | null }
    Returns: { id: string; site_id: string; category_id: string; title: string; description: string | null;
      data: Json; relations: Json; status: string; created_at: string; updated_at: string }[]
  }
  archive_site: {
    Args: { p_site_id: string; p_actor_id: string }
    Returns: boolean
  }
  records_many_links_ready_v1: {
    Args: Record<PropertyKey, never>
    Returns: boolean
  }
  records_multiselect_ready_v1: {
    Args: Record<PropertyKey, never>
    Returns: boolean
  }
  get_my_accessible_sites: {
    Args: Record<PropertyKey, never>
    Returns: TSite[]
  }
  read_workspace_screen_scope: {
    Args: { p_site_id: string }
    Returns: { actor_id: string; site_id: string; role: string; blocked_screens: string[]; location_restricted: boolean;
      canvas_features?: { editor: boolean; assistant: boolean; media: boolean; transcription?: boolean }; screen_assistant?: boolean } | null
  }
  current_user_site_role: {
    Args: { p_site_id: string }
    Returns: string | null
  }
  user_can: {
    Args: { p_site_id: string; p_command: string }
    Returns: boolean
  }
  get_my_site_capabilities: {
    Args: { p_site_id: string }
    Returns: {
      role: string | null
      is_owner: boolean
      select: boolean
      insert: boolean
      update: boolean
      delete: boolean
      can_select?: boolean
      can_insert?: boolean
      can_update?: boolean
      can_delete?: boolean
    }
  }
  mutate_sale_order_item_units: {
    Args: {
      p_site_id: string
      p_unit_ids: string[]
      p_operation: string
      p_assignee_id?: string | null
      p_status?: string | null
    }
    Returns: number
  }
}
