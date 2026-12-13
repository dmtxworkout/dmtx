import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@dmtx/api-client', '@dmtx/schemas', '@dmtx/auth', '@dmtx/core'],
  // The portal is never framed and gives referrers only their origin.
  headers: async () => [
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
      ],
    },
  ],
};

export default config;
