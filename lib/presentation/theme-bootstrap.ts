export type Theme = "light" | "dark" | "system"
export const THEME_STORAGE_KEY = "theme"
export const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)"
const IFRAME_THEME_KEY = "demo-iframe-theme"

function isExplicitTheme(value: string | null): value is "light" | "dark" {
  return value === "light" || value === "dark"
}

type StorageName = "localStorage" | "sessionStorage"

function readStoredTheme(storage: StorageName, key: string) {
  try {
    return window[storage].getItem(key)
  } catch {
    return null
  }
}

export function persistTheme(storage: StorageName, key: string, theme: Theme) {
  try {
    window[storage].setItem(key, theme)
  } catch {
    // A sandbox or privacy setting can block even access to the storage object.
  }
}

export function loadTheme(storageKey: string, fallback: Theme): Theme {
  const urlTheme = new URLSearchParams(window.location.search).get("theme")
  const embedded = window.self !== window.top
  if (isExplicitTheme(urlTheme)) {
    if (embedded) persistTheme("sessionStorage", IFRAME_THEME_KEY, urlTheme)
    else persistTheme("localStorage", storageKey, urlTheme)
    return urlTheme
  }
  if (embedded) {
    const session = readStoredTheme("sessionStorage", IFRAME_THEME_KEY)
    if (isExplicitTheme(session)) return session
  }
  const stored = readStoredTheme("localStorage", storageKey)
  return isExplicitTheme(stored) || stored === "system" ? stored : fallback
}

// Parser-blocking head script: only source constants go into the HTML, never
// request values or stringified bundle functions. Tests run both startup paths.
export const THEME_BOOTSTRAP_SCRIPT = `(function(){
  function explicit(t){return t==='dark'||t==='light'}
  function read(area,key){try{return window[area].getItem(key)}catch(e){return null}}
  var t=new URLSearchParams(window.location.search).get('theme'), embedded=window.self!==window.top;
  if(explicit(t)){
    try{if(embedded)window.sessionStorage.setItem('${IFRAME_THEME_KEY}',t);else window.localStorage.setItem('${THEME_STORAGE_KEY}',t)}catch(e){}
  }else{
    t=embedded&&read('sessionStorage','${IFRAME_THEME_KEY}');
    if(!explicit(t))t=read('localStorage','${THEME_STORAGE_KEY}');
    if(!explicit(t))t=window.matchMedia&&window.matchMedia('${SYSTEM_DARK_QUERY}').matches?'dark':'light';
  }
  var classes=document.documentElement.classList;
  classes.toggle('dark',t==='dark');classes.toggle('light',t==='light');
})();`