/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Prisma + libsql carry native engines; keep them external to the server bundle.
  experimental: {
    serverComponentsExternalPackages: [
      '@prisma/client',
      'prisma',
      '@prisma/adapter-libsql',
      '@libsql/client',
      'libsql',
    ],
  },
};

export default nextConfig;