import { PostgrestClient } from '@supabase/postgrest-js'
import { Response } from 'cross-fetch'

type PreviewRow = { id: string; avatar: { file_path: string }[]; markers?: { id: string }[] }
type MarkerMode = 'workflow' | 'imprenta'

export function previewRequestFixture() {
  const endpoint = 'https://preview.example.invalid/rest/v1'
  const rows = jest.fn((ids: string[]): PreviewRow[] => ids.map(id => ({
    id, avatar: [{ file_path: `https://example.test/${id}.png` }],
  })))
  const unexpected: string[] = []
  const fetchPreview = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(async (input, init) => {
    const url = new URL(String(input))
    const ids = /^in\.\(([^()]+)\)$/.exec(url.searchParams.get('id') ?? '')
    if (init?.method !== 'GET' || url.origin + url.pathname !== `${endpoint}/remote_instances` || !ids) {
      unexpected.push(`${init?.method} ${url}`)
      throw new Error('Unexpected preview request')
    }
    return new Response(JSON.stringify(rows(ids[1].split(','))), { headers: { 'Content-Type': 'application/json' } })
  })
  const client = new PostgrestClient(endpoint, { fetch: fetchPreview })

  function expectRead(index: number, ids: string[], mode?: MarkerMode) {
    const [input, init] = fetchPreview.mock.calls[index]
    const url = new URL(String(input))
    expect(url.origin + url.pathname).toBe(`${endpoint}/remote_instances`)
    expect(init?.method).toBe('GET')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    const avatar = 'id,avatar:assets!assets_instance_id_fkey(file_path)'
    const expected = {
      select: mode ? `${avatar},markers:instance_nodes!instance_nodes_instance_id_fkey(id)` : avatar,
      id: `in.(${[...ids].sort().join(',')})`, site_id: 'eq.site-a',
      'avatar.site_id': 'eq.site-a', 'avatar.file_type': 'like.image/%',
      'avatar.order': 'created_at.desc,id.desc', 'avatar.limit': '1',
      ...(mode && {
        'markers.site_id': 'eq.site-a', 'markers.limit': '2',
        'markers.type': `${mode === 'imprenta' ? 'not.' : ''}in.(wf-trigger,wf-step,wf-condition)`,
      }),
    }
    expect([...url.searchParams].sort()).toEqual(Object.entries(expected).sort())
  }

  return { client, fetchPreview, rows, expectRead, unexpected }
}