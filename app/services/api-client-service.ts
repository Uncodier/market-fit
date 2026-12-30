import { createClient } from "@/lib/supabase/client";
import { handleApiResponse, type ApiResponse } from "./api-client-response";
import type { OnStreamAccepted } from './api-event-stream';
import { withTimeout } from "./request-timeout";
import { apiRequestAuthPolicy } from "./api-client-auth-policy";
import { fetchRead } from '@/lib/http/fetch-read';
import { isReplaySafeApiRead } from './api-client-read-policy';
import { ASSISTANT_SESSION_WAIT_MS, sendAssistantRequest } from './assistant-admission-request';
import { retryTransient } from '@/lib/http/transient-retry';
import { isTransientAuthLookupError } from '@/lib/supabase/transient-auth-error';

// Helper functions for URL validation
const isValidUrl = (url: string): boolean => {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
};

// Get API server URL from environment variables
const API_SERVER_URL = process.env.NEXT_PUBLIC_API_SERVER_URL || process.env.API_SERVER_URL || '';

// Ensure URL has proper protocol
const getFullApiUrl = (baseUrl: string) => {
  if (!baseUrl) return '';
  
  if (baseUrl.startsWith('http://') || baseUrl.startsWith('https://')) {
    return baseUrl;
  }

  // Default to https for non-local environments to avoid mixed-content errors in production.
  const lower = baseUrl.toLowerCase();
  const isLocal =
    lower.startsWith('localhost') ||
    lower.startsWith('127.0.0.1') ||
    lower.startsWith('0.0.0.0');

  return `${isLocal ? 'http' : 'https'}://${baseUrl}`;
};

// Full URL with protocol
const FULL_API_SERVER_URL = getFullApiUrl(API_SERVER_URL);
const ASSISTANT_ENDPOINT = '/api/robots/instance/assistant';

const isBrowserAssistantProxy = (url: string) => typeof window !== 'undefined' && url === ASSISTANT_ENDPOINT;

// Read the demo-mode cookie in either runtime.
async function getDemoSiteIdAsync(): Promise<string | null> {
  if (typeof window !== 'undefined') {
    try {
      const match = document.cookie.match(/market_fit_demo_site_id=([^;]+)/);
      return match ? match[1] : null;
    } catch (e) {
      return null;
    }
  } else {
    try {
      const { cookies } = await import('next/headers');
      const cookieStore = await cookies();
      return cookieStore.get('market_fit_demo_site_id')?.value || null;
    } catch (e) {
      return null;
    }
  }
}

// Silence API server URL log

interface ApiClientOptions {
  headers?: Record<string, string>;
  // Only explicit public reads or uncredentialed third-party requests may opt out.
  includeAuth?: boolean;
  timeout?: number;
  cache?: RequestCache;
  onAccepted?: OnStreamAccepted;
  onEffortSupport?: (supported: boolean) => void;
  // Local admission guard for a UI action that may expire while auth resolves.
  canSend?: (requestActor: string | null) => boolean;
}


export async function isDemoModeActive(): Promise<boolean> {
  const id = await getDemoSiteIdAsync();
  return !!id;
}

export class ApiClientService {
  private static instance: ApiClientService;
  private apiServerUrl: string;

  private constructor() {
    this.apiServerUrl = FULL_API_SERVER_URL;
  }

  static getInstance(): ApiClientService {
    if (!ApiClientService.instance) {
      ApiClientService.instance = new ApiClientService();
    }
    return ApiClientService.instance;
  }

  getApiUrl(): string {
    return this.apiServerUrl;
  }

  private buildUrl(endpoint: string): string {
    // Allow absolute URLs.
    if (endpoint && (isValidUrl(endpoint) || endpoint.startsWith('//'))) return endpoint;

    // Browser Finder requests use the authenticated Next.js route. Sending the
    // session bearer directly to the external API triggers a cross-origin
    // preflight (which the Finder API does not allow in local development).
    if (typeof window !== 'undefined' &&
      (endpoint === ASSISTANT_ENDPOINT || endpoint === '/api/site/setup' || endpoint.startsWith('/api/finder/'))) {
      return endpoint;
    }

    // If an API server URL is configured, send all requests (including /api/*) to it.
    if (this.apiServerUrl && this.apiServerUrl.trim() !== '') {
      return `${this.apiServerUrl}${endpoint}`;
    }

    // No external API: use endpoint as-is (relative URL, same-origin Next.js routes).
    return endpoint;
  }

