/** @type {import('next').NextConfig} */
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(Boolean).join(', ')
  : 'http://10.88.0.69:3000';

const corsHeaders = [
  { key: 'Access-Control-Allow-Origin', value: allowedOrigins },
  { key: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' },
  { key: 'Access-Control-Allow-Headers', value: 'Content-Type, Authorization' },
  { key: 'Vary', value: 'Origin' },
];

const nextConfig = {
  // output: 'standalone',  // Disabled for local PM2 deployment on Windows
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Static assets (widget.js, images, etc.) - not API routes
        source: '/((?!api/).*)',
        headers: corsHeaders,
      },
    ];
  },
}

module.exports = nextConfig
