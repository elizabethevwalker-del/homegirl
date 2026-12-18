/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // The dashboard page lives in /shell and is only ever sent to a signed-in session.
  outputFileTracingIncludes: { '/': ['./shell/**/*'] },
  // The dashboard asks for her uploads at /_blob/<id>.
  async rewrites() {
    return [{ source: '/_blob/:id', destination: '/api/blob/file/:id' }]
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
    ]
  },
}
export default nextConfig
