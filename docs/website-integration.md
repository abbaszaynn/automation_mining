# gbmines.com ↔ operations platform

## What changed in the website repo (`mining_universe`)

| File | Purpose |
|---|---|
| `src/lib/lead-delivery.ts` | Sends every form to the platform **and** Web3Forms in parallel. Success if either accepts it; the mailto fallback only appears if both fail. |
| `src/app/api/leads/route.ts` | Server-side relay to the platform, so the API key never reaches the browser. Forwards the visitor IP (`x-visitor-ip`) for rate limiting. If the website itself sits behind Cloudflare, forward `CF-Connecting-IP`. |
| `src/components/contact/InvestorDeskForm.tsx`, `ContactForm.tsx` | Use `deliverLead`. Fields and UX are unchanged. |
| `src/lib/ops-content.ts` | Reads published content from the platform, cached 5 minutes, tagged `cms:<type>`. Returns `null` on any problem, so the site falls back to its built-in content and never goes blank. |
| `src/lib/data.ts` | `getNews`, `getGalleryImages` and documents (via `getCompanies`) read from the platform first. |
| `src/app/(site)/faq/page.tsx` | FAQ reads from the platform first. |
| `src/app/api/revalidate/route.ts` | The platform calls this on publish to refresh pages within seconds. Accepts only `cms:*` tags and a shared secret. |

## Vercel environment variables

| Name | Value |
|---|---|
| `OPS_API_URL` | `https://ops.gbmines.com` |
| `OPS_API_KEY` | Key from platform → Settings → API keys (scopes: send leads, read content) |
| `OPS_REVALIDATE_SECRET` | Same value as the platform's `WEBSITE_REVALIDATE_SECRET` |

Keep `NEXT_PUBLIC_WEB3FORMS_ACCESS_KEY` set: the email inbox stays as the second path.

On the platform set `WEBSITE_URL=https://gbmines.com` and
`WEBSITE_REVALIDATE_URL=https://gbmines.com/api/revalidate`.

## How a lead flows

1. Visitor submits the investor desk form.
2. Browser → `gbmines.com/api/leads` → `ops.gbmines.com/api/public/v1/leads`
   (API key, honeypot, 8 per hour per visitor).
3. The platform merges repeats by email, scores the lead, assigns the default
   owner (Settings) and sets a reply deadline of one business day.
4. Owner: bell + email + WhatsApp. CEO: bell + WhatsApp for investor leads
   scoring 50+. Not contacted after 48 hours → CEO is told.
5. In parallel, Web3Forms emails the inbox as before.

## How a publish flows

Editor clicks **Publish** → the draft becomes the live version → the platform
calls `/api/revalidate` → the website refetches → visitors see it. If the call
fails, the site still updates within five minutes.

## Next wiring steps (stored in the CMS, not yet read by the site)

- **Leadership**: `DIRECTORS` is imported directly by client components
  (`AboutExperience`, `DirectorsSection`, `WhoWeAreSection`). Fetch in the
  parent server page and pass as a prop.
- **Contact details**: `SITE.email/phone/address` are constants used in
  metadata and schema. Read the `setting` entries in the root layout.
- **Announcements**: add a banner component to the site layout reading `announcement`.
- **Document requests**: the "On request" buttons can post `form: "document_request"`
  with `requested_document` to `/api/leads`; the platform already accepts it.
