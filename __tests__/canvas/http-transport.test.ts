/** @jest-environment node */
import {
  CanvasApiError, CanvasUnknownOutcomeError, cloneCanvas, commandCanvas, createCanvas,
  createCanvasTransport, getCanvas, getCanvasOperation, listCanvases, listCanvasVersions, newCanvasOperationId,
} from '@/lib/canvas/transport'

const fetchMock = jest.mocked(fetch)
const actorId = '00000000-0000-4000-8000-000000000001'
const siteId = '00000000-0000-4000-8000-000000000002'
const id = '00000000-0000-4000-8000-000000000003'
const copy = '00000000-0000-4000-8000-000000000004'
const key = '00000000-0000-4000-8000-000000000005'
const saved = (canvas_id: string, version: number) => ({ saved: true, changed: true, canvas_id, version, editor_path: `/canvas/${canvas_id}?version=${version}` })
const project = { title: 'Starter', template: 'starter@1' } as const
const page = { items: [], next_cursor: null, permissions: { create: false, edit: false, delete: false } }
beforeEach(() => fetchMock.mockReset())

it('uses fixed same-origin URLs and per-tab deny-only scope preconditions', async () => {
  const api = createCanvasTransport({ siteId, actorId }); fetchMock.mockResolvedValueOnce(Response.json(page))
  await expect(api.listCanvases({ query: 'A&B', status: 'active', limit: 20 })).resolves.toEqual(page)
  expect(fetchMock).toHaveBeenCalledWith('/api/canvases?query=A%26B&status=active&limit=20', expect.objectContaining({
    credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: expect.objectContaining({ 'X-Canvas-Expected-Actor': actorId, 'X-Canvas-Expected-Site': siteId }),
  }))
  await expect(createCanvasTransport(null).createCanvas(project, key)).rejects.toMatchObject({ code: 'forbidden' })
  expect(fetchMock).toHaveBeenCalledTimes(1)
})
it('uses the caller-owned key for one exact clone command without replaying on success', async () => {
  const receipt = saved(copy, 1); fetchMock.mockResolvedValueOnce(Response.json(receipt, { status: 201 }))
  await expect(cloneCanvas(id, 3, 'Copy', key)).resolves.toEqual(receipt)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock).toHaveBeenCalledWith(`/api/canvases/${id}/commands`, expect.objectContaining({ method: 'POST', credentials: 'same-origin',
    headers: expect.objectContaining({ 'Idempotency-Key': key }), body: JSON.stringify({ action: 'clone_version', version: 3, title: 'Copy' }) }))
  expect(newCanvasOperationId()).not.toBe(newCanvasOperationId())
})
it('does not send invalid operations, path injection, scope fields or contradictory actions', async () => {
  await expect(getCanvas('../admin')).rejects.toBeInstanceOf(CanvasApiError)
  await expect(commandCanvas(id, { action: 'replace', html: '', expected_version: 0 }, key)).rejects.toMatchObject({ code: 'invalid_input' })
  await expect(createCanvas(project, '')).rejects.toMatchObject({ code: 'invalid_input' })
  await expect(createCanvas(Object.assign({ site_id: siteId }, project), key)).rejects.toMatchObject({ code: 'invalid_input' })
  expect(fetchMock).not.toHaveBeenCalled()
})
it.each([
  () => Promise.reject(new TypeError('connection lost')), () => Promise.resolve(new Response('upstream timeout', { status: 504 })),
  () => Promise.resolve(Response.json({ error: { code: 'unavailable' } }, { status: 503 })),
  () => Promise.resolve(Response.json({ accepted: true })), () => Promise.resolve(Response.json(saved(id, 1))),
  () => Promise.resolve(Response.json({ ...saved(copy, 1), editor_path: 'https://elsewhere.test' })),
  () => Promise.resolve(Response.json(saved(copy, 2))),
])('treats transport failure/untrusted clone response as indeterminate, with exactly one POST', async reply => {
  fetchMock.mockImplementationOnce(reply)
  const error = await cloneCanvas(id, 3, 'B', key).catch(err => err)
  expect(error).toBeInstanceOf(CanvasUnknownOutcomeError); expect(error.operationId).toBe(key)
  expect(fetchMock).toHaveBeenCalledTimes(1)
})
it('reconciles a dropped create with GET only, treating missing as still unknown', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('lost response'))
  await expect(createCanvas(project, key)).rejects.toMatchObject({ operationId: key, code: 'unknown_outcome' })
  fetchMock.mockResolvedValueOnce(Response.json({ error: { code: 'not_found' } }, { status: 404 }))
  expect(await getCanvasOperation(key)).toBeNull()
  fetchMock.mockResolvedValueOnce(Response.json(saved(copy, 1)))
  expect(await getCanvasOperation(key)).toEqual(saved(copy, 1))
  expect(fetchMock.mock.calls.map(([path, init]) => [path, init?.method ?? 'GET'])).toEqual([
    ['/api/canvases', 'POST'], [`/api/canvases/operations/${key}`, 'GET'], [`/api/canvases/operations/${key}`, 'GET'],
  ])
})
it('does not hide a durable rejection as missing or blindly replace against a newer head', async () => {
  const failure = () => Response.json({ error: { code: 'version_conflict', current_version: 8, message: 'untrusted text' } }, { status: 409 })
  fetchMock.mockResolvedValueOnce(failure()); const error = await commandCanvas(id, { action: 'replace', html: 'x', expected_version: 1 }, key).catch(err => err)
  expect(error).toMatchObject({ status: 409, code: 'version_conflict', current_version: 8 }); expect(error).not.toBeInstanceOf(CanvasUnknownOutcomeError)
  expect(error.message).not.toContain('untrusted text')
  fetchMock.mockResolvedValueOnce(failure()); await expect(getCanvasOperation(key)).rejects.toMatchObject({ code: 'version_conflict' })
  expect(fetchMock).toHaveBeenCalledTimes(2)
})
it('rejects denial and malformed reads rather than fabricating empty pages', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ error: { code: 'forbidden', current_version: 100 } }, { status: 403 }))
  await expect(listCanvases()).rejects.toMatchObject({ code: 'forbidden', current_version: undefined })
  fetchMock.mockResolvedValueOnce(Response.json({ items: [] }))
  await expect(listCanvasVersions(id)).rejects.toMatchObject({ code: 'unavailable' })
})