export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string };

export const ok = <T,>(message?: string, data?: T): ActionResult<T> => ({ ok: true, message, data });
export const fail = (error: string): ActionResult<never> => ({ ok: false, error });
