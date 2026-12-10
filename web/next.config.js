/** @type {import('next').NextConfig} */
const API_ORIGIN = process.env.API_ORIGIN || "http://localhost:4001";

const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    // Proxies browser requests to the Express API as same-origin, so cookies
    // set by the API (the auth session) work without any CORS/cookie
    // cross-site configuration in the browser. See README "one command".
    return [
      {
        source: "/api/:path*",
        destination: `${API_ORIGIN}/api/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;
