// Ruta: next.config.ts
import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  workboxOptions: {
    skipWaiting: true,
  },
});

const nextConfig: NextConfig = {
  // Aquí no añadimos nada de Turbo para evitar errores de TypeScript
  reactStrictMode: true,

  // La encuesta es una ruta oculta: que no la indexe nadie y que el token no se filtre por el Referer
  async headers() {
    return [
      {
        source: '/encuesta/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
    ]
  },
};

export default withPWA(nextConfig);