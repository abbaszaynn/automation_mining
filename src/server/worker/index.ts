import "../../../scripts/env";
import { readLetter, extractText } from "../ai/reader";
import { audit } from "../audit";
import { asSystem, SYSTEM, sql, type Tx } from "../db";
import { env } from "../env";
import { notify, notifyRoles } from "../services/notify";
import { createTask } from "../services/tasks";
import { publish, revalidateWebsite, type CmsType } from "../services/cms";
import { getFile } from "../storage";
import { formatDate, formatDateTime, plural } from "@/lib/utils";
import { sendEmail, sendWhatsApp } from "./delivery";

/**
 * The automation engine. Every step is an idempotent scan over the database,
 * so the worker can crash, restart or run late and nothing is skipped or sent
 * twice: reminder_log and notification dedupe keys guarantee "exactly once".
 */

const ctx = { ...SYSTEM, label: "Automation" };
const DAY = 86_400_000;

function karachiNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: env.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hour12: false,
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24, year: Number(parts.year) };
}

async function setting<T>(tx: Tx, key: string, fallback: T): Promise<T> {
  const [row] = await tx`select value from settings where key = ${key}`;
  return (row?.value as T) ?? fallback;
}

// ── 1. Reminders and escalation ──────────────────────────────────────────────

async function remindersAndEscalation() {
  await asSystem(async (tx) => {
    const reminderDays = await setting<number[]>(tx, "tasks.reminder_days", [7, 3, 1]);
    const ceoAfterHours = await setting<number>(tx, "tasks.escalate_ceo_after_hours", 48);

    const tasks = await tx`
      select t.id, t.ref, t.title, t.due_at, t.owner_id, t.company_id, t.escalation_level, t.priority,
             d.head_id, u.name as owner_name, c.name as company_name
      from tasks t
      left join departments d on d.id = t.department_id
      left join users u on u.id = t.owner_id
      left join companies c on c.id = t.company_id
      where t.status in ('open','in_progress')`;

    for (const t of tasks) {
      const msLeft = new Date(t.dueAt).getTime() - Date.now();
      const daysLeft = msLeft / DAY;
      const link = `/deadlines/${t.id}`;

      // Upcoming: one reminder per threshold, owner only.
      if (msLeft > 0 && t.ownerId) {
        for (const d of [...reminderDays].sort((a, b) => a - b)) {
          if (daysLeft <= d) {
            const kind = `d${d}`;
            const [logged] = await tx`insert into reminder_log (task_id, kind) values (${t.id}, ${kind}) on conflict do nothing returning task_id`;
            if (logged) {
              await notify(tx, t.ownerId, {
                kind: "task.reminder",
                title: `${d === 1 ? "Due tomorrow" : `Due in ${d} days`}: ${t.title}`,
                body: `${t.ref} is due ${formatDateTime(t.dueAt)}. Upload proof when done, or ask your manager to reschedule.`,
                link,
                dedupe: `${t.id}:${kind}`,
                channels: d === 1 ? ["in_app", "email", "whatsapp"] : ["in_app", "email"],
              });
              await tx`insert into task_events (task_id, company_id, type, note) values (${t.id}, ${t.companyId}, 'reminder', ${`${d}-day reminder sent`})`;
            }
            break; // only the nearest threshold
          }
        }
      }

      // Overdue, level 1: department head (and the owner hears about it too).
      if (msLeft <= 0 && t.escalationLevel < 1) {
        const [logged] = await tx`insert into reminder_log (task_id, kind) values (${t.id}, 'overdue_l1') on conflict do nothing returning task_id`;
        if (logged) {
          await tx`update tasks set escalation_level = 1 where id = ${t.id}`;
          const notice = {
            kind: "task.overdue",
            title: `Overdue: ${t.title}`,
            body: `${t.ref}${t.companyName ? ` (${t.companyName})` : ""} passed its deadline of ${formatDateTime(t.dueAt)}. Owner: ${t.ownerName ?? "unassigned"}.`,
            link,
            dedupe: `${t.id}:l1`,
            channels: ["in_app", "email", "whatsapp"] as ("in_app" | "email" | "whatsapp")[],
          };
          if (t.ownerId) await notify(tx, t.ownerId, notice);
          if (t.headId && t.headId !== t.ownerId) await notify(tx, t.headId, notice);
          else if (!t.headId) await notifyRoles(tx, ["ceo"], notice); // no department head: straight to the CEO
          await tx`insert into task_events (task_id, company_id, type, note) values (${t.id}, ${t.companyId}, 'escalated', 'Deadline missed: escalated to department head')`;
          await audit(tx, ctx, "task.escalated", "task", t.id, { level: 1 }, t.companyId);
        }
      }

      // Overdue, level 2: the CEO.
      if (msLeft <= -ceoAfterHours * 3600_000 && t.escalationLevel < 2) {
        const [logged] = await tx`insert into reminder_log (task_id, kind) values (${t.id}, 'overdue_l2') on conflict do nothing returning task_id`;
        if (logged) {
          await tx`update tasks set escalation_level = 2 where id = ${t.id}`;
          await notifyRoles(tx, ["ceo"], {
            kind: "task.escalated",
            title: `Escalated to you: ${t.title}`,
            body: `${t.ref} is ${Math.floor(-daysLeft)} day(s) overdue and still open. Owner: ${t.ownerName ?? "unassigned"}.`,
            link,
            dedupe: `${t.id}:l2`,
            channels: ["in_app", "whatsapp"],
          });
          await tx`insert into task_events (task_id, company_id, type, note) values (${t.id}, ${t.companyId}, 'escalated', 'Still overdue: escalated to the CEO')`;
          await audit(tx, ctx, "task.escalated", "task", t.id, { level: 2 }, t.companyId);
        }
      }
    }
  });
}

