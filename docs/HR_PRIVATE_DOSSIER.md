# Private HR dossier (local implementation)

`/hr/dossier/[employeeId]` uses `attendance_employees.id`, **not** a login, site member, generic Record, or payroll ID. Select the employee's workspace and click **Open private dossier**. Navigation/prefetch alone does not read private content. The page clears its private state on close, backgrounding or scope changes. Downloads are private responses under the user's session; never share downloaded copies outside approved channels.

From `/employee/[id]`, select **Private documents → Open private documents**. With `read_documents`, the table shows the document label, type, validity dates and a private download link. With `write_documents`, use **Attach a private PDF**; users who also have read access see the new row after the attachment is saved. The demo allows adding sample PDFs to the current employee page in browser memory only, without accessing the dossier or making a network upload. Leaving or reloading the page discards those files.

**Details → Show personal details** exposes contact email, phone, birth date, home address and emergency contact to actors with `read_fields`. Editing also requires `write_fields`. Personnel data is separate from Auth identity and attendance enrollment, is never backfilled from either, and is excluded from directory reads and search. Reads and writes generate metadata-only audit events. Deploy `20261207010500_hr_employee_personal_details.sql` after the private dossier migration.

## Authorization and provisioning

Deploy `20261205023000_hr_private.sql` only after the attendance people, workspace license and location-restriction migrations, through the separately approved migration process. **No grants are seeded.** A directory entry, reporting relationship, employee identity, site ownership, HR admin role or payroll permission alone grants no access. Each RPC matches the requested employee to the requested site and the database-verified `auth.uid()` to an unexpired capability. It rejects anonymous, banned or deleted accounts and also requires a current, licensed workspace role in a nonarchived site. Location-restricted (including legacy restrictions) and assigned-only members are not eligible for site-wide grants. There is no branch- or per-person grant in this pilot.

An authorized database operator, after verifying the site, grantee, scope, purpose, approver, ticket and expiration, provisions **individual rows** of `hr_private.capabilities(site_id,user_id,capability,valid_until,approval_reference)`. Use a short, finite expiration. Explicitly delete a grant to revoke; delete and regrant to extend or change it. The database records grant/revoke events with the operator identity, target, capability, expiry and approval reference. Do not put sensitive values in the reference. Remove grants during offboarding or scope changes; renewed workspace membership can otherwise make a still-current grant effective again. No self-grant, Team mutation, app-based delegation or service key is provided.

| Capability | Grants (nothing implied) |
|---|---|
| `define_fields` | Read private definitions; create a **site-wide** private field with a required label, purpose and immutable type. Max 64/site. |
| `read_fields` | Read definitions and values for this site's dossiers. |
| `write_fields` | Read definitions and set/clear values; does not reveal current values. |
| `read_documents` | List attachment metadata and download bytes. |
| `write_documents` | Attach one PDF and its label, contract/certificate/other type and optional validity dates; no list or download. |
| `read_audit` | See the latest 50 employee-scoped access/mutation events, actor IDs and item references; no data values, bytes or grant access. |

Text (2,000 characters), boolean, ISO calendar date and number (up to 9 integer and 6 fractional digits) types are checked in SQL, not just in the form. **Private** is the only supported classification; do not store payroll, credentials, clinical or legally regulated data without an appropriate reviewed policy. No private field participates in generic search, attendance responses, Records, exports, assistants or chart links. Set/clear is last-write-wins; definitions cannot be silently retyped or republished. No editable employment history, compensation, self-service or protected-contact-specific workflows are provided here.

## Attachment and audit boundary

PDFs (max 512 KiB, 20 per employee) are stored atomically with metadata as bounded `bytea` in a private PostgreSQL schema with RLS enabled, no client table privileges and no Storage objects. There are **no public, signed or externally supplied file URLs**. This avoids unaudited direct object reads. The cookie-scoped download handler verifies identity, checks the capability again through `hr_download_pdf`, and returns the original bytes as a no-store attachment with a generated filename and `nosniff`; there is no inline rendering. A validity interval describes the document, not who can access its history. PDF signature/EOF checks are format checks only: **no sanitization, antivirus, encryption with a per-site key, or authenticity guarantee**. Use trusted, scanned PDFs only. There is no generic document import or blob-store integration.

Successful RPC reads, downloads, writes, clears and audit reviews write metadata-only audit events in the same transaction. This records database release of data, not evidence of human viewing. Denied operations roll back and do not leave an audit row. Private rows are not accessible via the Data API or service role; database owner/backup operators remain trusted. Do not expose `hr_private` in PostgREST, enable arbitrary user SQL or allow clients to request transaction rollback. Verify PostgREST always commits successful volatile RPCs. Keep statements, RPC parameters and response bodies out of query/request telemetry; `p_pdf` and `p_value` are sensitive. Use restricted encrypted backups and audit access to the backups separately.

Before adoption, approve retention/erasure (including backup expiry), grant reviews, malware scanning, volume limits, database/audit monitoring and legal requirements. There is no automatic deletion, retention scheduler, immutable external audit archive, download revocation after receipt, or grant administration UI. Audit history outside the latest employee events (including site-wide definition and capability changes) is available only to an authorized database operator. Never use a public bucket or service-role bypass to work around these limits.

## Local validation

`npm exec -- jest --runInBand --runTestsByPath __tests__/hr/private-postgres.test.ts __tests__/hr/private-actions.test.ts __tests__/hr/private-dossier.test.tsx` uses a disposable socket-only PostgreSQL cluster and mocked request-boundary/UI tests. Configure local PostgreSQL binaries with `LICENSE_TEST_PG_BIN` if necessary; confirm the SQL suite ran rather than skipped. No live calls or remote migrations are needed.
