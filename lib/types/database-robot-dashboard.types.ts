export type RobotDashboardArgs = {
  p_site_id: string
  p_instance_ids: string[]
  p_include_avatar?: boolean
  p_include_nodes?: boolean
  p_include_counts?: boolean
  p_include_recent_assets?: boolean
  p_include_messages?: boolean
}

export type RobotDashboardMessage = {
  message: string
  created_at: string
  attachment_count: number
  attachment_name: string | null
}

export type RobotDashboardSummary = {
  instance_id: string
  avatar_path: string | null
  node_count: number | null
  workflow_count: number | null
  asset_count: number | null
  requirement_count: number | null
  recent_assets: Array<{
    id: string
    name: string | null
    file_path: string
    file_type: string
    created_at: string
  }> | null
  user_message: RobotDashboardMessage | null
  agent_message: RobotDashboardMessage | null
}