# Watchful Cyber · first US Meta test

The goal is to estimate the cost of a completed free report and a new Plus invitation request for each ad. Only the latter indicates product interest. Neither measures a paid customer or verifies ownership of an address.

## Before publishing

1. **Confirm the domain and offer.** Use a domain you control. Connect it to the existing Vercel project for this repository, confirm HTTPS, and verify that redirects preserve the query string. Check hosting plan eligibility for a commercial funnel. Verify that you can actually invite people in 1–2 weeks or remove the estimate. Arrange a monitored inbox and invitation process. The current app saves requests but sends no mail.
2. **Check provider permissions.** Confirm that the proposed commercial lead funnel qualifies for the selected plan and the credit placement with [XposedOrNot](https://xposedornot.com/terms). Check the [LeakCheck public API terms](https://docs.leakcheck.io/public-api/lookup). Both credits are in the Terms. Check the optional name searches, opt-out links, usage limits, and public profile and password services before buying traffic. Hold the listings ad until its feature is verified.
3. **Review disclosure and deletion.** The current report retention disclosure appears in Terms and Conditions. Review the planned US audience and business against applicable notice requirements. For example, covered businesses in California have a [notice at collection requirement](https://oag.ca.gov/privacy/ccpa). Restrict database access to authorized operators, review backup retention and access logs, and prevent request bodies, query values from provider calls and form inputs from entering monitoring tools. Confirm that the email-only deletion form is appropriate before launch. It currently allows removal without proof of ownership.
4. **Prepare staging.** Keep staging data separate. Check the linked project, production branch and automatic deployment settings before any push. Apply the migration to a test database first. Keep a rollback copy of the previous app and function. The database is shared, so verify the legacy anonymous RPC grants are no longer in use. The migration revokes them.
5. **Prepare storage.** Apply [schema.sql](supabase/schema.sql), enable [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) and apply [retention.sql](supabase/retention.sql). Verify the hourly job succeeds. Report contacts become eligible for deletion after 30 days. Check the purge before sending traffic. Saved invitation requests have separate permission and persist until deletion.
6. **Connect the server.** Set a random, application-specific SAFE_STORE_SECRET in Vercel server variables. Save only its lowercase SHA-256 hex digest as SAFE_STORE_SECRET_SHA256 in [Supabase Edge Function secrets](https://supabase.com/docs/guides/functions/secrets). Hash the exact string with no newline. Use different secrets per environment. Verify SUPABASE_URL and SUPABASE_KEY target the right database. The current server expects a bearer-compatible gateway key. Verify [gateway authentication](https://supabase.com/docs/guides/functions/auth) with an actual write in staging. Deploy the updated [safe-store function](supabase/functions/safe-store/index.ts) together with its matching server. An old server cannot call the new function. Schedule a coordinated cutover or use separate staging and production projects. Roll back the function and app together.
7. **Protect the funnel.** Enable shared rate limits for scan, signup, event and deletion routes and monitor failed writes. Local in-memory limits reset on cold starts. Confirm none of the private data files, dashboard, SQL or secrets are served from the public site. The report endpoint requires storage to succeed. A failed write returns a retry message.
8. **Test production before spending.** Run an authorized check with a controlled address using a separate QA campaign and ID. Verify the score, CTA opens, invitation request, duplicate rejection, deletion, and CSV totals. Exclude QA from paid dates. Check the landing page on a phone and in Facebook’s in-app browser. Stop if provider errors, ad ID loss or conversion discrepancies appear.

## Meta setup

Use the personal Facebook login in [Ads Manager](https://adsmanager.facebook.com/). Confirm ad eligibility, billing in USD, account time zone, and permission to advertise through a Watchful Cyber Facebook Page or an eligible Instagram business account. [Meta’s setup guidance](https://business-auth.facebook.com/business/learn/courses/ads-manager) explains the identity requirement. Resolve any restrictions with Meta before proceeding.

Start with a US website traffic test. Keep targeting, placements, landing page and offer consistent. Start with the free breach check and account recovery messages. Add public listings once name search is cleared. A single ad set may deliver unevenly. For a controlled comparison use an experiment or comparable budgets. Approve a total limit and end date before activation. No Pixel, remarketing, audience upload or Conversions API is needed for this measurement. Meta will not see the on-site conversions for optimization.

Use the public HTTPS destination and the URL parameters in the ad drafts. The placeholders are templates to validate in the actual account. For each ad, check the final landing URL contains a numeric ad_id matching Ads Manager. If necessary set that ID manually, update it on every duplicate, and omit optional unresolved parameters. Never put any visitor identifier in these tags.

```text
utm_source=meta&utm_medium=paid_social&utm_campaign=us_waitlist_v1&utm_content=email_check&ad_id=REPLACE_WITH_NUMERIC_AD_ID
```

Only the ad ID and source drive the cost join. Campaign, creative, campaign ID, ad set ID, publisher and placement stay available for diagnosis. Tags persist on the current landing URL and through the report and Plus form. Untagged returns, cross-device activity and view-through credit are outside this test. Links may be shared and automated visits can inflate counts. Use the dashboard for the same date range as the spend export.

## Daily scorecard

1. Export only the test ads from Ads Manager in English as a daily ad-level CSV. Include Day or daily Reporting starts and Reporting ends, Ad ID, Ad name, Amount spent (USD) and Link clicks. Use one row per day per ad and no extra breakdowns or summary rows. Avoid spreadsheet software that rounds long IDs.
2. Open the private dashboard locally. Load the unedited spend CSV and select the ad account time zone. Run the generated SQL in the Supabase SQL editor, export every result row and load that second CSV. Check the date range and any unmatched ads. A blank or missing spend day can suppress a cost. Only add zero spend when confirmed. There is no automatic billing connection.
3. Compare total ad spend divided by link clicks, completed reports and first accepted signups respectively. Divide new signups by reports for the signup rate. A zero denominator displays a dash. Spend on ads with no conversions stays in blended cost. The dashboard also shows attempts, errors, report displays, top and bottom CTA opens, dialog opens, and the priority chosen on signup. Report generation is counted on the server. Browser milestones can be lost if a visitor leaves.
4. Treat an inexpensive report with few invitation requests as a reason to examine the ad promise and offer. Compare the cost per new signup first. Validate willingness to pay separately. Set the maximum acceptable signup cost from expected contribution per paying customer multiplied by the assumed fraction of signups who pay. Revisit that assumption after actual sales.

Repeated successful checks count as separate reports. A zero score or one functioning breach source can still produce a report. Samples, failed scans and repeated signups for a retained email do not earn credit. The first accepted signup gets the credit even if a later visit comes through a different ad. A new signup after deletion counts again. Historical counts survive deletion. The older campaign view counts retained contacts and is unsuitable for historical cost reporting.

## Private operations

Keep raw records in the restricted database. Review them only in the private SQL editor. Never export these rows to Meta or the dashboard. A checked email can differ from the invitation email. Only an explicit Plus request allows email about access.

```sql
select created_at, email, score, source, campaign, creative, ad_id
from public.safe_report_contacts
where created_at > now() - interval '720 hours'
order by created_at desc
limit 100;
```

To check for repeat reports without exporting any addresses, use the same time zone and dates as the ad test. This comparison covers retained records only.

```sql
select ad_id, count(*) as retained_reports, count(distinct email) as distinct_addresses,
       round(avg(score),1) as average_score
from public.safe_report_contacts
where source = 'meta' and created_at > now() - interval '720 hours'
group by ad_id;
```

For local testing use npm test, then npm start. The local dev server stores records in ignored data/reports.jsonl and data/waitlist.jsonl. Expiry runs on startup and hourly while the dev server is running. The following commands rebuild the private dashboard and export only local Meta counts.

```sh
node scripts/build-dashboard.js
npm run --silent meta -- America/New_York > data/daily.csv
```
