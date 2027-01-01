# PRD: Monetization

Status: active, 2026-11-30. Owner: Dakota.
Inputs: the former `docs/research/monetization.md` (folded in here and removed), `docs/stripe-setup.md`, `docs/research/preset-visibility.md` (#19), pack references (#6), upload gating (#20), `docs/implementation-plans/site-roadmap.md` (Market)

## Summary

Fractaleyez has a free tier and two paid subscriptions, plus one-time pack purchases later. Entitlements, quotas, client locks, the premium preview and Stripe subscriptions in test mode are built. This PRD records the model and the decisions behind it, and plans what is left: one lock for fractal types, orbit types, logo types, elements and people effects, a final sweep of what each plan gets, closing the preview's server gaps, pack purchases and going live.

## Problem

The visualizer gives away everything it can do, so there is nothing to pay for beyond quotas, and the new fractal and orbit types would widen that gap. The paid tiers need features that are worth paying for, shown to free users rather than hidden, and enforced on the server so a lock is more than a display.

## Goals

1. Every plan's quotas and features come from one table (`server/services/entitlements.ts`), read by the server to enforce and by the client (via `/api/me`) to lock.
2. Every locked feature stays visible, disabled with the rainbow premium outline, and opens the upgrade prompt.
3. Every client lock has a matching server refusal, so a modified client cannot save locked content.
4. Free users can see what each paid feature does (premium preview, option preview, free presets that use Lucid options) before paying.
5. Plans are bought and changed through Stripe, and the plan is only ever written from Stripe's own data.

## Non-goals

- The creator market (seller records, Stripe Connect payouts, moderation). It belongs to the Market in `site-roadmap.md`; this PRD only keeps the model ready for it (`Pack.origin`, `PackPurchase` shaped for a `sellerId`).
- Final prices and quota numbers. The table holds placeholders, tuned after real usage.
- Annual pricing and launch discounts (open question).

## Users

- **Guest**: signed out. Uses the app locally, never writes to the server.
- **Dream** (`free`): signed in, small quotas, free content, previews of the rest.
- **Lucid** (`tier1`, about $5/mo): every premium feature and the built-in premium packs, mid quotas.
- **Third Eye** (`tier2`, about $20/mo): everything Lucid has, unlimited quotas, every pack.
- **Admin** (the owner): makes the built-in content, no limits.

## Model

- **Plan** (subscription) sets quotas and which pack groups are included. **Pack ownership** (one-time purchase) is separate: a user can load a preset if any pack they are entitled to contains it.
- Stored plan ids stay neutral (`free`, `tier1`, `tier2`; Stripe lookup keys `tier1_monthly`, `tier2_monthly`). Display names live in `src/config/plans.config.ts`, so a rename never touches the database, Stripe or the webhook.
- `getEntitlements(plan, { isAdmin })` derives quotas and `features` from the table. Gates ask it questions; the client never decides access.
- `Pack.origin` is `builtIn` (owner-made, including the `@user` builds) or `creator`. Tier inclusion follows `origin`, not `isPremium` alone, and a pack without `origin` reads as `builtIn`. Setting `origin` or marking a pack premium is admin-only in the service layer.
- Pack updates are dynamic: Lucid keeps access to built-in packs released after they subscribe.

## Tiers

| | Guest | Dream | Lucid | Third Eye |
|---|---|---|---|---|
| Saved presets | 0 (local only) | 3 | 15 | unlimited |
| Particle uploads | 0 | 3 | 15 | unlimited |
| Private packs | 0 | 1 | 3 | unlimited |
| Public packs | 0 | 0 | 3 | unlimited |
| Built-in premium packs | preview | preview | yes | yes |
| Creator packs | n/a | purchase | purchase | all (until creators launch) |

Lucid and up get every premium feature; only quotas differ between them. Once a creator market exists, Third Eye changes to all `builtIn` packs, with creator packs purchase-only or discounted. No migration is needed since `origin` already exists.

## Feature gating

Legend: yes = available, locked = visible but disabled with an upgrade prompt.

| Feature | Guest | Dream | Lucid | Third Eye | Status |
|---|---|---|---|---|---|
| Load presets, edit from the default configuration | yes | yes | yes | yes | built |
| Edit a free built-in preset | yes | yes | yes | yes | built |
| Save a modified copy of a free built-in preset | locked | quota | quota | unlimited | built |
| Modify a premium preset during its preview | locked | locked | n/a | n/a | built |
| Custom fractal path (Shape pad's Manual mode) | locked | locked | yes | yes | built |
| Free options (see Free and Lucid options) | yes | yes | yes | yes | built, elements M5.5 |
| Lucid options | preview | preview | yes | yes | built, elements M5.5 |
| Play a free or shared preset that uses a Lucid option or a hand-picked fractal shape | yes | yes | yes | yes | built |
| Change that option's own knobs, or save a copy that still uses it | locked | locked | yes | yes | built, elements M5.5 |
| Save over an own preset that already uses it | n/a | yes | yes | yes | built |

- **Locked means visible.** Hiding a control would hide what the paid tiers offer.
- **Premium preview.** 15s, once per preset per local day (`usePremiumTrial`, `previewRecord.ts`). Config controls are inert inside `PreviewLockFrame` and the config hotkeys stand down (`previewLock`). A preset already previewed today opens the upgrade prompt. The record is a soft nudge; server entitlements protect the content.
- **Free and Lucid options.** An option is one choice in a group below: a type, an element or an effect. One lock covers them all (`features.allOptions`). Each group's free options come from one list in config, read by the client and the server, and an option that is not on the list needs Lucid, so new ones start locked. This split is a proposal until the plan sweep (M9):

  | Group | Free | Lucid |
  |---|---|---|
  | Fractal types | Classic | every other type |
  | Orbit types | Hopalong | Golden and later types |
  | Logo types | Single, Zoom, Ring | Edge, Tree, Spiral |
  | Elements (`docs/prd/elements-layer.md`) | Rain | Lightning, Fire, Ice, Quake |
  | People: Trail (`docs/prd/people-effects.md`) | Off, Color | Smear, Echoes |
  | People: Outline | Glow | Contours, Shockwave, Disperse |
  | People: Follow | Third eye | Tunnel, Lean and later ones |
  | Logo: Outline (the same effects around the logo) | Glow | Contours, Shockwave, Disperse |

- **Previewing a Lucid option.** Locked options stay in their pickers and chips with the rainbow outline (`premium-outline`). Picking one runs the premium preview that presets already have: 15s with the config locked, once per local day, then the upgrade prompt, and the look from before comes back. Only the picker it was picked from stays usable, to switch back or try another. The time starts when the option is on screen, not while its people model or the camera is still starting. One that never shows uses no preview: a machine that can't run the model shows its reason, and an effect switched off before it showed can be previewed later. While an effect has no layer to show on (Video off, or the logo for its own), picking it opens the upgrade prompt and its preview waits. Chips that combine preview on top of the ones that are on, and a locked one that is on can always be switched off.
- **Presets that use Lucid options.** Loading does not change. Free and shared presets play as made for everyone, with no time limit, and a preset in a premium pack keeps its 15s preview. For Guest and Dream, a Lucid option in a free preset shows the rainbow outline with its own knobs locked, and every other control works. Saving a copy opens the upgrade prompt until that option is switched to a free one or off. This lets Lucid options be shared publicly (Reddit posts, demos).
- **Adding the lock to a picker or chips.** `useOptionLock(group)` (`src/components/upgrade/OptionPreviewProvider.tsx`) gives the outline (`lockClass`), the props for the picker's root (`pickerProps`) and `pick`, which every click goes through (`combines` for chips). `optionAccess` is the rule under it (locked, marked or open): a new group stays locked during a tour unless it is added to its `TOUR_GROUPS`, and then its buttons also show `mark`. `OptionKnobs` wraps an option's own controls. Own controls are the five orbit knobs; the logo's four bloom knobs and Cycle; the fractal's Morph slider and Shape pad, which move on that Type's own map; and a trail's Length, Silhouette and Mask Layers. Contours and Shockwave share the Out / In switch and all four outline effects share Reach: each locks while only locked effects that are on read it, and stays open with Glow on.
- **Unlocking over time.** New options stay behind their feature flags until this lock is in, so nothing free is taken away later. After launch, options move to the free list one at a time, each one something to announce.
- **Later for options:** a rotating free option (one Lucid option free each week) and earned unlocks (finishing onboarding, sharing a clip, saving a first preset).

## Enforcement

Server-side, in the service layer, through `EntitlementService`:

- `PresetService.savePreset`: a new preset counts against `savedPresets`; overwriting an own preset never does. With `sourcePresetId`, refuses 403 `premium_preview` when every pack the source is in fails `canUsePack`.
- `PresetService.savePreset` also refuses, with 403 `premium_option`, a Dream save that uses a Lucid option (Guests can't save at all). Overwriting an own preset keeps the Lucid options it already uses, so a preset stays editable after a downgrade, after the tour, or when an option it was saved with is no longer free (logo Edge, Tree and Spiral were free before M5); adding one it didn't have is refused, for the tour's preset too. The free list is `FREE_OPTIONS` in `src/config/freeOptions.config.ts`; an option of a layer that is off or not in the stack doesn't count (the people effects belong to Video, the logo's outline effects to the logo). A hand-picked fractal shape is refused the same way, as an option group of its own (`fractalShape`) that `features.customFractalPath` opens instead of `features.allOptions`.
- `UploadService`: each R2 upload is recorded in `Upload` and counted; the one `?kind=avatar` copy of the Clerk photo is free.
- `PackService.createPack`: counts against `privatePacks` (packs have no visibility until #19, so `publicPacks` is not enforced yet), admin-only for premium or priced packs, sets `origin`.
- Refusals are 403 with `code: 'quota_exceeded'`, `'premium_preview'` or `'premium_option'`. Admins have no limits.
- **Downgrade and lapse:** existing content stays, loads and can be saved over, over the limit and with its Lucid options included; only new content is refused. Nothing is deleted or locked. Purchased packs are unaffected by plan changes.

## Billing

- `BillingService` creates Checkout (`subscription` mode for plans, `payment` mode for packs) and Customer Portal sessions (`/api/billing`).
- `BillingService.reconcile` is the only writer of `User.plan` and `User.billing`. It reads all of the customer's subscriptions and applies the one that decides the plan (`pickSubscription`: highest plan, then newest). It runs from `/api/stripeWebhook` (raw body, signature checked) and from the billing requests themselves, so a late or missing webhook can't leave the wrong plan. A success redirect never grants anything.
- Without `STRIPE_SECRET_KEY`, billing reports itself unavailable and the Plan tab shows the tiers without buttons. Setup is in `docs/stripe-setup.md`.
- Pack purchases are one-time and permanent. `PackPurchase`: `userId`, `packId`, `stripeSessionId`, `createdAt`, shaped so a `sellerId` and fee can be added later. `charge.refunded` removes the purchase.
- Business: the existing c0d3ster LLC and EIN, a second Stripe account under the same login for Fractaleyez. Check the DBA filing and SaaS sales tax before going live. Not legal or tax advice.

## Milestones

Stacks: `core: M1 -> M2 -> M3 -> M4`, `types: M5.1 -> M5.2`, `solo: M5.4, M5.5, M6`, `purchases: M7`, `launch: M9 -> M8`

### M1: Entitlement foundation

Status: done
`User.plan`, `Pack.origin`, `getEntitlements`, the `/api/me` payload, admin-only guards; an admin can set a plan by hand.
Acceptance: `/api/me` returns `entitlements` for each plan; a non-admin cannot set `origin` or mark a pack premium.
Depends on: none
Open decision: none

### M2: Quota enforcement

Status: done
Preset save, upload and pack creation limits with read-only-over-limit behavior.
Acceptance: the save, upload or pack past a quota returns 403 `quota_exceeded`; content over the limit after a downgrade still loads.
Depends on: M1
Open decision: none

### M3: Client gating and premium preview

Status: done
Entitlements wired into `ParticleSpriteHud`, the preset list and pack tabs; upgrade prompts; the one-shot 15s preview with locked controls; the custom fractal path lock.
Acceptance: each locked control shows the rainbow outline and opens the upgrade prompt; a preset previewed today opens the prompt directly; a save from a preview returns 403 `premium_preview`.
Depends on: M2
Open decision: none

### M4: Stripe subscriptions, test mode

Status: done
Checkout, Customer Portal, webhook and `reconcile`.
Acceptance: a test-mode checkout sets the plan, a cancel in the portal returns it to Dream, and replaying or reordering webhooks leaves the same plan.
Depends on: M3
Open decision: none

### M5: One lock for types and effects

Status: types and people effects built (M5.1, M5.2, M5.4), elements left (M5.5)
The rules for free and Lucid options in Feature gating, for fractal types, orbit types, logo types, elements and people effects. See Proposed issues.
Depends on: M3
Open decision: none

### M6: Close the preview's server gaps

Status: todo
Premium preset configs are still served by id to anyone, and a save without `sourcePresetId` is not refused. Serve premium configs only to entitled users or to a running preview, and require `sourcePresetId` on saves of a loaded preset.
Acceptance: fetching a premium preset's config by id as Dream outside a preview is refused; a save that leaves out `sourcePresetId` for a loaded premium preset is refused.
Depends on: M3
Open decision: how a preview gets the config without opening it to everyone (a short-lived preview token, or a preview-only response).

### M7: Pack purchases

Status: todo
One-time Checkout in `payment` mode, the `PackPurchase` collection, the entitlement lookup counting purchases, and refunds.
Acceptance: buying a pack in test mode lets the buyer load its presets on any plan; a refund removes access; a plan change does not.
Depends on: M4, #6
Open decision: none

### M8: Go live

Status: todo
Live keys, tax settings, the DBA, terms and privacy pages, receipt emails.
Acceptance: a live-mode subscription and refund complete end to end; terms and privacy pages are linked from the Plan tab and checkout.
Depends on: M4, M9
Open decision: final prices and quotas (Open questions 2).

### M9: Plan sweep

Status: todo
Before go-live and the marketing push, go through every feature in the app and settle which plan it is on, in one pass. See Proposed issues.
Depends on: M5
Open decision: the final split, decided by the owner.

## Proposed issues

- **M5.1 Option entitlement and server refusal.** Add `features.allOptions` (false for `free`, true for Lucid and up and admins) and the config list of free options per group, starting with fractal, orbit and logo types. `PresetService.savePreset` refuses a Guest or Dream save that uses a Lucid option. Acceptance: a Dream save with Golden as the orbit type returns 403; the same save with Hopalong succeeds; a Lucid save with Golden succeeds; a Dream save with the logo on Ring succeeds and on Spiral returns 403; moving Golden to the free list, with no other change, lets the Dream save through; an option missing from the list is refused. Depends on: none.
- **M5.2 Rainbow outline and preview on types.** Put the existing outline (`premiumOutline.css`) and the existing preview (`usePremiumTrial`, `previewRecord`, `previewLock`) on the fractal, orbit and logo Type pickers, written so any picker or chip can use them. No change to how presets load. Acceptance: as Dream, picking Golden shows it reacting to audio for 15s with the config locked and no way to save, then the upgrade prompt, and dismissing it brings the earlier look back; picking it again the same day opens the prompt at once; Edge, Tree and Spiral do the same and Single, Zoom and Ring stay free; a free preset and a shared link that use Golden play past 15s with only Golden's knobs locked, and saving a copy opens the prompt until the type is Hopalong; premium presets preview as before; the lock works for a pick-one list and for chips that combine. Depends on: M5.1.
- **M5.4 Lock the people effects.** Add the Trail, Outline and Follow groups to the list and the lock, before the `peopleEffects` flag comes off. Acceptance: as a guest, Color echoes, Glow and Third eye work and stay on; Contours previews for 15s, counted from when it shows and not while the model downloads; a machine that can't run the model shows the reason and uses no preview; a free preset with Contours plays in full; a Dream save with Contours returns 403. Depends on: M5.2, People Effects M4.
- **M5.5 Lock the elements.** Add the elements to the list and the lock, before the `elementsLayer` flag comes off. Acceptance: as Dream, Rain is free and Lightning previews for 15s; a free preset with Lightning plays in full; a Dream save with Lightning returns 403; Fire, Ice, Quake and Clouds start locked as they ship. Depends on: M5.2, Elements Layer M4.
- **M9 Plan sweep.** List every feature in the app, the flagged ones included, with the plan it is on today and a proposed one, for the owner to decide. Covers the options above, Open questions 1, and the quotas. Acceptance: every feature has a row in Feature gating with a decided plan; the free list and `entitlements.ts` match it; Open questions 1 is closed. Depends on: M5.4, M5.5. Open decision: the final split, decided by the owner.

## Open questions

1. Which tier gets each unplaced feature: external config window, video layer, logo layer, camera macros, extra layer slots beyond a cap, high-resolution or recording features. Decided in the plan sweep (M9).
2. Final tier prices and quotas, after real usage.
3. Annual pricing and any launch discount.
4. Whether guests get any server-side presence (analytics, rate limits) beyond local-only use.
5. When to add the rotating free option and earned unlocks, and which actions earn an unlock.