// ── 2. Compliance calendar (leases + statutory filings) ──────────────────────

type CalendarItem = { key: string; title: string; month: number; day: number; kind: string; leadDays: number };

const DEFAULT_CALENDAR: CalendarItem[] = [
  { key: "secp-agm", title: "Hold AGM and adopt annual accounts", month: 10, day: 28, kind: "filing", leadDays: 45 },
  { key: "secp-annual-return", title: "File annual return with SECP", month: 11, day: 27, kind: "filing", leadDays: 30 },
  { key: "fbr-income-tax", title: "File company income tax return with FBR", month: 12, day: 31, kind: "filing", leadDays: 45 },
];

async function complianceCalendar() {
  const { date, year } = karachiNow();
  await asSystem(async (tx) => {
    const last = await setting<string | null>(tx, "worker.calendar_ran", null);
    if (last === date) return;

    const [owner] = await tx`
      select coalesce((select (value #>> '{}')::uuid from settings where key = 'compliance.default_owner'),
                      (select id from users where role = 'compliance' and status = 'active' order by created_at limit 1),
                      (select id from users where role = 'admin' and status = 'active' order by created_at limit 1)) as id`;
    const ownerId: string | null = owner?.id ?? null;

    // Leases: renewal application 90 days before expiry, annual fees on their month.
    const leases = await tx`select * from leases where status not in ('relinquished')`;
    for (const l of leases) {
      if (l.expiresOn) {
        const exp = new Date(l.expiresOn);
        const daysLeft = (exp.getTime() - Date.now()) / DAY;
        if (daysLeft < 0 && l.status !== "expired") {
          await tx`update leases set status = 'expired' where id = ${l.id}`;
          await notifyRoles(tx, ["ceo", "compliance"], {
            kind: "lease.expired",
            title: `Lease expired: ${l.name}`,
            body: `${l.leaseNo} expired on ${formatDate(exp, true)}. Confirm renewal status with the Mines Department.`,
            link: `/leases/${l.id}`,
            dedupe: `${l.id}:${l.expiresOn}`,
            channels: ["in_app", "email", "whatsapp"],
          });
        } else if (daysLeft <= 180) {
          if (daysLeft <= 90 && l.status === "active") await tx`update leases set status = 'renewal_due' where id = ${l.id}`;
          const due = new Date(exp.getTime() - 90 * DAY);
          await createTask(tx, ctx, {
            title: `Apply to renew ${l.name} (${l.leaseNo})`,
            description: `Lease expires ${formatDate(exp, true)}. Prepare the renewal application, fee challan and supporting documents for the Mines & Minerals Department.`,
            kind: "renewal",
            priority: "high",
            ownerId,
            dueAt: due.getTime() < Date.now() ? new Date(Date.now() + 7 * DAY) : due,
            companyId: l.companyId,
            leaseId: l.id,
            source: "lease",
            sourceKey: `lease:${l.id}:renewal:${String(l.expiresOn).slice(0, 10)}`,
          });
        }
      }
      if (l.annualFee && l.feeDueMonth) {
        let y = year;
        let due = new Date(Date.UTC(y, l.feeDueMonth - 1, 1, 7));
        // A fee date already behind us when first generated belongs to next year;
        // the platform cannot know whether this year's was paid before go-live.
        if (due.getTime() < Date.now()) due = new Date(Date.UTC(++y, l.feeDueMonth - 1, 1, 7));
        if ((due.getTime() - Date.now()) / DAY <= 45) {
          await createTask(tx, ctx, {
            title: `Pay annual fee for ${l.name}`,
            description: `${l.feeCurrency} ${Number(l.annualFee).toLocaleString("en-PK")} for lease ${l.leaseNo}. Attach the paid challan as proof.`,
            kind: "payment",
            priority: "high",
            ownerId,
            dueAt: due,
            companyId: l.companyId,
            leaseId: l.id,
            source: "lease",
            sourceKey: `lease:${l.id}:fee:${y}`,
          });
        }
      }
    }

    // Statutory filings, per company.
    const calendar = await setting<CalendarItem[]>(tx, "compliance.calendar", DEFAULT_CALENDAR);
    const companies = await tx`select id, name from companies`;
    for (const c of companies) {
      for (const item of calendar) {
        for (const y of [year, year + 1]) {
          const due = new Date(Date.UTC(y, item.month - 1, item.day, 7));
          const lead = (due.getTime() - Date.now()) / DAY;
          if (lead < -1 || lead > item.leadDays) continue;
          await createTask(tx, ctx, {
            title: `${item.title} — ${c.name}`,
            description: "Generated by the compliance calendar. Dates are editable defaults in Settings; confirm them with your company secretary.",
            kind: item.kind,
            priority: "high",
            ownerId,
            dueAt: due,
            companyId: c.id,
            source: "compliance_calendar",
            sourceKey: `company:${c.id}:${item.key}:${y}`,
          });
        }
      }
    }

    await tx`insert into settings (key, value) values ('worker.calendar_ran', ${tx.json(date)}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
  });
}

// ── 3. Lead follow-ups ───────────────────────────────────────────────────────

async function leadFollowups() {
  const { date } = karachiNow();
  await asSystem(async (tx) => {
    const due = await tx`
      select id, ref, name, owner_id, stage from leads
      where owner_id is not null and next_followup_at <= now() and stage not in ('won','lost') and duplicate_of is null`;
    for (const l of due) {
      await notify(tx, l.ownerId, {
        kind: "lead.followup",
        title: `Follow up with ${l.name}`,
        body: `${l.ref} is waiting on a reply. Log the call or email on the lead and set the next follow-up date.`,
        link: `/leads/${l.id}`,
        dedupe: `${l.id}:${date}`,
      });
    }
    const stale = await tx`
      select id, ref, name, entity from leads
      where stage = 'new' and created_at < now() - interval '48 hours' and last_contacted_at is null and duplicate_of is null`;
    for (const l of stale) {
      await notifyRoles(tx, ["ceo"], {
        kind: "lead.stale",
        title: `Lead not contacted for 2 days: ${l.name}`,
        body: `${l.ref}${l.entity ? ` (${l.entity})` : ""} has not been contacted since it arrived.`,
        link: `/leads/${l.id}`,
        dedupe: l.id,
        channels: ["in_app", "whatsapp"],
      });
    }
  });
}

// ── 4. Scheduled website publishing ──────────────────────────────────────────

async function scheduledPublishing() {
  const types = await asSystem(async (tx) => {
    const due = await tx`select id from cms_entries where status = 'scheduled' and scheduled_for <= now()`;
    const out = new Set<CmsType>();
    for (const e of due) out.add(await publish(tx, ctx, e.id));
    return [...out];
  });
  if (types.length) await revalidateWebsite(types);
}

// ── 5. Daily digest ──────────────────────────────────────────────────────────

async function dailyDigest() {
  const { date, hour } = karachiNow();
  await asSystem(async (tx) => {
    const users = await tx`select id, name, role from users where status = 'active' and digest_hour = ${hour}`;
    for (const u of users) {
      const [s] = await tx`
        select
          (select count(*)::int from tasks where status in ('open','in_progress') and due_at < now()) as overdue,
          (select count(*)::int from tasks where status in ('open','in_progress') and due_at >= now() and due_at < now() + interval '1 day') as today,
          (select count(*)::int from tasks where status in ('open','in_progress') and due_at >= now() and due_at < now() + interval '7 days') as week,
          (select count(*)::int from tasks where status = 'done' and completed_at > now() - interval '1 day') as done,
          (select count(*)::int from leads where created_at > now() - interval '1 day' and duplicate_of is null) as leads,
          (select count(*)::int from approvals where status = 'pending') as approvals,
          (select count(*)::int from correspondence where received_at > now() - interval '1 day') as letters`;
      const parts = [
        s.overdue ? `${plural(s.overdue, "task")} overdue` : "nothing overdue",
        `${s.today} due today, ${s.week} this week`,
        `${s.done} completed yesterday`,
        s.letters ? `${plural(s.letters, "new letter")}` : null,
        s.leads ? `${plural(s.leads, "new lead")}` : null,
        s.approvals ? `${plural(s.approvals, "approval")} waiting for you` : null,
      ].filter(Boolean);
      await notify(tx, u.id, {
        kind: "digest",
        title: `Morning brief, ${formatDate(new Date(), true)}`,
        body: parts.join(" · ") + ".",
        link: "/",
        dedupe: date,
        channels: ["in_app", "email", "whatsapp"],
      });
    }
  });
}

// ── 6. Background jobs (letter reading) ──────────────────────────────────────

async function runJobs() {
  for (;;) {
    const job = await asSystem(async (tx) => {
      const [j] = await tx`
        update jobs set status = 'running', attempts = attempts + 1
        where id = (select id from jobs where status = 'queued' and run_after <= now() order by id for update skip locked limit 1)
        returning *`;
      return j;
    });
    if (!job) return;
    try {
      if (job.kind === "letter.read") await readLetterJob(job.payload);
      await asSystem((tx) => tx`update jobs set status = 'done', finished_at = now() where id = ${job.id}`);
    } catch (err) {
      const msg = (err as Error).message.slice(0, 500);
      console.error(`[jobs] ${job.kind} #${job.id} failed:`, msg);
      await asSystem(
        (tx) => tx`
          update jobs set status = case when attempts >= 3 then 'failed' else 'queued' end,
            run_after = now() + interval '2 minutes', last_error = ${msg}
          where id = ${job.id}`
      );
    }
  }
}

