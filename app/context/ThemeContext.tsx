"use client"

import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from "react"
import {
  loadTheme, persistTheme, SYSTEM_DARK_QUERY, THEME_STORAGE_KEY, type Theme,
} from "@/lib/presentation/theme-bootstrap"

export type { Theme }

type ThemeProviderProps = {
  children: React.ReactNode
  defaultTheme?: Theme
  storageKey?: string
}

type ThemeProviderState = {
  theme: Theme
  setTheme: (theme: Theme) => void
  isDarkMode: boolean
  toggleTheme: () => void
}

const ThemeProviderContext = createContext<ThemeProviderState>({
  theme: "system",
  setTheme: () => {},
  isDarkMode: false,
  toggleTheme: () => {},
})

function isDark(theme: Theme, systemDark?: boolean) {
  return theme === "dark" || (theme === "system" &&
    (systemDark ?? window.matchMedia?.(SYSTEM_DARK_QUERY).matches ?? false))
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
  storageKey = THEME_STORAGE_KEY,
}: ThemeProviderProps) {
  // The first render of descendants must match the server markup. Never
  // apply this server fallback to <html>: the head script is already correct.
  const [snapshot, setSnapshot] = useState({ theme: defaultTheme, isDarkMode: defaultTheme === "dark" })
  const preference = useRef(defaultTheme)

  const applyTheme = useCallback((theme: Theme, systemDark?: boolean) => {
    const isDarkMode = isDark(theme, systemDark)
    preference.current = theme
    const classes = document.documentElement.classList
    classes.toggle("dark", isDarkMode)
    classes.toggle("light", !isDarkMode)
    setSnapshot(prev => prev.theme === theme && prev.isDarkMode === isDarkMode ? prev : { theme, isDarkMode })
    window.dispatchEvent(new CustomEvent("themechange", { detail: { isDark: isDarkMode } }))
  }, [])

  useLayoutEffect(() => {
    // The browser preference is external to React. Sync before paint so
    // consumers hydrate from SSR without ever applying its default class.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    applyTheme(loadTheme(storageKey, defaultTheme))
  }, [applyTheme, storageKey, defaultTheme])

  useLayoutEffect(() => {
    if (preference.current !== "system" || !window.matchMedia) return
    const query = window.matchMedia(SYSTEM_DARK_QUERY)
    const onChange = (event: MediaQueryListEvent) => {
      if (preference.current === "system") applyTheme("system", event.matches)
    }
    query.addEventListener("change", onChange)
    return () => query.removeEventListener("change", onChange)
  }, [snapshot.theme, applyTheme])

  const setTheme = useCallback((theme: Theme) => {
    persistTheme("localStorage", storageKey, theme)
    applyTheme(theme)
  }, [applyTheme, storageKey])

  const toggleTheme = useCallback(() => {
    setTheme(isDark(preference.current) ? "light" : "dark")
  }, [setTheme])

  return (
    <ThemeProviderContext.Provider value={{ ...snapshot, setTheme, toggleTheme }}>
      {children}
    </ThemeProviderContext.Provider>
  )
}

export const useTheme = () => useContext(ThemeProviderContext)