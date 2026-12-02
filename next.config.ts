import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
const website = (process.env.WEBSITE_URL ?? "https://gbmines.com").replace(/\/$/, "");

/**
 * Strict by default. The only third-party origin is the OpenStreetMap tile
 * server for the lease map; nothing else is loaded from outside.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://*.tile.openstreetmap.org https://server.arcgisonline.com ${website}`,
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const config: NextConfig = {
  // Separate build output lets a production build run beside the dev server.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ["@node-rs/argon2", "tesseract.js", "unpdf", "@napi-rs/canvas", "pdf-lib", "exceljs"],
  experimental: {
    serverActions: { bodySizeLimit: "26mb" },
  },
  // Files read at run time by path, which the serverless bundler cannot see
  // on its own (hosted demo on Vercel).
  outputFileTracingIncludes: {
    "/api/demo/reset": ["./db/seed/**"],
    "/**": ["./ocr/*.traineddata", "./node_modules/tesseract.js/src/**", "./node_modules/tesseract.js-core/*.{js,wasm}"],
  },
  async headers() {
    return [
      // File routes (vault preview, data room) set their own, narrower headers
      // so they can be framed by our own pages.
      { source: "/:path((?!vault/[^/]+/file|dr/[^/]+/file).*)", headers: securityHeaders },
      // Public API is called server-to-server by the website; never cache it.
      { source: "/api/public/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default config;