  private async getAuthSession(timeoutMs = 10_000): Promise<{ access_token: string; user?: { id: string } } | null> {
    const supabase = createClient();
    const deadline = Date.now() + timeoutMs;
    return withTimeout(retryTransient(async () => {
      const { data, error } = await supabase.auth.getSession();
      if (error && isTransientAuthLookupError(error)) throw error;
      return error ? null : data.session;
    }, { maxRetries: 1, shouldRetry: isTransientAuthLookupError, deadline }), timeoutMs,
    'Checking your session timed out. Please try again.');
  }

  private async applyAuthHeaders(url: string, method: string, headers: Record<string, string>, options: ApiClientOptions, robotWorkflow = false): Promise<string | null> {
    const { requiresSession, finder } = apiRequestAuthPolicy(url, this.apiServerUrl, method, options.includeAuth, headers);
    if (!requiresSession) return null;
    const session = await this.getAuthSession(method === 'POST' && (isBrowserAssistantProxy(url) || robotWorkflow) ? ASSISTANT_SESSION_WAIT_MS : undefined);
    if (!session?.access_token) {
      throw new Error(finder ? 'Your session has expired. Please sign in again to use Find People.'
        : 'Your session has expired. Please sign in again to continue.');
    }
    for (const name of Object.keys(headers)) {
      if (name.toLowerCase() === 'authorization') delete headers[name];
    }
    headers['Authorization'] = `Bearer ${session.access_token}`;
    return session.user?.id ?? null;
  }


  async get<T = any>(endpoint: string, options: ApiClientOptions = {}): Promise<ApiResponse<T>> {
    const demoSiteId = await getDemoSiteIdAsync();
    if (demoSiteId) {
      console.log(`🤖 DEMO API INTERCEPT: GET ${endpoint}`);
      return { success: true, data: {} } as unknown as ApiResponse<T>;
    }

    const url = this.buildUrl(endpoint);
    
    // Silence GET request log

    try {
      const headers: Record<string, string> = {
        'Accept': 'application/json',
        ...options.headers
      };

      await this.applyAuthHeaders(url, 'GET', headers, options);

      const init = {
        redirect: 'error' as const,
        headers,
        cache: options.cache ?? 'no-cache' as const,
      };
      const response = isReplaySafeApiRead(endpoint)
        ? await fetchRead(url, { ...init, method: 'GET' }, options.timeout)
        : await fetch(url, { ...init, method: 'GET', ...(options.timeout && { signal: AbortSignal.timeout(options.timeout) }) });

      return await handleApiResponse<T>(response, { onAccepted: options.onAccepted });
    } catch (error) {
      console.error('Error in GET request:', error);
      return {
        success: false,
        error: {
          message: error instanceof Error ? error.message : 'Network error',
          details: error
        }
      };
    }
  }

