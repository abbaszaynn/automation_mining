import type { Tx } from "../db";

export async function lookups(tx: Tx) {
  const [users, companies, departments, authorities] = await Promise.all([
    tx<{ id: string; name: string; role: string; title: string | null }[]>`select id, name, role, title from users where status = 'active' order by name`,
    tx<{ id: string; name: string }[]>`select id, name from companies order by kind = 'parent' desc, name`,
    tx<{ id: string; name: string }[]>`select id, name from departments order by name`,
    tx<{ id: string; name: string; shortName: string | null }[]>`select id, name, short_name from authorities order by name`,
  ]);
  return { users, companies, departments, authorities };
}

const STOP = new Set(
  "what which who is are was were the a an with for to of on in at by from pending open due show me list all any there has have do does our we task tasks deadline deadlines letter letters about".split(" ")
);

/** Turns "What is pending with the Mines Department?" into "mines department". */
export function keywords(q: string | undefined) {
  if (!q) return null;
  const words = q
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
  return words.length ? words : null;
}