async function readLetterJob(p: { correspondenceId: string }) {
  const row = await asSystem(async (tx) => {
    const [r] = await tx`
      select c.id, c.received_at, c.created_by, c.ref, v.storage_key, v.mime, d.id as document_id
      from correspondence c
      join documents d on d.id = c.document_id
      join document_versions v on v.document_id = d.id and v.version = d.current_version
      where c.id = ${p.correspondenceId}`;
    return r;
  });
  if (!row) return;
  const file = await getFile(row.storageKey);
  const text = await extractText(file, row.mime);
  const extraction = await readLetter(text, new Date(row.receivedAt).toISOString().slice(0, 10));

  await asSystem(async (tx) => {
    await tx`update correspondence set raw_text = ${text.slice(0, 50000)}, ai_extraction = ${tx.json(extraction as never)} where id = ${row.id}`;
    await tx`update documents set ocr_text = ${text.slice(0, 50000)} where id = ${row.documentId}`;
    if (row.createdBy) {
      await notify(tx, row.createdBy, {
        kind: "letter.read",
        title: `Letter ${row.ref} is ready to confirm`,
        body: extraction.actions.length
          ? `Suggested: ${extraction.actions[0].title}${extraction.actions[0].dueDate ? `, due ${extraction.actions[0].dueDate}` : ""}. Check and confirm.`
          : "No clear action found. Open it to add the action and deadline by hand.",
        link: `/correspondence/${row.id}`,
        dedupe: row.id,
        channels: ["in_app"],
      });
    }
  });
}

