import { createBrowserClient } from '@supabase/ssr'
import { createDemoMockClient } from '@/lib/demo-data/mock-client'
import { createClient } from '@/lib/supabase/client'
import { createClient as createServerClient } from '@/lib/supabase/server'
import AuthPage from '@/app/auth/page'

jest.mock('@supabase/ssr', () => ({ createBrowserClient: jest.fn(() => ({ auth: {} })) }))
jest.mock('@/lib/demo-data/mock-client', () => ({ createDemoMockClient: jest.fn(() => ({ auth: {} })) }))
jest.mock('@/lib/permissions/mutation-guard', () => ({ wrapSupabaseClient: (client: unknown) => client }))
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/app/components/auth/AuthLandingClient', () => ({ AuthLandingClient: () => null }))

describe('sign-in demo isolation', () => {
  const originalEnv = process.env

  beforeAll(() => {
    process.env = { ...originalEnv, NEXT_PUBLIC_SUPABASE_URL: 'https://example.test', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test' }
  })

  afterEach(() => {
    localStorage.clear()
    document.cookie = 'market_fit_demo_site_id=; max-age=0; path=/'
    window.history.replaceState({}, '', '/')
    jest.clearAllMocks()
  })

  afterAll(() => { process.env = originalEnv })

  it('does not restore a demo session on either sign-in page after the cookie expires', () => {
    localStorage.setItem('currentSiteId', 'demo-habituall')
    const browser = createClient()
    expect(createBrowserClient).toHaveBeenCalledTimes(1)
    window.history.replaceState({}, '', '/auth?returnTo=%2Fprojects')
    expect(createClient()).toBe(browser)
    expect(createDemoMockClient).not.toHaveBeenCalled()
  })

  it('isolates the sign-in form from a demo cookie and query without disabling workspace demos', () => {
    document.cookie = 'market_fit_demo_site_id=demo-saas-en-123; path=/'
    window.history.replaceState({}, '', '/robots')
    const demo = createClient()
    expect(createDemoMockClient).toHaveBeenCalledWith('demo-saas-en-123')
    window.history.replaceState({}, '', '/auth?client=demo-saas-en-123')
    expect(createClient()).not.toBe(demo)
  })

  it('skips demo cookies when checking the server-side sign-in session', async () => {
    jest.mocked(createServerClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null } }) } })
    await AuthPage({ searchParams: {} })
    expect(createServerClient).toHaveBeenCalledWith(true)
  })
})