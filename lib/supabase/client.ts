import { createBrowserClient } from '@supabase/ssr'
import { getDemoData } from '@/lib/demo-data'
import { createDemoMockClient } from '@/lib/demo-data/mock-client'
import { getDemoSiteId } from '@/lib/demo-utils'
import { wrapSupabaseClient } from '@/lib/permissions/mutation-guard'
import { notifyLocalPermissionBlock, notifyPermissionDenied } from '@/lib/permissions/notify'
import { localRealtimeOptions } from './realtime-diagnostics'
import { fetchWithUploadProgress } from './upload-progress'

// Singleton client for the entire application
let supabaseClient: ReturnType<typeof createBrowserClient> | null = null
let demoClientInstance: any = null
let currentDemoSiteId: string | null = null

let clientCreationTimestamp: number | null = null
let clientCreationError: Error | null = null
let clientCreationErrorTimestamp: number | null = null
const ERROR_RECOVERY_MS = 30_000

function getBrowserDemoSiteId(): string | null {
  // The auth provider initializes before React effects can clear stale demo state.
  // A demo user here would bounce between the sign-in form and a protected page.
  const { pathname } = window.location
  if (pathname === '/' || pathname === '/auth' || pathname === '/auth/') return null
  return getDemoSiteId()
}

/**
 * Limpia un UUID de comillas extras o caracteres no válidos
 * @param id Posible UUID con formato incorrecto
 * @returns UUID limpio o null si no es válido
 */
function cleanUUID(id: string | null): string | null {
  if (!id) return null
  
  try {
    // Eliminar comillas extras si existen
    let cleaned = id.replace(/["']/g, '')
    
    // Verificar el formato básico de UUID después de limpiar
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleaned)) {
      return cleaned
    }
    
    // Caso especial para "default" u otros valores especiales
    if (cleaned === "default") return cleaned
    
    console.warn("UUID inválido después de limpieza:", id, "->", cleaned)
    return id // En caso de duda, devolvemos el original para evitar loops
  } catch (error) {
    console.error("Error al limpiar UUID:", error)
    return id
  }
}

/**
 * Verifica si el código está ejecutándose en el servidor
 */
function isServerSide(): boolean {
  return (
    typeof window === 'undefined' || 
    typeof document === 'undefined' ||
    // Verificación adicional para entornos especiales como Next.js
    typeof process !== 'undefined' && process.env?.NEXT_RUNTIME === 'nodejs'
  )
}

/**
 * Crea o devuelve una instancia del cliente de Supabase
 * Con mejor manejo de errores y diagnóstico
 */
export function createClient() {
  // Verificar variables de entorno
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    console.error('NEXT_PUBLIC_SUPABASE_URL no está definida')
    return createMockClient('missing-env')
  }
  
  if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    console.error('NEXT_PUBLIC_SUPABASE_ANON_KEY no está definida')
    return createMockClient('missing-env')
  }

  if (isServerSide()) {
    // We shouldn't use browser client on the server, but some components might mistakenly do it
    // console.warn('Usando cliente Supabase MOCK (server-side)')
    // We can't safely return a real client here because we don't have access to cookies
    // Return a mock client that warns on usage
    return createMockClient('server-side')
  }
  
  // Interceptar modo demo
  const demoSiteId = getBrowserDemoSiteId()
  if (demoSiteId) {
    // Si cambió el demo site, recreamos el cliente
    if (!demoClientInstance || currentDemoSiteId !== demoSiteId) {
      console.log('🤖 DEMO MODE ACTIVE - Usando datos simulados para:', demoSiteId)
      demoClientInstance = createDemoMockClient(demoSiteId)
      currentDemoSiteId = demoSiteId
    }
    return demoClientInstance
  }

  // If a previous creation attempt failed, allow retry after ERROR_RECOVERY_MS
  if (clientCreationError) {
    const elapsed = clientCreationErrorTimestamp ? Date.now() - clientCreationErrorTimestamp : Infinity
    if (elapsed < ERROR_RECOVERY_MS) {
      console.warn('Usando cliente mock debido a error previo:', clientCreationError.message)
      return createMockClient('previous-error')
    }
    clientCreationError = null
    clientCreationErrorTimestamp = null
  }

  if (supabaseClient) {
    return supabaseClient
  }

  try {
    clientCreationTimestamp = Date.now()
    
    // Let @supabase/ssr manage auth cookies (getAll/setAll). Custom get/set
    // handlers break chunked session cookies and can miss an active session.
    supabaseClient = wrapSupabaseClient(
      createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
          realtime: {
            ...localRealtimeOptions(() => supabaseClient),
            params: {
              eventsPerSecond: 10
            },
            timeout: 60000
          },
          global: {
            fetch: fetchWithUploadProgress,
            headers: {
              'X-Supabase-Cache-Control': '0'
            }
          }
        }
      ),
      { onDenied: notifyPermissionDenied, onLocalBlock: notifyLocalPermissionBlock }
    )
    
    clientCreationError = null
    clientCreationErrorTimestamp = null
    
    return supabaseClient
  } catch (error) {
    clientCreationError = error instanceof Error ? error : new Error(String(error))
    clientCreationErrorTimestamp = Date.now()
    console.error('Error creando cliente Supabase:', clientCreationError)
    
    return createMockClient('error')
  }
}


