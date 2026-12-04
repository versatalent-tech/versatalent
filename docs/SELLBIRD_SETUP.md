# Sellbird → CRM

Sellbird (the outreach tool that runs on the agency's computer) reports what
happens to the brands and agencies it emails, and the CRM follows on its own:

| In Sellbird | In the CRM |
|---|---|
| You approve an email and it goes out | **Clients**: the company (brand or agency, with website and city) and the contact (job title, email, lawful basis "legitimate interest"). **Pipeline**: a deal "*Company*: outreach" at **Lead**, source Outreach, with the email on its timeline. Follow-ups are logged on the same deal. |
| They reply | The reply is on the deal's timeline |
| They say yes (to the casting brief, or to a call) | The deal moves **Lead → Qualified** (deals already further along are left alone) |
| They opt out or say no | The contact is marked **Do not contact**; the deal stays for you to close |
| A call is booked | **Qualified**, plus a meeting under CRM → Meetings when Sellbird knows the time |

People are matched by email and companies by website, then name, so nothing
is duplicated, and details someone typed into the CRM are never overwritten.
New records are created by "Sellbird" with no owner (admins see them); set an
owner on a deal to hand it to a manager.

## Set it up

1. Make a long random secret, for example `openssl rand -hex 32`.
2. **Netlify** → Site configuration → Environment variables: add
   `SELLBIRD_WEBHOOK_SECRET` with that value, then redeploy. Until it is set,
   the endpoint answers 503 and stores nothing.
3. **Sellbird**, in its `.env`:

   ```
   SELLBIRD_WEBHOOK_SECRET=<the same value>
   VERSATALENT_SELLBIRD_URL=https://versatalent.netlify.app/api/webhooks/sellbird
   ```

   and in `sellbird.local.yaml`, for replies and booked calls:

   ```yaml
   webhooks:
     - url: https://versatalent.netlify.app/api/webhooks/sellbird
       secret_env: SELLBIRD_WEBHOOK_SECRET
       events: [reply.received, meeting.booked]
   ```

   Approved emails are sent by the `sellbird-versatalent` extension
   (installed into Sellbird's environment with `pip install -e`).

## How it is secured

`POST /api/webhooks/sellbird` accepts only requests signed with the shared
secret (`Sellbird-Signature: t=…,v1=…`, HMAC-SHA256 of `"<t>.<body>"`) and no
more than five minutes old. Anything else gets 401. Bodies over 256 KB are
refused.

Code: `src/app/api/webhooks/sellbird/route.ts`, `src/lib/integrations/sellbird.ts`,
`src/lib/db/repositories/sellbird-sync.ts`. Tests: `e2e/tests/sellbird-sync.spec.ts`.
