import { PLAN_ORDER, type BillingStatus, type PaidPlanId, type PlanId } from '../../config/plans.config'

// What each tier of the account sheet's Plan view offers (pure, so the rules are tested without a DOM): an upgrade on every tier above
// the viewer's, Manage billing on the viewer's own tier for a subscriber, and nothing while billing is not set up. Named apart from
// SheetPlan.tsx so the two never collide on a case-insensitive file system.

export type SheetTierAction = { kind: 'upgrade'; plan: PaidPlanId } | { kind: 'manage' } | null

const isPaid = (plan: PlanId): plan is PaidPlanId => plan !== 'free'

/** The button a tier shows for a viewer on `billing.plan`. */
export const sheetTierAction = (tier: PlanId, billing: Pick<BillingStatus, 'plan' | 'available' | 'canManageBilling'>): SheetTierAction => {
  if (tier === billing.plan) return billing.canManageBilling ? { kind: 'manage' } : null
  if (!billing.available || !isPaid(tier)) return null
  return PLAN_ORDER.indexOf(tier) > PLAN_ORDER.indexOf(billing.plan) ? { kind: 'upgrade', plan: tier } : null
}