// ── 7. Outbox delivery ───────────────────────────────────────────────────────

async function deliverOutbox() {
  const batch = await asSystem(
    (tx) => tx`
      update notifications set status = 'sending', attempts = attempts + 1
      where id in (select id from notifications where status = 'queued' and channel in ('email','whatsapp')
                   order by created_at for update skip locked limit 20)
      returning id, channel, title, body, link, user_id, attempts`
  );
  for (const n of batch) {
    try {
      const [u] = await sql`select email, phone from users where id = ${n.userId}`;
      const link = `${env.appUrl}${n.link ?? "/"}`;
      const result =
        n.channel === "email"
          ? await sendEmail(u.email, n.title, `${n.body}\n\nOpen: ${link}\n\n— Durr & Zircon Operations`)
          : await sendWhatsApp(u.phone ?? "", n.title, n.body, link);
      await asSystem(
        (tx) => tx`
          update notifications set status = ${result}, sent_at = now(),
            last_error = ${result === "skipped" ? `${n.channel} not configured: logged only` : null}
          where id = ${n.id}`
      );
    } catch (err) {
      await asSystem(
        (tx) => tx`
          update notifications set status = case when attempts >= 5 then 'failed' else 'queued' end,
            last_error = ${(err as Error).message.slice(0, 500)}
          where id = ${n.id}`
      );
    }
  }
  // In-app notifications need no delivery.
  await asSystem((tx) => tx`update notifications set status = 'sent', sent_at = now() where channel = 'in_app' and status = 'queued'`);
}

