/**
 * One-off: read the content hardcoded in the gbmines.com repo and write it
 * as JSON for the platform seed. Run with the WEBSITE's tsconfig so its "@/"
 * imports resolve:
 *   npx tsx --tsconfig ../GOS/mining_universe/tsconfig.json scripts/export-website.mts
 */
import { writeFileSync } from "node:fs";
const SITE = process.env.WEBSITE_DIR ?? "E:/code/GOS/mining_universe";
const { companies } = await import(`file:///${SITE}/src/lib/companies-data.ts`);
const { news } = await import(`file:///${SITE}/src/lib/data.ts`);
const { GOS_FAQ_ITEMS } = await import(`file:///${SITE}/src/lib/faq-data.ts`);
const { DIRECTORS } = await import(`file:///${SITE}/src/lib/directors.ts`);
const { galleryImages } = await import(`file:///${SITE}/src/lib/gallery-images-data.ts`);
const out = {
  exportedAt: new Date().toISOString(),
  companies: companies.map((c: any) => ({
    id: c.id, name: c.name, status: c.status, leadership: c.leadership, deposits: c.deposits,
    locations: c.locations, documents: c.documents,
  })),
  news, faq: GOS_FAQ_ITEMS, directors: DIRECTORS, gallery: galleryImages,
};
writeFileSync("db/seed/website.json", JSON.stringify(out, null, 1));
console.log(`companies ${out.companies.length}, news ${news.length}, faq ${GOS_FAQ_ITEMS.length}, directors ${DIRECTORS.length}, gallery ${galleryImages.length}`);
