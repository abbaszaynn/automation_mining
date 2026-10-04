import "./env";
import { sql } from "../src/server/db";
import { migrate } from "./migrate";
import { seed } from "./seed";

/**
 * First run on the production server: real companies, sites and website
 * content, plus ONE administrator. No demo people, letters or leads.
 *   npx tsx scripts/setup-production.ts admin@gbmines.com "Full Name"
 */
async function main() {
  const [email, ...nameParts] = process.argv.slice(2);
  const name = nameParts.join(" ").trim();
  if (!email || !/^[^@\s]+@[^@\s]+$/.test(email) || !name) {
    console.error('Usage: npx tsx scripts/setup-production.ts admin@example.com "Full Name"');
    process.exit(1);
  }
  await migrate();
  const [{ n }] = await sql`select count(*)::int as n from companies`;
  if (n > 0) throw new Error("This database is already set up. Refusing to run twice.");
  await seed({ demo: false, admin: { email: email.toLowerCase(), name } });
  await sql.end();
}
main().catch(async (e) => {
  console.error(e.message ?? e);
  await sql.end();
  process.exit(1);
});
