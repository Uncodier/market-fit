import {
  countInstancesByTab,
  filterAndSortInstances,
  getInstanceDisplayName,
  getInstancePreview,
  getInstanceStatusKey,
  type InstanceStats,
  type RobotInstance,
} from "../../../app/components/robots/instance-browser-model"

const emptyStats: InstanceStats = {
  nodes: 0,
  workflows: 0,
  assets: 0,
  requirements: 0,
}

function instance(partial: Partial<RobotInstance> & { id: string }): RobotInstance {
  return { name: `Instance ${partial.id}`, ...partial }
}

describe("instance browser model", () => {
  it("prefers requirement title for the display name", () => {
    expect(getInstanceDisplayName(instance({
      id: "abcd1234",
      name: "Fallback",
      requirement_title: "Launch campaign",
    }))).toBe("Launch campaign")
  })

  it("maps running statuses to the active status key", () => {
    expect(getInstanceStatusKey("running")).toBe("active")
    expect(getInstanceStatusKey("paused")).toBe("paused")
    expect(getInstanceStatusKey("starting")).toBe("pending")
  })

  it("filters instances by tab using loaded stats", () => {
    const instances = [
      instance({ id: "nodes-only" }),
      instance({ id: "files-only" }),
      instance({ id: "empty" }),
    ]
    const stats = {
      "nodes-only": { ...emptyStats, nodes: 4 },
      "files-only": { ...emptyStats, assets: 2 },
      empty: emptyStats,
    }

    expect(filterAndSortInstances(instances, "", "nodes", "newest", stats).map((item) => item.id)).toEqual(["nodes-only"])
    expect(filterAndSortInstances(instances, "", "files", "newest", stats).map((item) => item.id)).toEqual(["files-only"])
    expect(filterAndSortInstances(instances, "", "all", "newest", stats)).toHaveLength(3)
  })

  it("does not treat missing rows or individual unknown counts as confirmed zero", () => {
    const active = ['zero', 'two', 'partial'].map(id => instance({ id }))
    const stats = { zero: emptyStats, two: { ...emptyStats, nodes: 2 }, partial: { assets: 0, workflows: 1 } }
    expect(countInstancesByTab(active, stats)).toEqual({ all: 3, archived: 0, workflows: 0, nodes: undefined, files: 0, requirements: undefined })
    expect(filterAndSortInstances(active, '', 'nodes', 'newest', stats).map(i => i.id)).toEqual(['two', 'partial'])
    expect(countInstancesByTab([...active, instance({ id: 'absent' })], stats).files).toBeUndefined()
    expect(countInstancesByTab([], {}).files).toBe(0)
  })

  it("preserves attachment-only and agent fallback previews without raw log details", () => {
    const single = { created_at: "2026-01-01", message: "", attachment_name: "brief.pdf", attachment_count: 1 }
    const agent = { ...single, message: "Done", attachment_count: 2, attachment_name: null }
    expect(getInstancePreview(single, agent)).toBe("[Attachment: brief.pdf]")
    expect(getInstancePreview({ ...single, attachment_name: null }, null)).toBe("[Attachment]")
    expect(getInstancePreview(null, agent)).toBe("Done [2 attachments]")
    expect(getInstancePreview(null, null)).toBe("")
  })

  it("hides archived instances unless the archived filter is active", () => {
    const instances = [
      instance({ id: "active", name: "Active instance" }),
      instance({ id: "archived", name: "Archived instance", is_archived: true }),
    ]

    expect(filterAndSortInstances(instances, "", "all", "newest", {}).map((item) => item.id)).toEqual(["active"])
    expect(filterAndSortInstances(instances, "", "archived", "newest", {}).map((item) => item.id)).toEqual(["archived"])
  })

  it("sorts by name and newest without mutating the original list", () => {
    const older = instance({ id: "a", name: "Zebra", status: "running", updated_at: "2026-01-01T00:00:00.000Z" })
    const newer = instance({ id: "b", name: "Alpha", updated_at: "2026-08-01T00:00:00.000Z" })
    const input = [older, newer]

    expect(filterAndSortInstances(input, "", "all", "newest", {}).map((item) => item.id)).toEqual(["b", "a"])
    expect(filterAndSortInstances(input, "", "all", "name_asc", {}).map((item) => item.id)).toEqual(["b", "a"])
    for (const sort of ["oldest", "name_desc", "status"] as const) {
      expect(filterAndSortInstances(input, "", "all", sort, {}).map(item => item.id)).toEqual(["a", "b"])
    }
    expect(input.map((item) => item.id)).toEqual(["a", "b"])
  })

  it("counts instances that match each tab", () => {
    const instances = [
      instance({ id: "one" }),
      instance({ id: "two" }),
      instance({ id: "archived", is_archived: true }),
    ]
    const stats = {
      one: { ...emptyStats, nodes: 2, assets: 3 },
      two: { ...emptyStats, workflows: 2, requirements: 1 },
    }

    expect(countInstancesByTab(instances, stats)).toEqual({
      all: 2,
      nodes: 1,
      workflows: 1,
      files: 1,
      requirements: 1,
      archived: 1,
    })
  })
})
