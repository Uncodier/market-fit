# Site ownership transfer

In **Settings → General**, above **Danger Zone**, the primary owner enters the
recipient's exact email address and confirms with their own account password.
There is no directory, autocomplete, or membership prerequisite. An OAuth-only
owner must set an account password before using this control.

- For an eligible account with a verified address, the transfer is immediate.
- For a new or unverified address, Makinari sends an Auth email. The site stays
  with its current owner until the recipient verifies their identity and explicitly
  accepts. Opening the link, creating an account, or joining the team does not
  itself transfer ownership. A pending ownership invitation is not a team grant.
- The invitation expires after 24 hours. The owner can resend by submitting the address again, replace a pending offer
  with a different address, or cancel a pending transfer using their password.
  A mail delivery failure is not proof of delivery; retry or cancel the offer.
  **Cancel pending invitation** is shown only after the status check confirms
  an unexpired invitation for the selected site.
- On completion the recipient becomes the primary owner and the former owner
  remains an active admin. If the license cannot support the resulting team,
  the handover fails rather than silently removing someone else's access. The
  operation does not replace payment methods or reauthorize external services.

## Authorization

`POST /api/sites/transfer-ownership` accepts only `{ siteId, email, password }`;
its `/cancel` action accepts only `{ siteId, password }`. The server authenticates
the actor, checks access to this site rather than other sites they belong to,
verifies primary ownership, and confirms the password using an isolated Auth
client. Both actions share the fail-closed archival rate limit of five attempts
per user per five minutes. The service-only RPC rechecks the owner under lock
before resolving an exact Auth email. No public account lookup is exposed.

`GET /api/sites/transfer-ownership/status?siteId=…` checks site access and uses
the signed-in user's database client. The read-only RPC independently checks
primary ownership and returns only the expiry of an active offer, or `null`.

Acceptance uses a user-scoped RPC, not the sender's service role. The opaque
invitation ID is insufficient on its own: the recipient's verified Auth email
must match and the offer must still be current. Changing ownership or archiving
the site invalidates prior offers. The final transaction rechecks eligibility
and commits the primary owner and both membership changes together.

## Rollout

The [original member-only migration](../supabase/migrations/20261201010000_transfer_site_ownership.sql)
was applied to shared Makinari on December 1, 2026. The
[email workflow migration](../supabase/migrations/20261201220000_site_ownership_email_transfer.sql)
and the dependent [invitation status migration](../supabase/migrations/20261207231100_site_ownership_invitation_status.sql)
were applied together to shared Makinari on December 8, 2026 UTC. Exact-source
history and function grants were verified. The old member-only RPC is no longer
callable by the application roles. No invitations were sent and no ownership
was transferred. The matching application API and UI still require deployment.

Configure `NEXT_PUBLIC_APP_URL` to the canonical HTTPS app origin. Allow that
origin's `/auth/ownership-invitation?invitationId=<uuid>` destination in
Supabase Auth. Both the Invite and Magic Link templates must preserve the
supplied `RedirectTo`: use the Auth confirmation URL or a same-origin
`/auth/confirm` or `/api/auth/confirm` token-hash template that carries it as
the encoded `redirect_to` (or `next`). Do not substitute a generic sign-in
page or put the site or role in Auth metadata. Redis admission, password
authentication and Auth email delivery must be available. Test the complete
mailbox-to-browser handoff with disposable accounts before enabling it for
customers. Do not use a customer site to test the transfer.

### Acceptance checks on an isolated installation

1. Use a primary owner who also has a restricted member role on another site.
   Enter a verified nonmember's email. Confirm that no search runs while typing
   and that ownership changes only after entering the current owner's password.
2. On a separate disposable site, enter an unused mailbox. Check that the sender
   remains the owner after delivery. In a separate browser, open the email,
   verify the address, review the site name, and explicitly accept. Verify both
   roles after refreshing each browser.
3. Cancel or replace an invitation before opening it. The original link must
   neither reveal the site name nor permit acceptance, even by its recipient.
   With an active link, a different verified account must also be denied.
4. Repeat at the team's seat limit. If the former owner and other reserved seats
   cannot be retained, verify that membership and primary ownership are unchanged.