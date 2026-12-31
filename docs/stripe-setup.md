# Stripe setup

How subscriptions are wired, and the steps outside the code to make them work. The plan and tiers are in `docs/prd/monetization.md`.

## How it works

- Tiers: Dream (free), Lucid (`tier1`) and Third Eye (`tier2`). Stored ids are neutral. The names, display prices and perks are in `src/config/plans.config.ts`.
- `GET /api/billing` returns the viewer's plan and subscription state. `POST /api/billing` with `{ action: 'checkout', plan: 'tier1' | 'tier2', interval?: 'monthly' | 'yearly' }` returns a Stripe Checkout URL, and with `{ action: 'portal' }` a Customer Portal URL. Both need auth.
- The Plan tab in the account modal (`src/components/settings/PlanPage.tsx`) calls these. A free user gets a "Go Lucid" or "Go Third Eye" button that redirects to Checkout. A subscriber gets "Upgrade to Third Eye" or "Switch to Lucid", which opens the Portal straight on the confirm page for that plan (a `subscription_update_confirm` flow on the same subscription, prorated as the portal config says), and "Manage billing" for the full Portal: cancel, change the card or see invoices. A subscription already set to cancel opens the Portal home instead, where it can be renewed first.
- `User.plan` and `User.billing` are written only from Stripe's own data, by `BillingService.reconcile`, which reads all of the customer's subscriptions and applies the one that decides the plan (highest plan, then newest). It runs on every webhook event (`POST /api/stripeWebhook`) and on the billing requests themselves (opening the Plan tab, starting a checkout), so redelivered, out-of-order, late or missing events all land on the same state. The success redirect grants nothing.
- A customer has at most one open subscription Checkout. Starting a checkout reuses an open session for the same price and return URL (two tabs on Go Lucid both land on the same session, which can only be paid once), and expires any other open subscription session of that customer (Lucid in one tab, then Third Eye in another: the Lucid tab can no longer be paid). A session lasts an hour (`CHECKOUT_LIFETIME_S`, Stripe's default is 24), and one with under 10 minutes left is replaced rather than reused. Two clicks in the same instant can still both create one; `reconcile` then picks the plan as before.
- Without `STRIPE_SECRET_KEY` the Plan tab shows the tiers with "Paid plans are coming soon" instead of buttons, so a deployment can ship the code before Stripe is set up there.
- Prices are found by lookup key, `<plan>_<interval>`: `tier1_monthly`, `tier2_monthly`, and optionally `tier1_yearly` and `tier2_yearly`. No price ids live in env vars.
- `/api/me` also returns `plan`, `entitlements` (`server/services/entitlements.ts`) and `usage`. The server enforces the quotas on every create (see the monetization doc, Enforcement points), and the client's locks and upgrade prompts read the same numbers. Back from Checkout (`?billing=`), the app calls `GET /api/billing` to reconcile, then re-reads the plan and the pack list.

## Stripe dashboard (test mode)

1. Products (done): Lucid at $5/month with lookup key `tier1_monthly`, and Third Eye at $20/month with `tier2_monthly`.
2. Customer Portal (done): a configuration tagged `metadata.app = fractaleyez`, edited in the dashboard (Settings, Billing, Customer portal). `BillingService` finds it by that tag when it opens the portal, and falls back to the dashboard's default config if there's none, so keep the tag on any replacement. It allows cancel at period end, switching between the plan prices with the prorated difference invoiced right away (`always_invoice`), card updates, invoice history and email updates, with quantity changes off, and links the terms and privacy pages. Test: `bpc_1UcKJ1CaVNXxCE3wQ0w1zs2g`. Live: `bpc_1UdjmT2RTj0kJ6eZmkEtQ4H5`. Add any new prices (yearly) to its plan switching in both modes.
3. Branding (optional): under Settings, Branding, add the logo, icon and colors. Under Settings, Public details, set the business name to `Fractaleyez` and the statement descriptor to `FRACTALEYEZ`.
4. API key: a restricted test key (`rk_test_...`) is enough, with Customer portal Write, Products Read, Prices Read, Checkout Sessions Write, Customers Write and Subscriptions Write (account deletion cancels a subscription immediately). Use it as `STRIPE_SECRET_KEY`.

## Env vars

| Var | Where | Value |
|---|---|---|
| `STRIPE_SECRET_KEY` | `.env`, Vercel | the restricted `rk_test_...` key (a live one on Vercel Production at launch) |
| `STRIPE_WEBHOOK_SECRET` | `.env`, Vercel | `whsec_...`: locally from `stripe listen`, on Vercel from the dashboard endpoint |
| `APP_URL` | optional | Where Stripe returns the user. Without it, the request's Origin is used (`http://localhost:3000` in dev). |

Without the Stripe vars, every other route still works. Only `/api/billing` and the webhook fail.

## Local testing

1. Install the Stripe CLI and run `stripe login` once.
2. Run `stripe listen --forward-to localhost:8080/api/stripeWebhook`. It prints a `whsec_...`; put that in `.env` as `STRIPE_WEBHOOK_SECRET`. The secret stays the same across runs on the same machine.
3. Run `pnpm dev`. Sign in, open the account menu, Manage account, Plan, and click Go Lucid.
4. Pay with the test card `4242 4242 4242 4242`, any future expiry, any CVC.
5. Back on the app, reopen the Plan tab. It should say Lucid, with a renewal date. The `stripe listen` terminal shows the events with 200s.
6. Try Manage billing: switch to Third Eye, then cancel. The tab follows each change (cancel shows "Ends ...", and the plan stays until the period ends).
7. To check a lapse without waiting a month, cancel the subscription immediately in the dashboard. The plan drops to Dream.

If payments go through but `stripe listen` shows no events, the CLI is logged into a different account or sandbox than the API key (an organization has several). Run `stripe login` again and pick the account the products are in. The app doesn't depend on the webhook alone: opening the Plan tab and starting a checkout both read the customer's subscriptions from Stripe and apply them (`BillingService.reconcile`), so a late or missing webhook can't leave the wrong plan or allow a second subscription.

To set a plan by hand without Stripe (for gating work), run `db.users.updateOne({ clerkId: '<id>' }, { $set: { plan: 'tier1' } })` in Mongo.

## Vercel

1. Add `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` to the Preview and Development environments (test keys).
2. In Stripe, under Developers, Webhooks, add an endpoint at `https://<domain>/api/stripeWebhook` with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused` and `customer.subscription.resumed`. Its signing secret is the Vercel `STRIPE_WEBHOOK_SECRET`. Preview deployments behind Vercel Deployment Protection reject Stripe's calls, so point the test endpoint at a deployment Stripe can reach.
3. Databases: Production's `MONGO_URI` points at the `prod` database and Preview and Development at `dev`, so test-mode payments on a preview never touch real users. Previews also need the Clerk development keys to sign in at all: see `docs/preview-environment.md`.
4. Plan: the whole API is one Vercel function (`api/index.ts`), so the Hobby plan's function limit no longer matters. Selling subscriptions needs Pro, since Hobby is for non-commercial use only, and the Vercel team is on Pro.

## Going live

- Done: the live restricted key has the same permissions, the live prices kept their lookup keys, the live portal config is set up (above), and the live webhook (`we_1Udjm42RTj0kJ6eZkEoXSNSH`, `https://www.fractaleyez.com/api/stripeWebhook`, the six events) signs with the Vercel Production `STRIPE_WEBHOOK_SECRET`.
- Test and live are separate data in Stripe: a customer id from test mode doesn't exist in live. The dev and prod databases are already separate, so this only matters if test-mode data is copied into prod.
- Revisit tax (Stripe Tax and SaaS taxability per state), terms and privacy pages, and receipt emails (Settings, Emails).
