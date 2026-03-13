/** @type {import('next').NextConfig} */
const nextConfig = {
  // output: 'standalone',  // Disabled for local PM2 deployment on Windows
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Allow Maximo servers to load widget.js and call APIs
        source: '/:path*',
        headers: [
          {
            key: 'Access-Control-Allow-Origin',
            value: '*',
          },
          {
            key: 'Access-Control-Allow-Methods',
            value: 'GET, POST, OPTIONS',
          },
          {
            key: 'Access-Control-Allow-Headers',
            value: 'Content-Type, Authorization',
          },
        ],
      },
    ];
  },
}

module.exports = nextConfig
