import type { Tx } from "../db";

export type Channel = "in_app" | "email" | "whatsapp";

export type Notice = {
  kind: string;
  title: string;
  /** Plain text. WhatsApp gets this plus a link: never figures or attachments. */
  body: string;
  /** App-relative path, e.g. /deadlines/abc. */
  link?: string;
  /** Same key + channel is only ever sent once. */
  dedupe?: string;
  /** Defaults to in-app + email. WhatsApp only when asked for and opted in. */
  channels?: Channel[];
};

/**
 * Queue a notification for one user on every channel they accept. Delivery is
 * the worker's job (outbox pattern), so a slow SMTP server or WhatsApp outage
 * never blocks or fails the business action that triggered it.
 */
export async function notify(tx: Tx, userId: string, n: Notice) {
  const [user] = await tx`select email_alerts, whatsapp_alerts, phone, status from users where id = ${userId}`;
  if (!user || user.status !== "active") return;

  const wanted = n.channels ?? ["in_app", "email"];
  const channels: Channel[] = ["in_app"];
  if (wanted.includes("email") && user.emailAlerts) channels.push("email");
  if (wanted.includes("whatsapp") && user.whatsappAlerts && user.phone) channels.push("whatsapp");

  for (const channel of channels) {
    await tx`
      select enqueue_notification(
        ${userId}::uuid, ${channel}, ${n.kind}, ${n.title}, ${n.body}, ${n.link ?? null},
        ${n.dedupe ? `${n.kind}:${n.dedupe}:${userId}` : null})`;
  }
}

/** Notify everyone holding one of `roles` (e.g. the CEO about a new investor). */
export async function notifyRoles(tx: Tx, roles: string[], n: Notice) {
  const users = await tx`select id from users where role = any(${roles}) and status = 'active'`;
  for (const u of users) await notify(tx, u.id, n);
}
