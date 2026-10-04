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
  appSecret: Buffer.from(secret, "hex"),
  require2fa: (process.env.AUTH_REQUIRE_2FA ?? "true") !== "false",
  storageDir: process.env.STORAGE_DIR ?? "./storage",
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
  websiteRevalidateUrl: process.env.WEBSITE_REVALIDATE_URL || undefined,
  websiteRevalidateSecret: process.env.WEBSITE_REVALIDATE_SECRET || undefined,
};

/** Public website, for previews and "view on website" links. */
export const websiteUrl = (process.env.WEBSITE_URL ?? "https://gbmines.com").replace(/\/$/, "");