  async post<T = any>(endpoint: string, body: any, options: ApiClientOptions = {}): Promise<ApiResponse<T>> {
    const demoSiteId = await getDemoSiteIdAsync();
    if (demoSiteId) {
      console.log(`🤖 DEMO API INTERCEPT: POST ${endpoint}`);
      // Simulate network delay
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      // Mock different endpoints
      if (endpoint.includes('workflow/buildSegments') || endpoint.includes('workflow/buildSegmentsICP')) {
        return {
          success: true,
          data: {
            segments: [
              { name: 'Demo Segment 1', description: 'Auto-generated demo segment' },
              { name: 'Demo Segment 2', description: 'Another auto-generated segment' }
            ]
          }
        } as unknown as ApiResponse<T>;
      }
      if (endpoint.includes('site/experiments')) {
        return {
          success: true,
          data: {
            experiments: [
              { name: 'Demo Experiment', hypothesis: 'Testing demo conversion' }
            ]
          }
        } as unknown as ApiResponse<T>;
      }
      if (endpoint.includes('workflow/buildCampaigns')) {
        return {
          success: true,
          data: {
            campaigns: [
              { name: 'Demo Campaign', description: 'Simulated campaign' }
            ]
          }
        } as unknown as ApiResponse<T>;
      }
      if (endpoint.includes('workflow/buildContent')) {
        return {
          success: true,
          data: {
            content: [
              { title: 'Demo Content', type: 'blog_post', description: 'Simulated content' }
            ]
          }
        } as unknown as ApiResponse<T>;
      }
      if (endpoint.includes('generate')) {
         return {
           success: true,
           data: {
             result: "This is a simulated AI generated text for the demo mode. The real API wasn't called."
           }
         } as unknown as ApiResponse<T>;
      }
      
      // Default mock response for other POSTs
      return {
        success: true,
        data: { id: `demo-res-${Date.now()}`, ...body }
      } as unknown as ApiResponse<T>;
    }

    const url = this.buildUrl(endpoint);
    
    // Silence POST request logs

    let dispatched = false;
    const robotWorkflow = endpoint === '/api/workflow/startRobot' || endpoint === '/api/workflow/promptRobot';
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...options.headers
      };

      const requestActor = await this.applyAuthHeaders(url, 'POST', headers, options, robotWorkflow);
      if (options.canSend?.(requestActor) === false) {
        return { success: false, retryable: false, error: { message: 'This action is no longer current.' } };
      }

      const isAssistant = endpoint === ASSISTANT_ENDPOINT;
      const payload = JSON.stringify(body);
      const signal = options.timeout ? AbortSignal.timeout(options.timeout) : undefined;
      const send = (attemptSignal = signal) => {
        dispatched = true;
        return fetch(url, {
          method: 'POST',
          redirect: 'error',
          headers,
          body: payload,
          cache: options.cache || 'no-cache',
          signal: attemptSignal,
        });
      };
      const response = isAssistant ? await sendAssistantRequest(send, {
        actor: requestActor, requestId: isBrowserAssistantProxy(url) ? body?.request_id : undefined,
        headers, signal, canSend: options.canSend,
      }) : await send();

      if (isAssistant && response.ok && response.status !== 202 && !response.headers.get('content-type')?.includes('text/event-stream')) {
        void response.body?.cancel().catch(() => {});
        return { success: false, retryable: false, status: response.status,
          error: { code: 'ASSISTANT_STREAM_MISSING', message: 'The assistant result could not be confirmed.' } };
      }

