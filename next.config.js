const { storagePolicyOrigins, supabaseConnectSources, checkProductionWebOrigin } = require('./lib/supabase/public-origins.cjs')

checkProductionWebOrigin(process.env)

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Allow development assets and HMR through the QA tunnel and local LAN addresses.
  allowedDevOrigins: ['127.0.0.1', '192.168.87.246', '192.168.87.247', '192.168.50.14'],
  // Unique per deploy so stale tabs can detect a new version and prompt reload.
  env: {
    NEXT_PUBLIC_BUILD_ID:
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.NEXT_PUBLIC_BUILD_ID ||
      String(Date.now()),
  },

  // www proxies shop/commerce HTML to this app; prefix chunks so the browser
  // fetches them from app, not www. Only set on Vercel — local `next start`
  // would otherwise load production JS and POST stale Server Action IDs.
  assetPrefix: process.env.VERCEL ? 'https://app.makinari.com' : undefined,
  
  // Mitigate ECONNRESET in dev: Node 20+ fetch uses keep-alive; stale connections cause resets.
  ...(process.env.NODE_ENV === 'development' && {
    httpAgentOptions: { keepAlive: false },
    httpsAgentOptions: { keepAlive: false }
  }),
  images: {
    remotePatterns: [
      ...storagePolicyOrigins().map(origin => ({ protocol: 'https', hostname: new URL(origin).hostname, port: '', pathname: '/storage/v1/**' })),
      { protocol: 'http', hostname: 'localhost' },
      { protocol: 'https', hostname: 'avatars.githubusercontent.com' },
      { protocol: 'https', hostname: 'lh3.googleusercontent.com' },
      { protocol: 'https', hostname: 'googleusercontent.com' },
      { protocol: 'https', hostname: 's.gravatar.com' },
      { protocol: 'https', hostname: 'avatar.vercel.sh' },
      { protocol: 'https', hostname: 'github.com' },
      { protocol: 'https', hostname: 'cloudfront.cdn.uncodie.com' },
      // Seeded images used by demo site logos, catalog items, and storefronts.
      { protocol: 'https', hostname: 'picsum.photos', port: '', pathname: '/seed/**', search: '' },
    ],
  },
  // Cache fingerprinted module art independently of workspace and page responses.
  async headers() {
    return [
      {
        source: '/sign',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
      {
        source: '/auth/confirm',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        source: '/images/modules/catalog/:file*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      ...(process.env.NODE_ENV === 'development'
        ? [{
            source: '/_next/:path*',
            headers: [
              { key: 'Cache-Control', value: 'no-store, must-revalidate' },
            ],
          }]
        : []),
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: `
              default-src 'self';
              script-src 'self' 'unsafe-inline' 'unsafe-eval' https://js.stripe.com https://files.uncodie.com https://backend.uncodie.com https://app.makinari.com;
              style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://app.makinari.com;
              img-src 'self' data: blob: https: http://localhost:3001;
              font-src 'self' data: https://fonts.gstatic.com https://app.makinari.com;
              connect-src 'self' ${supabaseConnectSources()} http://localhost:3001 http://127.0.0.1:* http://192.168.0.38:3001 http://192.168.0.61:3001 http://192.168.87.79:3001 http://192.168.87.25:3001 http://192.168.87.246:3001 http://192.168.87.34:* http://192.168.87.34 https://192.168.87.34:* http://192.168.87.49/* http://192.168.87.49:* https://192.168.87.49/* https://192.168.87.49:* http://192.168.87.174:* http://192.168.87.174 https://192.168.87.174:* http://192.168.87.180:* http://192.168.87.180 https://192.168.87.180:* https://tu-api-real.com https://backend.aimarket.fit https://backend.uncodie.com https://api.uncodie.com https://backend.makinari.com https://app.makinari.com https://www.makinari.com https://ipapi.co https://nominatim.openstreetmap.org https://api.stripe.com https://*.stripe.com;
              frame-src 'self' ${storagePolicyOrigins().join(' ')} https://docs.google.com https://js.stripe.com https://hooks.stripe.com https://*.stripe.com https://*.scrapybara.com https://*.vercel.app https://*.makinari.com https://*.preview.makinari.com https://www.openstreetmap.org;
              media-src 'self' blob: https://files.uncodie.com ${storagePolicyOrigins().join(' ')};
              object-src 'self' ${storagePolicyOrigins().join(' ')};
              base-uri 'self';
              form-action 'self';
              frame-ancestors 'self' http://localhost:3000 http://localhost:3003 http://127.0.0.1:3000 http://127.0.0.1:3003 https://*.makinari.com https://makinari.com https://www.makinari.com https://*.uncodie.com;
            `.replace(/\s{2,}/g, ' ').trim()
          },
        ],
      },
    ];
  },
  transpilePackages: ['react-force-graph-2d', 'force-graph'],
  // Keep in sync with commercial-site/next.config.js (www → app proxy).
  // /profile must be proxied: www has a leftover workspace profile page whose
  // SiteContext redirect fights auth and loops. Do not list /profile as a
  // local protected route on www — the app enforces auth, same as /buyer.
  // Only active when MARKET_FIT_ORIGIN is set so this app deploy does not
  // proxy to itself.
  async rewrites() {
    const app = process.env.MARKET_FIT_ORIGIN
    if (!app) return []
    const page = (route) => [
      { source: route, destination: `${app}${route}` },
      { source: `${route}/:path*`, destination: `${app}${route}/:path*` },
    ]
    return [
      ...page('/auth'),
      ...page('/shop'),
      ...page('/marketplace'),
      // Keep the public catalog API on the same proxy boundary as its page.
      { source: '/api/marketplace/products', destination: `${app}/api/marketplace/products` },
      ...page('/cart'),
      ...page('/buyer'),
      ...page('/home'),
      ...page('/tenders'),
      ...page('/book'),
      ...page('/so'),
      ...page('/q'),
      ...page('/i'),
      ...page('/vb'),
      ...page('/profile'),
      { source: '/api/stripe/checkout/order', destination: `${app}/api/stripe/checkout/order` },
      { source: '/api/fx/rates', destination: `${app}/api/fx/rates` },
      { source: '/api/geocode', destination: `${app}/api/geocode` },
      { source: '/api/images/prompt', destination: `${app}/api/images/prompt` },
      { source: '/api/commerce/visitor-session', destination: `${app}/api/commerce/visitor-session` },
      { source: '/api/commerce/buyer-identity', destination: `${app}/api/commerce/buyer-identity` },
      { source: '/api/commerce/checkout/recover', destination: `${app}/api/commerce/checkout/recover` },
      { source: '/api/version', destination: `${app}/api/version` },
    ]
  },
  // Next 16 reads serverActions from experimental (top-level is ignored).
  // www proxies shop/commerce to the app deployment; Origin is www while
  // x-forwarded-host is app — allow www so Server Actions are not aborted.
  experimental: {
    optimizePackageImports: [
      'date-fns',
      'date-fns-tz',
      'lodash',
      'recharts',
      '@tiptap/react',
      '@tiptap/starter-kit',
    ],
    serverActions: {
      bodySizeLimit: '10mb',
      allowedOrigins: [
        'www.makinari.com',
        'makinari.com',
        'app.makinari.com',
        'demo.makinari.com',
        '*.preview.makinari.com',
      ],
    },
  },
}

module.exports = nextConfig 