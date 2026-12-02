/**
 * Server configuration, validated once. Importing this from client code is a
 * bug: none of these values may reach the browser.
 */
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

const secret = required("APP_SECRET");
if (!/^[0-9a-f]{64}$/i.test(secret)) {
  throw new Error("APP_SECRET must be 64 hex characters (32 bytes)");
}

export const env = {
  appUrl: (process.env.APP_URL ?? "http://localhost:9100").replace(/\/$/, ""),
  isProd: process.env.NODE_ENV === "production",
  timezone: process.env.APP_TIMEZONE ?? "Asia/Karachi",
  databaseUrl: required("DATABASE_URL"),
  dbPoolMax: Number(process.env.DATABASE_POOL_MAX ?? 10),
  /** Off for transaction poolers (port 6543 or DATABASE_PREPARE=false). */
  dbPrepare: process.env.DATABASE_PREPARE ? process.env.DATABASE_PREPARE !== "false" : !/:6543\//.test(process.env.DATABASE_URL ?? ""),
  appSecret: Buffer.from(secret, "hex"),
  require2fa: (process.env.AUTH_REQUIRE_2FA ?? "true") !== "false",
  storageDriver: (process.env.STORAGE_DRIVER ?? "local") as "local" | "s3" | "db",
  storageDir: process.env.STORAGE_DIR ?? "./storage",
  s3: {
    endpoint: (process.env.S3_ENDPOINT ?? "").replace(/\/$/, ""),
    bucket: process.env.S3_BUCKET ?? "",
    region: process.env.S3_REGION ?? "auto",
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
  },
  /** Set only when Cloudflare is the sole way in (origin locked to its ranges). */
  trustCloudflare: process.env.TRUST_CLOUDFLARE === "true",
  aiProvider: (process.env.AI_PROVIDER ?? "none") as "none" | "ollama",
  ollamaUrl: process.env.OLLAMA_URL ?? "http://localhost:11434",
  ollamaModel: process.env.OLLAMA_MODEL ?? "qwen2.5:7b-instruct",
  ocrEnabled: (process.env.OCR_ENABLED ?? "true") !== "false",
  ocrLangPath: process.env.OCR_LANG_PATH || undefined,
  smtpUrl: process.env.SMTP_URL || undefined,
  mailFrom: process.env.MAIL_FROM ?? "Durr & Zircon Operations <ops@gbmines.com>",
  whatsappToken: process.env.WHATSAPP_TOKEN || undefined,
  whatsappPhoneId: process.env.WHATSAPP_PHONE_NUMBER_ID || undefined,
  whatsappTemplate: process.env.WHATSAPP_TEMPLATE || "ops_alert",
  /** Read-only link to Zirconix, the finance app (role ops_reader, views in schema ops). */
  zirconixUrl: process.env.ZIRCONIX_DATABASE_URL || undefined,
  /** Set by `npm run dev` when it serves sample Zirconix figures from a local database. */
  zirconixDemo: process.env.ZIRCONIX_DEMO === "true",
  /**
   * Public portfolio demo: demo sign-in buttons, a banner, a nightly reset, and
   * account, people and settings changes switched off. Never on a real install.
   */
  demoMode: process.env.DEMO_MODE === "true",
  /** The shared demo password shown on the sign-in page (DEMO_MODE only). */
  demoPassword: process.env.SEED_PASSWORD ?? "",
  /** Vercel Cron sends it as a Bearer token to /api/demo/reset. */
  cronSecret: process.env.CRON_SECRET || undefined,
  websiteRevalidateUrl: process.env.WEBSITE_REVALIDATE_URL || undefined,
  websiteRevalidateSecret: process.env.WEBSITE_REVALIDATE_SECRET || undefined,
};

/** Zirconix itself, where deposits, transfers and receipts are entered and approved. */
export const zirconixAppUrl = (process.env.ZIRCONIX_APP_URL ?? "https://zirconix.gbmines.com").replace(/\/$/, "");

/** Public website, for previews and "view on website" links. */
export const websiteUrl = (process.env.WEBSITE_URL ?? "https://gbmines.com").replace(/\/$/, "");
