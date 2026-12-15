/** @jest-environment node */
import { cookies } from 'next/headers'
import { GET } from '@/app/auth/callback/route'
import { createUserSupabase } from '@/lib/auth/site-member-request'

jest.mock('next/headers', () => ({ cookies: jest.fn() }))
jest.mock('server-only', () => ({}))

const saved = { ...process.env }
afterEach(() => { process.env = { ...saved }; jest.restoreAllMocks() })

it('keeps reading an existing gateway session without treating legacy Storage as an Auth alias', async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.makinari.com'
  process.env.NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN = 'https://former-project.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'synthetic-anon-key'
  const value = 'base64-' + Buffer.from(JSON.stringify({
    access_token: 'offline-access', refresh_token: 'offline-refresh',
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'fixture' },
  })).toString('base64url')
  const transport = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Unexpected network request'))
  for (const [name, expected] of [['sb-db-auth-token', 'offline-access'], ['sb-former-project-auth-token', null]] as const) {
    jest.mocked(cookies).mockResolvedValue({ getAll: () => [{ name, value }], set: jest.fn() } as unknown as Awaited<ReturnType<typeof cookies>>)
    const { data, error } = await (await createUserSupabase()).auth.getSession()
    expect(error).toBeNull()
    expect(data.session?.access_token ?? null).toBe(expected)
  }
  expect(transport).not.toHaveBeenCalled()
})

it('exchanges the browser PKCE verifier through the configured Auth endpoint using asynchronous Next cookies', async () => {
  const endpoint = 'https://callback.invalid'
  process.env.NEXT_PUBLIC_SUPABASE_URL = endpoint
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'synthetic-anon-key'
  const verifierCookie = 'base64-' + Buffer.from(JSON.stringify('offline-verifier')).toString('base64url')
  const jar = { getAll: () => [{ name: 'sb-callback-auth-token-code-verifier', value: verifierCookie }], set: jest.fn() }
  jest.mocked(cookies).mockResolvedValue(jar as unknown as Awaited<ReturnType<typeof cookies>>)
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  const transport = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    if (String(input) !== `${endpoint}/auth/v1/token?grant_type=pkce` || init?.method !== 'POST') {
      throw new Error('Unexpected offline request')
    }
    return Response.json({ token_type: 'bearer', access_token:'synthetic-access', refresh_token:'synthetic-refresh',
      expires_in:3600, user:{ id:'22222222-2222-4222-8222-222222222222' } })
  })
  const result = await GET(new Request('https://app.makinari.com/auth/callback?code=offline-code&returnTo=%2Fprojects'))
  expect(transport).toHaveBeenCalledTimes(1)
  expect(JSON.parse(String(transport.mock.calls[0][1]?.body))).toMatchObject({ auth_code:'offline-code', code_verifier:'offline-verifier' })
  expect(new URL(result.headers.get('location')!).pathname).toBe('/projects')
  expect(jar.set.mock.calls.some(([name, value]) => name === 'sb-callback-auth-token' && value)).toBe(true)
  expect(result.cookies.get('auth_confirmed')?.value).toBe('true')
})