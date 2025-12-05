/** @type {import('next').NextConfig} */
const nextConfig = {
  // output: 'standalone',  // Disabled for local PM2 deployment on Windows
  reactStrictMode: true,
  poweredByHeader: false,
}

module.exports = nextConfig