// ── 8. Housekeeping ──────────────────────────────────────────────────────────

async function housekeeping() {
  await asSystem(async (tx) => {
    await tx`delete from sessions where expires_at < now() - interval '1 day'`;
    await tx`delete from login_attempts where at < now() - interval '30 days'`;
    await tx`update data_room_grants set revoked_at = now() where revoked_at is null and expires_at < now() - interval '30 days'`;
  });
}

// ── Loop ─────────────────────────────────────────────────────────────────────

async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (err) {
    console.error(`[worker] ${name} failed:`, err);
  }
}

let ticks = 0;
async function tick() {
  await step("jobs", runJobs);
  await step("outbox", deliverOutbox);
  if (ticks % 4 === 0) {
    await step("reminders", remindersAndEscalation);
    await step("cms", scheduledPublishing);
  }
  if (ticks % 20 === 0) {
    await step("calendar", complianceCalendar);
    await step("leads", leadFollowups);
    await step("digest", dailyDigest);
  }
  if (ticks % 240 === 0) await step("housekeeping", housekeeping);
  ticks++;
}

async function main() {
  console.log(`[worker] started · AI: ${env.aiProvider} · timezone ${env.timezone}`);
  let running = true;
  const stop = () => {
    running = false;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  while (running) {
    await tick();
    await new Promise((r) => setTimeout(r, 15_000));
  }
  await sql.end();
  process.exit(0);
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("worker/index.ts") || process.env.DZ_WORKER === "1") {
  main();
}

export { remindersAndEscalation, complianceCalendar, leadFollowups, dailyDigest, deliverOutbox, runJobs };
