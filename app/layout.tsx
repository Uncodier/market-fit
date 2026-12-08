import type { Metadata, Viewport } from 'next'
import "./globals.css"
import "./styles/private-typography.css"
import "./safari-fix.css"
import "./styles/dark-theme.css"
import "./styles/chat-input-surface.css"
import "./styles/mobile-toast-offset.css"
import "./styles/mobile-primary-buttons.css"
import "./styles/topbar-list-actions.css"
import "./styles/toolbar-date-range.css"
// Keep shell CSS available during SSR while ClientWrapper lazily loads JS.
import "./components/navigation/credits-widget.module.css"
import { Toaster } from "sonner"
import ClientWrapper from './client-wrapper'
import { Suspense } from 'react'
import Providers from "./providers/Providers"
import LoggerInit from './components/LoggerInit'
import ChunkErrorGuard from './components/ChunkErrorGuard'
import EarlyBrowserInit from './components/EarlyBrowserInit'
import TrackingInit from './components/TrackingInit'
import SafariIconFix from './components/SafariIconFix'
import MuseoFont from './components/MuseoFont'
import { inter } from './lib/fonts'
import { DOM_RECONCILE_GUARD_INLINE_SCRIPT } from '@/lib/dom-reconcile-guard'

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://makinari.com'),
  title: 'MAKINARI',
  description: 'Find your product market fit.',
  icons: {
    icon: [
      { url: '/favicon.ico?v=solid-mark-1', sizes: '16x16 32x32 48x48' },
      { url: '/favicon.svg?v=solid-mark-1', type: 'image/svg+xml', sizes: 'any' },
    ],
    apple: { url: '/apple-touch-icon.png?v=solid-mark-1', sizes: '180x180', type: 'image/png' },
  },
  openGraph: {
    title: 'MAKINARI',
    description: 'Find your product market fit.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'MAKINARI',
    description: 'Find your product market fit.',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={inter.variable}
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=new URLSearchParams(location.search).get('theme');if(t!=='dark'&&t!=='light'&&window.self!==window.top)t=sessionStorage.getItem('demo-iframe-theme');if(t==='dark'||t==='light'){document.documentElement.classList.remove('light','dark');document.documentElement.classList.add(t);if(window.self!==window.top)sessionStorage.setItem('demo-iframe-theme',t)}var m=document.cookie.match(/(?:^|; )makinari-locale=([^;]+)/);var l=m&&m[1];if(l==='en'||l==='es'||l==='fr'||l==='de'||l==='ja'){document.documentElement.lang=l;if(l!=='en')document.documentElement.classList.add('locale-pending')}}catch(e){}var href='https://fonts.googleapis.com/css2?family=MuseoModerno:wght@400;600;700&display=swap';var link=document.createElement('link');link.rel='stylesheet';link.href=href;link.media='print';link.onload=function(){link.media='all';document.documentElement.classList.add('museo-ready')};document.head.appendChild(link)})();`,
          }}
        />
        <script
          dangerouslySetInnerHTML={{ __html: DOM_RECONCILE_GUARD_INLINE_SCRIPT }}
        />
        <meta name="application-name" content="MAKINARI" />
        <meta name="apple-mobile-web-app-title" content="MAKINARI" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
      </head>
      <body className="font-sans">
        <EarlyBrowserInit />
        <Providers>
          <LoggerInit />
          <ChunkErrorGuard />
          <div className="min-h-[100dvh] bg-background overflow-visible">
            <Suspense fallback={null}>
              <ClientWrapper>
                {children}
              </ClientWrapper>
            </Suspense>
            <Toaster />
          </div>
        </Providers>
        <TrackingInit />
        <SafariIconFix />
        <MuseoFont />
      </body>
    </html>
  )
}
