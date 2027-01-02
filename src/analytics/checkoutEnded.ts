import type { PlanId } from '../config/plans.config'
import type { AnalyticsEvent } from './trackEvent'

/**
 * The event for a return from Stripe: `billingReturn` is the address's `billing` value, and `plan` what the server read from Stripe, or
 * null when it could not. The address alone never counts as paid.
 */
export const checkoutEnded = (billingReturn: string, plan: PlanId | null): AnalyticsEvent => {
  if (billingReturn !== 'success') return { name: 'Checkout ended', outcome: 'left' }
  if (plan === null || plan === 'free') return { name: 'Checkout ended', outcome: 'unconfirmed' }
  return { name: 'Checkout ended', outcome: 'paid', plan }
}
