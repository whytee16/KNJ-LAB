import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

// Public test stand / previews: keep them out of search engines (docs/stand.md).
if (process.env.NOINDEX === 'true')
  securityHeaders.push({ key: 'X-Robots-Tag', value: 'noindex, nofollow' });

const config: NextConfig = {
  // Standalone output is for the production Docker image (stage 8); `next start` is used locally/CI.
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: [
    '@knj/ui',
    '@knj/i18n',
    '@knj/physics',
    '@knj/lab-kit',
    '@knj/geometry',
    '@knj/algebra',
  ],
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default withNextIntl(config);
