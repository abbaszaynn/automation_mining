# Finance and the investor portal

The **Finance** page and the **investor portal** show money from
**Zirconix** (zirconix.gbmines.com), the company's finance app. Zirconix is
the only record of money. Deposits, transfers to directors, receipts and the
four-director approvals all happen there. This platform only **reads** it, so
both always show the same figures.

```
 Zirconix (Supabase)                             Operations platform
 ─────────────────────                           ─────────────────────────────────
 account_deposits ─┐                             /finance      CEO, admin, finance
 disbursements ────┤  ops.* views  ──ops_reader──▶ /projects/:id  Money panel
 expenditures ─────┤  (read-only)                /portal       investors (own money only)
 projects, investors, tags (0026) ┘
                                                 bank_statements  (entered here, with the file)
```

## Where each figure comes from

| Figure | Source |
|---|---|
| Money received, per investor and per project | Zirconix deposits, tagged with an investor and a project |
| Sent to site | Zirconix transfers (disbursements) tagged with the project, not voided or rejected |
| Spent | Zirconix expenditures under those transfers (receipts attached in Zirconix) |
| Left | received − spent. Split into *with directors* (sent − spent) and *in the bank* (received − sent) |
| Account balances | Zirconix deposits − transfers, per account |
| Statement balance | Entered on this platform by finance from the bank statement, with the statement attached |
| Site-reported costs | The project ledger on this platform (Kumail's daily entries). Shown next to Zirconix's figure for comparison only |

## Who sees what

| Role | Finance page | Project money panel | Investor portal |
|---|---|---|---|
| Chief Executive, Administrator | yes, can enter statements | yes | — |
| Finance | yes, can enter statements | yes | — |
| Department head, Compliance | — | yes (project totals only) | — |
| **Investor** | — | — | only the projects ticked for them, and only their own payments |

The database enforces the investor rule (`db/migrations/0009_finance_investors.sql`).
An investor has no company access. Row-level security shows them only:

- their projects;
- each project's non-voided site entries;
- the mine each project works.

Tasks, letters, leads, the vault and bank statements return nothing. The
Zirconix query adds `investor_id = <theirs>` to deposits and commitments. An
investor account not yet linked to a Zirconix investor sees no payments at
all, never other people's.

## Bank statement check

1. Finance opens **Finance → Statement balance**.
2. They choose the account and enter the statement date and closing balance.
3. They attach the statement.
4. The platform asks Zirconix for that account's balance **on that date** and
   stores it next to the entry.

The account then shows one of these:

- **Matches**;
- **Bank +/− PKR …** when the two differ by PKR 1 or more;
- a warning when the last statement is more than 35 days old.

A difference usually means a deposit or transfer is missing in Zirconix. Fix
it there, then enter the next statement. Entries are never edited.
Statement files are encrypted like every upload and kept out of the document
vault. Only finance and the executives can open them, and each view is
written to the audit trail.

## Connecting Zirconix (one time)

1. **Review and apply** Zirconix migration
   `supabase/migrations/0026_investors_projects_ops_link.sql` (Zirconix repo,
   branch `ops-platform-link`). It adds:
   - the `projects`, `investors` and `investor_commitments` tables;
   - tags on deposits and transfers;
   - the `ops` views;
   - the `ops_reader` role.

   It does not change any existing money row.
2. In Zirconix's Supabase SQL editor, give the reader a password:
   ```sql
   alter role ops_reader with login password '<long random password>';
   ```
3. On the operations server, set it in `deploy/.env` and restart:
   ```
   ZIRCONIX_DATABASE_URL=postgres://ops_reader.<zirconix-ref>:<password>@<session-pooler-host>:5432/postgres?sslmode=require
   ```
   Use the session pooler host shown under Zirconix's Supabase **Connect**.
4. In Zirconix, add **Project Hilal Abad**, its investors and their
   commitments. Tag each investor deposit with its investor and project, and
   each transfer for the site with the project. Until the Zirconix screens for
   this are added, a finance officer can do it in the SQL editor.

   The `created_by` and `tagged_by` columns default to the signed-in
   director. In the SQL editor there is no signed-in director, so pass a
   director's id yourself:
   ```sql
   insert into projects (entity_id, code, name, status, created_by)
     values ('<entity id>', 'hilal-abad', 'Project Hilal Abad', 'planning', '<director id>');
   insert into investors (entity_id, name, created_by) values ('<entity id>', 'Investor name', '<director id>');
   insert into investor_commitments (entity_id, investor_id, project_id, committed_amount, share_percent, created_by)
     values ('<entity id>', '<investor id>', '<project id>', 10000000, 40, '<director id>');
   insert into deposit_allocations (entity_id, deposit_id, investor_id, project_id, tagged_by)
     values ('<entity id>', '<deposit id>', '<investor id>', '<project id>', '<director id>');
   insert into disbursement_projects (entity_id, disbursement_id, project_id, tagged_by)
     values ('<entity id>', '<transfer id>', '<project id>', '<director id>');
   ```
5. Link the two projects: on this platform, open **Projects → Project Hilal
   Abad → Edit project → Project in Zirconix**.
6. Give each investor an account under **People & access → Add person**:
   - role **Investor**;
   - their record in Zirconix;
   - their project(s).

   They sign in here with two-factor, like everyone else.

## Local development

`npm run dev` on a demo database starts a sample Zirconix (`zirconix_demo`
database, made-up figures, same `ops` views and `ops_reader` role). It also
adds a sample investor account, `investor.demo@gbmines.com`, which uses the
demo password. Pages show a "Sample figures" notice. Set
`ZIRCONIX_DATABASE_URL` to use a real Zirconix instead.