      if (isAssistant && response.ok && response.status !== 202 && options.onEffortSupport) {
        const support = response.headers.get('x-ask-effort-supported');
        if (support === 'true' || support === 'false') options.onEffortSupport(support === 'true');
      }
      return await handleApiResponse<T>(response, { onAccepted: options.onAccepted, assistant: isAssistant });
    } catch (error) {
      if (endpoint !== ASSISTANT_ENDPOINT) console.error('Error in POST request:', error);
      
      // Provide more specific error messages based on the error type
      let errorMessage = 'Network error';
      const errorDetails: any = { originalError: error };
      
      if (error instanceof TypeError) {
        if (error.message.includes('fetch')) {
          errorMessage = 'Failed to connect to API server. Please check if the server is running and the URL is correct.';
          errorDetails.suggestion = 'Verify NEXT_PUBLIC_API_SERVER_URL environment variable and server connectivity';
        } else if (error.message.includes('URL')) {
          errorMessage = 'Invalid API server URL format';
          errorDetails.suggestion = 'Check the NEXT_PUBLIC_API_SERVER_URL format (e.g., http://localhost:3001)';
        }
      } else if (error instanceof Error) {
        errorMessage = error.message;
      }
      if (endpoint === ASSISTANT_ENDPOINT && error instanceof Error && error.name === 'AbortError') {
        errorMessage = 'The assistant connection timed out. The workflow may still be running. Check the conversation before sending again.';
      }
      
      // Add debugging information
      errorDetails.requestUrl = url;
      errorDetails.apiServerUrl = this.apiServerUrl;
      errorDetails.endpoint = endpoint;
      
      return {
        success: false,
        // A disconnected assistant POST may already have started a workflow.
        retryable: endpoint === ASSISTANT_ENDPOINT || (robotWorkflow && !dispatched) ? false : undefined,
        error: {
          message: errorMessage,
          ...(dispatched && endpoint === ASSISTANT_ENDPOINT ? { code: 'ASSISTANT_CONNECTION_UNCONFIRMED' } : {}),
          details: errorDetails
        }
      };
    }
  }

  async put<T = any>(endpoint: string, body: any, options: ApiClientOptions = {}): Promise<ApiResponse<T>> {
    const demoSiteId = await getDemoSiteIdAsync();
    if (demoSiteId) {
      console.log(`🤖 DEMO API INTERCEPT: PUT ${endpoint}`);
      return { success: true, data: { ...body } } as unknown as ApiResponse<T>;
    }

    const url = this.buildUrl(endpoint);
    
    // Silence PUT request logs

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...options.headers
      };

      await this.applyAuthHeaders(url, 'PUT', headers, options);

      const response = await fetch(url, {
        method: 'PUT',
        redirect: 'error',
        headers,
        body: JSON.stringify(body),
        cache: options.cache || 'no-cache',
        ...(options.timeout && { signal: AbortSignal.timeout(options.timeout) })
      });

      return await handleApiResponse<T>(response);
    } catch (error) {
      console.error('Error in PUT request:', error);
      return {
        success: false,
        error: {
          message: error instanceof Error ? error.message : 'Network error',
          details: error
        }
      };
    }
  }

  async patch<T = any>(endpoint: string, body: any, options: ApiClientOptions = {}): Promise<ApiResponse<T>> {
    const demoSiteId = await getDemoSiteIdAsync();
    if (demoSiteId) {
      return { success: true, data: { ...body } } as unknown as ApiResponse<T>;
    }

    const url = this.buildUrl(endpoint);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...options.headers
      };

      await this.applyAuthHeaders(url, 'PATCH', headers, options);

      const response = await fetch(url, {
        method: 'PATCH',
        redirect: 'error',
        headers,
        body: JSON.stringify(body),
        cache: options.cache || 'no-cache',
        ...(options.timeout && { signal: AbortSignal.timeout(options.timeout) })
      });

      return await handleApiResponse<T>(response);
    } catch (error) {
      console.error('Error in PATCH request:', error);
      return {
        success: false,
        error: {
          message: error instanceof Error ? error.message : 'Network error',
          details: error
        }
      };
    }
  }

  async delete<T = any>(endpoint: string, options: ApiClientOptions = {}): Promise<ApiResponse<T>> {
    const demoSiteId = await getDemoSiteIdAsync();
    if (demoSiteId) {
      console.log(`🤖 DEMO API INTERCEPT: DELETE ${endpoint}`);
      return { success: true, data: { deleted: true } } as unknown as ApiResponse<T>;
    }

    const url = this.buildUrl(endpoint);
    
    // Silence DELETE request logs

    try {
      const headers: Record<string, string> = {
        'Accept': 'application/json',
        ...options.headers
      };

      await this.applyAuthHeaders(url, 'DELETE', headers, options);

      const response = await fetch(url, {
        method: 'DELETE',
        redirect: 'error',
        headers,
        cache: options.cache || 'no-cache',
        ...(options.timeout && { signal: AbortSignal.timeout(options.timeout) })
      });

      return await handleApiResponse<T>(response);
    } catch (error) {
      console.error('Error in DELETE request:', error);
      return {
        success: false,
        error: {
          message: error instanceof Error ? error.message : 'Network error',
          details: error
        }
      };
    }
  }

  // Method for special cases with custom headers like API keys
  async postWithApiKeys<T = any>(
    endpoint: string, 
    body: any, 
    apiKey: string, 
    apiSecret: string, 
    options: ApiClientOptions = {}
  ): Promise<ApiResponse<T>> {
    return this.post<T>(endpoint, body, {
      ...options,
      headers: {
        ...options.headers,
        'x-api-key': apiKey,
        'x-api-secret': apiSecret
      }
    });
  }
}

// Export singleton instance
export const apiClient = ApiClientService.getInstance(); 