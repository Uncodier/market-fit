import { createUserSupabase } from '@/lib/auth/site-member-request'
import { sessionCookieNamesForRecovery } from '@/lib/supabase/auth-cookies'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import {
  hostnameFromRequestHeaders,
  resolvePostAuthRedirect,
} from '@/lib/auth/post-auth-redirect'

export async function GET(request: Request) {
  try {
    const requestUrl = new URL(request.url)
    const code = requestUrl.searchParams.get('code')
    const returnTo = resolvePostAuthRedirect(
      requestUrl.searchParams.get('returnTo'),
      hostnameFromRequestHeaders(request.headers)
    )

    if (code) {
      const supabase = await createUserSupabase()
      
      // Exchange the code for a session
      const { data, error } = await supabase.auth.exchangeCodeForSession(code)
      
      if (error) {
        
        // Handle PKCE-specific errors
        if (error.message.includes('code verifier') || error.message.includes('code challenge')) {
          console.log('🔧 PKCE error detected, clearing auth state and redirecting')
          
          // Create response that clears auth cookies
          const response = NextResponse.redirect(new URL(`/auth?error=${encodeURIComponent('Authentication session expired. Please try signing in again.')}&returnTo=${encodeURIComponent(returnTo)}`, request.url))
          
          // Clear potential problematic cookies
          const cookiesToClear = [
            ...sessionCookieNamesForRecovery((await cookies()).getAll()),
            'sb-auth-token',
            'supabase-auth-token',
            'pkce_verifier',
            'sb-provider-token'
          ]
          
          cookiesToClear.forEach(cookieName => {
            response.cookies.delete(cookieName)
            response.cookies.set(cookieName, '', { 
              expires: new Date(0),
              path: '/',
              httpOnly: true,
              secure: process.env.NODE_ENV === 'production',
              sameSite: 'lax'
            })
          })
          
          return response
        }
        
        return NextResponse.redirect(new URL(`/auth?error=Authentication%20failed&returnTo=${encodeURIComponent(returnTo)}`, request.url))
      }

      // Verify session is properly established
      if (!data.session || !data.session.user) {
        console.error("No session or user found after successful OAuth exchange");
        return NextResponse.redirect(new URL(`/auth?error=${encodeURIComponent('Authentication failed - no session established')}&returnTo=${encodeURIComponent(returnTo)}`, request.url));
      }

      // Add headers to ensure proper session handling
      const successResponse = NextResponse.redirect(new URL(returnTo, request.url))
      successResponse.headers.set('Cache-Control', 'no-cache, no-store, must-revalidate')
      successResponse.headers.set('Pragma', 'no-cache')
      successResponse.cookies.set('auth_confirmed', 'true', { path: '/', maxAge: 60, sameSite: 'lax' })
      
      return successResponse
    }

    // URL to redirect to after sign in process completes
    return NextResponse.redirect(new URL(returnTo, request.url))
  } catch (error) {
    
    // For PKCE-related exceptions, provide better error message
    if (error instanceof Error && (error.message.includes('code verifier') || error.message.includes('code challenge'))) {
      return NextResponse.redirect(new URL('/auth?error=Authentication%20session%20expired.%20Please%20try%20again.', request.url));
    }
    
    return NextResponse.redirect(new URL('/auth?error=Authentication%20failed', request.url));
  }
} 