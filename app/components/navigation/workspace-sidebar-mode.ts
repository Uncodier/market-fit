export type WorkspaceSidebarMode = "hidden" | "compact" | "expanded"

export const WORKSPACE_SIDEBAR_MODE_KEY = "workspaceSidebarMode"

export const WORKSPACE_SIDEBAR_WIDTH: Record<WorkspaceSidebarMode, number> = {
  hidden: 0,
  compact: 64,
  expanded: 256,
}

// Only validated presentation values reach CSS. No workspace data is restored here.
export const SIDEBAR_PREPAINT_SCRIPT = `(function(){
  if(new URLSearchParams(location.search).get('artifact')==='true') document.documentElement.setAttribute('data-initial-artifact','');
  try{var m=localStorage.getItem('${WORKSPACE_SIDEBAR_MODE_KEY}');
    if(m==='expanded'||m==='compact') document.documentElement.style.setProperty('--workspace-pinned-width',(${JSON.stringify(WORKSPACE_SIDEBAR_WIDTH)})[m]+'px');
  }catch(e){}
})();`

export function readWorkspaceSidebarMode(value: string | null): WorkspaceSidebarMode {
  return value === "compact" || value === "expanded" ? value : "hidden"
}

export function nextWorkspaceSidebarMode(mode: WorkspaceSidebarMode): WorkspaceSidebarMode {
  return mode === "hidden" ? "compact" : mode === "compact" ? "expanded" : "hidden"
}

export const WORKSPACE_SIDEBAR_ACTION: Record<WorkspaceSidebarMode, string> = {
  hidden: "Pin compact sidebar",
  compact: "Expand sidebar",
  expanded: "Auto-hide sidebar",
}