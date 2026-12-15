import { createHash, randomUUID } from 'node:crypto'
import { canvasPosterColors, demoCanvases } from '@/app/canvas/demo/fixtures'
import { getDemoCanvasTransport, listDemoCanvasItems } from '@/app/canvas/demo/store'
import { historySchema, receiptSchema, snapshotSchema, uuidSchema } from '@/lib/canvas/contracts'
import { editCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'

const sites = ['demo-saas-en-123', 'demo-ecom-es-456', 'demo-habituall']
const site = sites[0], api = getDemoCanvasTransport(site), key = randomUUID
beforeEach(() => { sessionStorage.clear(); jest.mocked(fetch).mockClear() })
afterEach(() => { expect(fetch).not.toHaveBeenCalled() })

test('all sample routes have distinct, stable UUIDs, complete history and editable poster layers', async () => {
  const ids = new Set<string>()
  for (const workspace of sites) {
    const adapter = getDemoCanvasTransport(workspace)
    for (const item of listDemoCanvasItems(workspace)) {
      expect(ids.has(uuidSchema.parse(item.id))).toBe(false); ids.add(item.id)
      const snap = snapshotSchema.parse(await adapter.getCanvas(item.id))
      const doc = parseCanvasDocument(snap.html)
      expect(doc).toMatchObject({ managed: true, diagnostics: [], width: item.width, height: item.height, durationMs: item.duration_ms })
      const [ink, accent, paper] = canvasPosterColors[item.palette]
      expect(doc.layers.find(l => l.id === 'headline')).toMatchObject({ text: item.title, editable: true, style: { color: paper } })
      expect(doc.layers.find(l => l.id === 'motif')).toMatchObject({ editable: true, style: { 'border-color': accent } })
      expect(doc.layers.find(l => l.id === 'backdrop')?.style.background).toBe(ink)
      expect(doc.layers.find(l => l.id === 'series')?.text).toBe(item.series.toUpperCase())
      const history = historySchema.parse(await adapter.listCanvasVersions(item.id))
      expect(history.items).toHaveLength(item.head_version)
      for (const v of history.items) {
        const historical = await adapter.getCanvas(item.id, v.version)
        expect(historical.permissions.edit).toBe(false)
        expect(v.sha256).toBe(createHash('sha256').update(historical.html).digest('hex'))
      }
    }
    expect(demoCanvases(workspace).map(c => c.id)).toEqual(listDemoCanvasItems(workspace).map(c => c.id))
  }
  expect(ids.size).toBe(12)
  expect(listDemoCanvasItems('real-site')).toEqual([])
  expect(() => getDemoCanvasTransport('real-site')).toThrow('denied')
})

test('edit survives reopening, replays by operation ID, preserves pinned source and stays site-scoped', async () => {
  const item = listDemoCanvasItems(site)[0], snap = await api.getCanvas(item.id)
  const html = editCanvasLayer(parseCanvasDocument(snap.html), 'headline', { text: 'Launch 🪐' })
  const command = { action: 'replace' as const, expected_version: snap.version, summary: 'Revise headline', html }
  const op = key(), receipt = receiptSchema.parse(await api.commandCanvas(item.id, command, op))
  jest.resetModules()
  const reopened = (await import('@/app/canvas/demo/store')).getDemoCanvasTransport(site)
  expect(await reopened.getCanvasOperation(op)).toEqual(receipt)
  expect(await reopened.commandCanvas(item.id, command, op)).toEqual(receipt)
  await expect(reopened.commandCanvas(item.id, { ...command, html: 'different' }, op)).rejects.toMatchObject({ code: 'operation_mismatch' })
  expect(await reopened.getCanvas(item.id)).toMatchObject({ html, bytes: Buffer.byteLength(html), version: snap.version + 1 })
  expect(listDemoCanvasItems(site).find(c => c.id === item.id)?.captions?.[0]).toBe('Launch 🪐')
  expect((await reopened.getCanvas(item.id, snap.version)).html).toBe(snap.html)
  const conflict = key()
  await expect(reopened.commandCanvas(item.id, command, conflict)).rejects.toMatchObject({ code: 'version_conflict', current_version: receipt.version })
  await expect(reopened.getCanvasOperation(conflict)).rejects.toMatchObject({ code: 'version_conflict' })
  const other = getDemoCanvasTransport(sites[1])
  await expect(other.getCanvas(item.id)).rejects.toMatchObject({ code: 'not_found' })
  await expect(other.getCanvasOperation(op)).resolves.toBeNull()
})

test('create, rename, patch, archive, clone and restore preserve independent revisions and receipts', async () => {
  const creation = await api.createCanvas({ title: 'First', template: 'starter@1', width: 400, height: 300 }, key())
  const id = creation.canvas_id, original = await api.getCanvas(id)
  expect(original).toMatchObject({ version: 1, title: 'First', width: 400, height: 300 })
  await api.commandCanvas(id, { action: 'rename', expected_version: 1, title: 'Second' }, key())
  const change = await api.commandCanvas(id, { action: 'patch', expected_version: 2, changes: [{ old_text: '>First</h1>', new_text: '>Changed</h1>' }] }, key())
  expect(change.version).toBe(3)
  await api.commandCanvas(id, { action: 'archive', expected_version: 3 }, key())
  expect((await api.listCanvases({ status: 'archived', query: 'second' })).items.map(i => i.id)).toEqual([id])
  expect(await api.getCanvas(id)).toMatchObject({ permissions: { edit: false, restore: false } })
  await expect(api.commandCanvas(id, { action: 'replace', expected_version: 4, html: 'blocked' }, key())).rejects.toMatchObject({ code: 'archived' })
  const copy = await api.cloneCanvas(id, 2, 'Archive copy', key())
  expect(await api.getCanvas(copy.canvas_id)).toMatchObject({ html: original.html, version: 1, archived_at: null })
  await api.commandCanvas(id, { action: 'unarchive', expected_version: 4 }, key())
  await expect(api.commandCanvas(id, { action: 'unarchive', expected_version: 5 }, key())).resolves.toMatchObject({ changed: false, version: 5 })
  await api.commandCanvas(id, { action: 'restore_version', version: 1, expected_version: 5 }, key())
  expect(await api.getCanvas(id)).toMatchObject({ title: 'First', html: original.html, version: 6 })
  const page = await api.listCanvasVersions(id, { limit: 2 })
  expect(page.items.map(v => v.change_kind)).toEqual(['restore_version', 'unarchive'])
  expect((await api.listCanvasVersions(id, { cursor: page.next_cursor!, limit: 2 })).items.map(v => v.version)).toEqual([4, 3])
})

test('overlapping patches and storage failures never partially publish a new revision', async () => {
  const { canvas_id: id } = await api.createCanvas({ title: 'Raw', html: 'aaa' }, key())
  await expect(api.commandCanvas(id, { action: 'patch', expected_version: 1, changes: [{ old_text: 'aa', new_text: 'X' }] }, key())).rejects.toMatchObject({ code: 'patch_conflict' })
  const op = key(), set = jest.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new DOMException('', 'QuotaExceededError') })
  try {
    await expect(api.commandCanvas(id, { action: 'rename', title: 'Lost', expected_version: 1 }, op)).rejects.toMatchObject({ code: 'quota_exceeded' })
  } finally { set.mockRestore() }
  expect(await api.getCanvasOperation(op)).toBeNull()
  expect(await api.getCanvas(id)).toMatchObject({ title: 'Raw', html: 'aaa', version: 1 })
})

test('reads accept a normal AbortSignal and reject a cancelled read before returning any data', async () => {
  const controller = new AbortController(), signal = controller.signal
  const rows = await api.listCanvases({ limit: 1 }, signal)
  expect(rows.items).toHaveLength(1)
  const second = await api.listCanvases({ limit: 1, cursor: rows.next_cursor! }, signal)
  expect(second.items[0].id).not.toBe(rows.items[0].id)
  controller.abort()
  await expect(api.getCanvas(rows.items[0].id, undefined, signal)).rejects.toMatchObject({ name: 'AbortError' })
})
