import type { Ctx, Tx } from "./db";

/**
 * Append to the tamper-evident audit log inside the caller's transaction, so
 * the record and the change it describes commit or roll back together.
 */
export async function audit(
  tx: Tx,
  ctx: Ctx,
  action: string,
  entity: string,
  entityId: string | null,
  details: Record<string, unknown> = {},
  companyId: string | null = null
) {
  await tx`
    select audit_append(
      ${ctx.userId}::uuid, ${ctx.label}, ${action}, ${entity}, ${entityId},
      ${companyId}::uuid, ${ctx.ip ?? null}, ${tx.json(details as never)}
    )`;
}
