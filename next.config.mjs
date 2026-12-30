/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // The dashboard page lives in /shell and is only ever sent to a signed-in session.
  outputFileTracingIncludes: { '/': ['./shell/**/*'] },
  // The dashboard asks for her uploads at /_blob/<id>.
  async rewrites() {
    return [
      { source: '/_blob/:id', destination: '/api/blob/file/:id' },
      // How assistants find the sign-in.
      { source: '/.well-known/oauth-protected-resource', destination: '/api/oauth/meta?doc=resource' },
      { source: '/.well-known/oauth-protected-resource/mcp', destination: '/api/oauth/meta?doc=resource' },
      { source: '/.well-known/oauth-authorization-server', destination: '/api/oauth/meta?doc=server' },
    ]
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
      // These two screens post forms back here; with no-referrer the browser would hide where they came from.
      ...['/connections', '/oauth/authorize'].map((source) => ({ source, headers: [{ key: 'Referrer-Policy', value: 'same-origin' }] })),
    ]
  },
}
export default nextConfig
