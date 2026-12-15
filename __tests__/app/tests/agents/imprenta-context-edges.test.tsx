import { IMPRENTA_NODE_W } from "@/app/lib/imprenta-card-geometry"
import type { RefObject } from "react"
import { fireEvent, render } from "@testing-library/react"
import { ImprentaContextEdges } from "@/app/components/agents/imprenta-context-edges"
import { ImprentaTempConnectionLine } from "@/app/components/agents/imprenta-world-svg"
import { createImprentaHoverStore } from "@/app/lib/imprenta-hover-store"
import type { InstanceNode } from "@/app/types/instance-nodes"

function node(id: string, overrides: Partial<InstanceNode> = {}): InstanceNode {
  return {
    id,
    instance_id: "inst",
    parent_node_id: null,
    original_node_id: null,
    parent_instance_log_id: null,
    type: "prompt",
    status: "completed",
    result: {},
    settings: {},
    prompt: {},
    site_id: "site",
    user_id: "user",
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
    ...overrides,
  }
}

describe("ImprentaContextEdges", () => {
  it("moves visible and clickable endpoints when a stationary node changes height", () => {
    const nodesRef = { current: [node("a"), node("b")] }
    const nodeHeightsRef = { current: { a: 300, b: 300 } }
    const props = {
      contexts: [{ id: "ctx", context_node_id: "a", target_node_id: "b", type: "reference" }],
      nodes: nodesRef.current, nodeHeights: { ...nodeHeightsRef.current }, positions: { a: { x: 100, y: 100 }, b: { x: 700, y: 100 } },
      selectedContextId: null, onSelectContext: jest.fn(), hoverStore: createImprentaHoverStore(),
    }
    const view = render(<ImprentaContextEdges {...props} />)
    expect(view.container.querySelector("path")?.getAttribute("d")).toContain(`M ${100 + IMPRENTA_NODE_W} 250`)
    nodeHeightsRef.current.a = 1800
    view.rerender(<ImprentaContextEdges {...props} nodeHeights={{ ...nodeHeightsRef.current }} />)
    for (const path of view.container.querySelectorAll("path")) {
      expect(path.getAttribute("d")).toContain(`M ${100 + IMPRENTA_NODE_W} 1000`)
    }
  })

  it("updates publish anchors when the target type changes without moving", () => {
    const source = node("a")
    const target = node("b")
    const props = {
      nodes: [source, target], nodeHeights: { a: 300, b: 300 },
      contexts: [{ id: "ctx", context_node_id: "a", target_node_id: "b", type: "content" }],
      positions: { a: { x: 100, y: 100 }, b: { x: 700, y: 100 } },
      selectedContextId: null, onSelectContext: jest.fn(), hoverStore: createImprentaHoverStore(),
    }
    const view = render(<ImprentaContextEdges {...props} />)
    expect(view.container.querySelector("path")?.getAttribute("d")).toContain("700 250")
    view.rerender(<ImprentaContextEdges {...props} nodes={[source, { ...target, type: "publish" }]} />)
    expect(view.container.querySelector("path")?.getAttribute("d")).toContain("700 160")
  })

  it("renders a full-screen SVG with overflow visible", () => {
    const nodes = [node("a"), node("b")]
    const nodesRef: RefObject<InstanceNode[]> = { current: nodes }
    const heightsRef: RefObject<Record<string, number>> = { current: { a: 300, b: 300 } }

    const { container } = render(
      <ImprentaContextEdges
        contexts={[
          {
            id: "ctx-1",
            context_node_id: "a",
            target_node_id: "b",
            type: "reference",
          },
        ]}
        nodes={nodesRef.current}
        positions={{ a: { x: 0, y: 0 }, b: { x: 600, y: 40 } }}
        nodeHeights={heightsRef.current}
        selectedContextId={null}
        onSelectContext={() => {}}
        hoverStore={createImprentaHoverStore()}
      />
    )

    const svg = container.querySelector("svg")
    expect(svg).not.toBeNull()
    expect(svg!.getAttribute("class")).toContain("w-full")
    expect(svg!.getAttribute("class")).toContain("imprenta-world-svg")
    expect(svg!.getAttribute("class")).toContain("h-full")
    expect(svg!.style.overflow).toBe("visible")
    expect(container.querySelector("path")).not.toBeNull()
  })

  it("reports the click position when selecting a relation", () => {
    const nodesRef: RefObject<InstanceNode[]> = { current: [node("a"), node("b")] }
    const heightsRef: RefObject<Record<string, number>> = { current: { a: 300, b: 300 } }
    const onSelectContext = jest.fn()
    const { container } = render(
      <ImprentaContextEdges
        contexts={[{
          id: "ctx-1",
          context_node_id: "a",
          target_node_id: "b",
          type: "reference",
        }]}
        nodes={nodesRef.current}
        positions={{ a: { x: 0, y: 0 }, b: { x: 600, y: 40 } }}
        nodeHeights={heightsRef.current}
        selectedContextId={null}
        onSelectContext={onSelectContext}
        hoverStore={createImprentaHoverStore()}
      />
    )

    fireEvent.click(container.querySelector('path[stroke="transparent"]')!, {
      clientX: 420,
      clientY: 260,
    })
    expect(onSelectContext).toHaveBeenCalledWith("ctx-1", { x: 420, y: 260 })
  })
})

describe("ImprentaTempConnectionLine", () => {
  it("renders a full-screen SVG with overflow visible", () => {
    const { container } = render(
      <ImprentaTempConnectionLine fromX={480} fromY={150} toX={720} toY={200} />
    )
    const svg = container.querySelector("svg")
    expect(svg).not.toBeNull()
    expect(svg!.getAttribute("class")).toContain("w-full")
    expect(svg!.getAttribute("class")).toContain("imprenta-world-svg")
    expect(svg!.getAttribute("class")).toContain("h-full")
    expect(svg!.style.overflow).toBe("visible")
    expect(container.querySelector("path")?.getAttribute("d")).toContain("M 480 150")
  })
})