/**
 * Crea un cliente mock para situaciones donde no se puede crear el cliente real
 */
function createMockClient(reason: string) {
  
  // Check if we are in demo mode from client cookies
  let isDemo = false;
  if (typeof document !== 'undefined') {
    isDemo = document.cookie.includes('market_fit_demo_site_id=');
  }

  // Create an object with mock realtime channels
  const mockChannel = {
    on: () => mockChannel,
    subscribe: () => mockChannel,
    unsubscribe: () => {}
  };

  return {
    _isMock: true,
    _isDemo: isDemo,
    auth: {
      getSession: async () => {
        return { 
          data: { session: null }, 
          error: { message: `Cliente mock (${reason}): No hay sesión disponible` } 
        }
      },
      getUser: async () => {
        return {
          data: { user: null },
          error: { message: `Cliente mock (${reason}): No hay sesión disponible` }
        }
      },
      onAuthStateChange: () => {
        return { 
          data: { 
            subscription: { 
              unsubscribe: () => console.log('Mock: unsubscribe() llamado') 
            } 
          } 
        }
      },
      signInWithPassword: async () => {
        return {
          data: { user: null, session: null },
          error: { message: `Cliente mock (${reason}): No se puede iniciar sesión` }
        }
      },
      signInWithOAuth: async () => {
        return {
          data: { provider: null, url: null },
          error: { message: `Cliente mock (${reason}): No se puede iniciar sesión con OAuth` }
        }
      },
      signUp: async () => {
        return {
          data: { user: null, session: null },
          error: { message: `Cliente mock (${reason}): No se puede registrar` }
        }
      },
      signOut: async () => {
        return {
          error: null
        }
      }
    },
    from: (table: string) => {
      const mockBuilder = (operation: string) => {
        const builder: any = {
          select: () => builder,
          insert: () => builder,
          update: () => builder,
          delete: () => builder,
          eq: () => builder,
          neq: () => builder,
          gt: () => builder,
          gte: () => builder,
          lt: () => builder,
          lte: () => builder,
          like: () => builder,
          ilike: () => builder,
          is: () => builder,
          in: () => builder,
          contains: () => builder,
          containedBy: () => builder,
          range: () => builder,
          limit: () => builder,
          order: () => builder,
          single: () => Promise.resolve({ data: null, error: { message: `Cliente mock (${reason}): No se pueden realizar operaciones` } }),
          maybeSingle: () => Promise.resolve({ data: null, error: { message: `Cliente mock (${reason}): No se pueden realizar operaciones` } }),
          csv: () => builder,
          then: (resolve: any) => resolve({ data: null, error: { message: `Cliente mock (${reason}): No se pueden obtener datos de ${table}` }, count: null })
        };
        // Ensure builder behaves like a promise
        builder.catch = (reject: any) => Promise.resolve({ data: null, error: { message: `Cliente mock (${reason}): No se pueden realizar operaciones` } }).catch(reject);
        return builder;
      };

      return mockBuilder('from');
    },
    channel: (channel: string) => mockChannel,
    removeChannel: () => {},
    removeAllChannels: () => {}
  }
} 