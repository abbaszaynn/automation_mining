import nodemailer from "nodemailer";
import { env } from "../env";

/**
 * Outbound channels. Each returns normally on success and throws on failure
 * so the outbox can retry. Unconfigured channels return "skipped" instead of
 * pretending to send.
 */

let transport: nodemailer.Transporter | null = null;

export async function sendEmail(to: string, subject: string, text: string): Promise<"sent" | "skipped"> {
  if (!env.smtpUrl) {
    console.log(`[email:dev] → ${to} | ${subject}\n${text}\n`);
    return "skipped";
  }
  transport ??= nodemailer.createTransport(env.smtpUrl);
  await transport.sendMail({ from: env.mailFrom, to, subject, text });
  return "sent";
}

/**
 * WhatsApp Business Cloud API, template message. Business-initiated messages
 * must use an approved template; ours takes three parameters: title, summary
 * and a link. Figures and documents never travel over WhatsApp, only a link
 * that needs a platform sign-in.
 */
export async function sendWhatsApp(phone: string, title: string, body: string, link: string): Promise<"sent" | "skipped"> {
  const to = phone.replace(/[^\d]/g, "");
  if (!env.whatsappToken || !env.whatsappPhoneId) {
    console.log(`[whatsapp:dev] → +${to} | ${title} | ${body} | ${link}`);
    return "skipped";
  }
  const res = await fetch(`https://graph.facebook.com/v21.0/${env.whatsappPhoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.whatsappToken}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name: env.whatsappTemplate,
        language: { code: "en" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: title.slice(0, 120) },
              { type: "text", text: body.replace(/\s+/g, " ").slice(0, 600) },
              { type: "text", text: link },
            ],
          },
        ],
      },
    }),
  });
  if (!res.ok) throw new Error(`WhatsApp API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return "sent";
}
