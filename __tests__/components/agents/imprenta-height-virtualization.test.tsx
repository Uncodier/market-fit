import { renderHook } from "@testing-library/react"
import { IMPRENTA_NODE_W } from "@/app/lib/imprenta-card-geometry"
import { IMPRENTA_VIEWPORT_CULL_PAD } from "@/app/components/agents/imprenta-panel/preview-helpers"
import { useImprentaVirtualization } from "@/app/components/agents/imprenta-panel/virtualization"
import { createViewportStore } from "@/app/lib/imprenta-viewport-store"
import { createImprentaHoverStore } from "@/app/lib/imprenta-hover-store"
import type { InstanceNode } from "@/app/types/instance-nodes"

function node(id: string, overrides: Partial<InstanceNode> = {}): InstanceNode {
  return { id, type: 'prompt', status: 'pending', result: {}, settings: {}, prompt: {},
    instance_id: 'instance', site_id: 'site', user_id: 'user', parent_node_id: null,
    original_node_id: null, parent_instance_log_id: null, created_at: '2030-01-01', updated_at: '2030-01-01', ...overrides }
}

it("invalidates viewport cells when a stationary card grows, without changing its position", () => {
  const nodes = [node("a", { status: "completed" })]
  const viewportStore = createViewportStore({ scale: 1, canvasWidth: 800, canvasHeight: 600 })
  const nodeHeightsRef = { current: { a: 300 } }
  const options: Parameters<typeof useImprentaVirtualization>[0] = {
    nodes, canvasNodes: nodes, dummyNodes: [], positions: { a: { x: 100, y: 100 } },
    nodeHeightsRef, layoutEpoch: 0, viewportInfo: viewportStore.get(),
    setViewportInfo: jest.fn(), viewportStore, viewportStoreRef: { current: viewportStore },
    hoverStore: createImprentaHoverStore(), isDarkMode: false,
    draggingNodeId: null, tempConnection: null, generatingNodeIds: new Set(),
  }
  const view = renderHook(props => useImprentaVirtualization(props), { initialProps: options })
  expect(view.result.current.visibleNodeIds?.has("a")).toBe(true)
  const position = view.result.current.stablePositions.a
  nodeHeightsRef.current.a = 1800
  view.rerender({ ...options, layoutEpoch: 1, viewportInfo: { ...viewportStore.get(), position: { x: 0, y: -1000 } } })
  expect(view.result.current.stablePositions.a).toBe(position)
  expect(view.result.current.visibleNodeIds?.has("a")).toBe(true)
  expect(view.result.current.domRenderNodes).toEqual(nodes)
  nodeHeightsRef.current.a = 300
  view.rerender({ ...options, layoutEpoch: 2, viewportInfo: { ...viewportStore.get(), position: { x: 0, y: -1000 } } })
  expect(view.result.current.visibleNodeIds?.has("a")).toBe(false)
})

it.each([0.08, 0.4, 1])('keeps a small graph in full detail at scale %s, including the wider footprint', scale => {
  const nodes = [node('image', { type: 'generate-image', result: { image: { url: '/cover.png' } } })]
  const viewportStore = createViewportStore({ scale, canvasWidth: 800, canvasHeight: 600 })
  const options: Parameters<typeof useImprentaVirtualization>[0] = {
    nodes, canvasNodes: nodes, dummyNodes: [], positions: { image: { x: 0, y: 0 } },
    nodeHeightsRef: { current: {} }, layoutEpoch: 0, viewportInfo: viewportStore.get(),
    setViewportInfo: jest.fn(), viewportStore, viewportStoreRef: { current: viewportStore },
    hoverStore: createImprentaHoverStore(), isDarkMode: false,
    draggingNodeId: null, tempConnection: null, generatingNodeIds: new Set(),
  }
  const { result, rerender } = renderHook(p => useImprentaVirtualization(p), { initialProps: options })
  expect(result.current.showFullNodeDetail).toBe(true)
  expect(result.current.domRenderNodes).toEqual(nodes)
  expect(result.current.nodeHeightsSnapshot.image).toBe(IMPRENTA_NODE_W)
  // One world unit of the square image intersects the padded viewport, on both axes.
  const camera = -(IMPRENTA_NODE_W + IMPRENTA_VIEWPORT_CULL_PAD - 1) * scale
  rerender({ ...options, viewportInfo: { ...viewportStore.get(), position: { x: camera, y: camera } } })
  expect(result.current.visibleNodeIds).toEqual(new Set(['image']))
  expect(result.current.domRenderNodes).toEqual(nodes)
})

it('does not mount a large graph before the first viewport and immediately mounts its drag origin', () => {
  const nodes = Array.from({ length: 166 }, (_, index) => node(`node-${index}`))
  const viewportStore = createViewportStore({ scale: 0.05, canvasWidth: 1440, canvasHeight: 1000 })
  const options: Parameters<typeof useImprentaVirtualization>[0] = {
    nodes, canvasNodes: nodes, dummyNodes: [],
    positions: Object.fromEntries(nodes.map((node, i) => [node.id, { x: (i % 30) * 600, y: Math.floor(i / 30) * 800 }])),
    nodeHeightsRef: { current: {} }, layoutEpoch: 0, viewportInfo: null,
    setViewportInfo: jest.fn(), viewportStore, viewportStoreRef: { current: viewportStore },
    hoverStore: createImprentaHoverStore(), isDarkMode: false,
    draggingNodeId: null, tempConnection: null, generatingNodeIds: new Set(),
  }
  const view = renderHook(props => useImprentaVirtualization(props), { initialProps: options })
  expect(view.result.current.domRenderNodes).toHaveLength(0)
  expect(view.result.current.mountedNodeIds.size).toBe(0)
  view.rerender({ ...options, viewportInfo: viewportStore.get(), draggingNodeId: 'node-165' })
  expect(view.result.current.slicedRenderNodes.map(node => node.id)).toContain('node-165')
  expect([...view.result.current.mountedNodeIds]).toEqual(view.result.current.slicedRenderNodes.map(node => node.id))
  view.rerender({ ...options, viewportInfo: { ...viewportStore.get(), scale: 0.8 }, activeEditorNodeId: 'node-160' })
  expect(view.result.current.slicedRenderNodes.map(node => node.id)).toEqual(['node-160'])
  view.rerender({ ...options, viewportInfo: { ...viewportStore.get(), scale: 0.05 }, activeEditorNodeId: 'node-160' })
  expect(view.result.current.slicedRenderNodes.map(node => node.id)).toEqual(['node-160'])
  view.rerender({ ...options, viewportInfo: { ...viewportStore.get(), scale: 0.8 }, activeEditorNodeId: null })
  expect(view.result.current.slicedRenderNodes).toHaveLength(0)
})