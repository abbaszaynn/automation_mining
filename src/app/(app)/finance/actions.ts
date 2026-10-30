"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, type ActionResult } from "@/lib/action";
import { pkr } from "@/lib/projects";
import { formObject, guard, UserError } from "@/server/action";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth/session";
import { withCtx } from "@/server/db";
import { balanceOn } from "@/server/queries/finance";
import { readUpload } from "@/server/services/documents";
import { zirconix } from "@/server/zirconix";

const Statement = z.object({
  accountId: z.string().uuid(),
  statementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  balance: z.coerce.number().min(-1e15).max(1e15),
  note: z.string().trim().max(500).optional(),
});

/**
 * Finance enters the closing balance from a bank statement, with the
 * statement attached. Zirconix's balance for the same day is stored next to
 * it, so any difference is visible and stays on record.
 */
export async function recordStatement(fd: FormData): Promise<ActionResult> {
  return guard(async () => {
    const { ctx } = await requireUser("finance.manage");
    const i = Statement.parse(formObject(fd));
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
    if (i.statementDate > today) throw new UserError("The statement date can't be in the future.");

    const zx = await zirconix(async (zx) => {
      const [account] = await zx<{ name: string }[]>`select name from ops.accounts where id = ${i.accountId}`;
      return account ? { name: account.name, balance: await balanceOn(zx, i.accountId, i.statementDate) } : null;
    });
    if (!zx.ok) throw new UserError("Zirconix can't be reached, so the balance can't be checked. Try again in a minute.");
    if (!zx.data) throw new UserError("That account isn't in Zirconix.");

    const upload = await readUpload(fd.get("file") as File | null);
    const system = zx.data.balance;
    const id = await withCtx(ctx, async (tx) => {
      const [row] = await tx`
        insert into bank_statements ${tx({
          accountId: i.accountId,
          accountName: zx.data!.name,
          statementDate: i.statementDate,
          balance: i.balance,
          systemBalance: system,
          fileKey: upload.key,
          fileName: upload.filename,
          fileMime: upload.mime,
          fileSha256: upload.sha256,
          note: i.note ?? null,
          recordedBy: ctx.userId,
        })} returning id`;
      await audit(tx, ctx, "finance.statement_recorded", "bank_statement", String(row.id), {
        account: zx.data!.name, date: i.statementDate, balance: i.balance, zirconix: system, sha256: upload.sha256,
      });
      return row.id;
    });
    revalidatePath("/finance");
    const diff = i.balance - system;
    return Math.abs(diff) < 1
      ? ok(`Saved. Matches Zirconix (${pkr(system)}).`)
      : ok(`Saved (#${id}). The bank shows ${pkr(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than Zirconix: check for entries missing in Zirconix.`);
  });
}
