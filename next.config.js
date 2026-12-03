export default {
  reactStrictMode: true,
  poweredByHeader: false,
  // sanitize-html (via prettyvc) is CJS but requires the ESM-only htmlparser2 tree, so bundle
  // the whole chain instead of loading it from node_modules at runtime.
  experimental: { esmExternals: 'loose' },
  transpilePackages: [
    '@docknetwork/prettyvc',
    'sanitize-html',
    'htmlparser2',
    'domhandler',
    'domutils',
    'dom-serializer',
    'domelementtype',
    'entities',
  ],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'GET,POST,OPTIONS' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ];
  },
  async rewrites() {
    // Runs after static files in public/ are matched, so /styles/* and images still resolve.
    return [{ source: '/:path*', destination: '/api/retrieve' }];
  },
};
