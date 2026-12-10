/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    const corsHeaders = [
      { key: 'Access-Control-Allow-Origin', value: '*' },
      {
        key: 'Access-Control-Allow-Methods',
        value: 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      },
      {
        key: 'Access-Control-Allow-Headers',
        value:
          'Content-Type, Authorization, x-api-key, x-goog-api-key, anthropic-version, anthropic-beta, OpenAI-Beta, X-Title, HTTP-Referer',
      },
    ];
    return [
      {
        source: '/v1/:path*',
        headers: corsHeaders,
      },
      {
        source: '/v1beta/:path*',
        headers: corsHeaders,
      },
    ];
  },
};

export default nextConfig;
