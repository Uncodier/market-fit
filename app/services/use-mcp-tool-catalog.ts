"use client"

import { useCallback, useSyncExternalStore } from 'react'
import { z } from 'zod'
import type { McpCatalogTool } from '@/app/components/workflows/types'
import { getKnownNavKeys } from '@/lib/auth/screen-access'
import { apiClient } from './api-client-service'

// The assistant also checks both names for the Robots workspace.
const screenKeys = new Set([...getKnownNavKeys(), 'robots', 'aiWorkspace'])
const identifier = z.string().min(1).refine(value => value === value.trim())
const tool = z.object({
  name: identifier,
  label: z.string().optional(),
  actions: z.array(identifier).optional(),
  // Advisory only. An older web client can ignore new destinations without rejecting the catalog.
  relevantScreens: z.array(identifier).transform(keys => keys.filter(key => screenKeys.has(key))).optional(),
  // Missing policy is valid for legacy workflow tools. Never turn a malformed
  // or unrecognized restriction into a missing policy or an empty screens list.
  screenPolicy: z.object({
    screens: z.array(z.string().refine(key => screenKeys.has(key))),
    adminOnly: z.boolean().optional(),
    siteOwnerOnly: z.boolean().optional(),
  }).strict().optional(),
})
const payload = z.object({ tools: z.array(tool) })
const loadError = 'The tool catalog could not be loaded.'

async function fetchCatalog(): Promise<McpCatalogTool[]> {
  const response = await apiClient.get<unknown>('/api/workflows/mcp-catalog', { timeout: 15_000 })
  if (response.success !== true) throw new Error(response.error?.message || loadError)
  const parsed = payload.safeParse(response.data)
  if (!parsed.success) throw new Error('The tool catalog returned invalid metadata.')
  const { tools } = parsed.data
  if (new Set(tools.map(item => item.name)).size !== tools.length) {
    throw new Error('The tool catalog returned duplicate tool names.')
  }
  return tools
}

type Snapshot = { catalog: McpCatalogTool[]; loading: boolean; error: string | null }
const idle: Snapshot = { catalog: [], loading: false, error: null }
const pending: Snapshot = { ...idle, loading: true }

type Entry = { snapshot: Snapshot; listeners: Set<() => void> }
// Only live consumers hold a cache entry. A retired request owns its old entry,
// not the key: even returning to the same scope cannot revive its result.
const scopes = new Map<string, Entry>()

function publish(entry: Entry, snapshot: Snapshot) {
  entry.snapshot = snapshot
  entry.listeners.forEach(notify => notify())
}

async function load(entry: Entry) {
  try {
    const catalog = await fetchCatalog()
    publish(entry, { catalog, loading: false, error: null })
  } catch (cause) {
    const error = cause instanceof Error && cause.message ? cause.message : loadError
    publish(entry, { ...idle, error })
  }
}

function subscribe(key: string, notify: () => void) {
  const entry = scopes.get(key) ?? { snapshot: pending, listeners: new Set<() => void>() }
  if (!scopes.has(key)) {
    scopes.set(key, entry)
    // Skip a subscription already retired by unmount or Strict Mode replay.
    queueMicrotask(() => { if (entry.listeners.size) void load(entry) })
  }
  entry.listeners.add(notify)
  return () => {
    entry.listeners.delete(notify)
    if (!entry.listeners.size && scopes.get(key) === entry) scopes.delete(key)
  }
}

/** scopeKey partitions presentation data by actor/workspace; it is never sent to the API. */
export function useMcpToolCatalog(enabled: boolean, scopeKey: string) {
  const key = enabled && scopeKey.trim() ? scopeKey : null
  const listen = useCallback((notify: () => void) => key ? subscribe(key, notify) : () => {}, [key])
  const snapshot = useSyncExternalStore(
    listen,
    () => key ? scopes.get(key)?.snapshot ?? pending : idle,
    () => key ? pending : idle,
  )
  const retry = useCallback(() => {
    const entry = key ? scopes.get(key) : undefined
    if (!entry?.snapshot.error) return
    publish(entry, pending)
    void load(entry)
  }, [key])
  return { ...snapshot, retry }
}
