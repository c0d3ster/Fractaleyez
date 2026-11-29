import React from 'react'

import { PLAN_LABELS, PLAN_ORDER, PLAN_PERKS, PLAN_PRICE_LABELS } from '../../config/plans.config'
import { type BillingAction, describeStatus, isSameAction, usePlanBilling } from '../settings/PlanPage'
import { sheetTierAction } from './planTierActions'

// The account sheet's Plan view (no design): the three tiers stacked as rows, all on screen at once in the sheet's fixed height. Each
// row has the tier's name and price, its perks on one wrapped line, and on the right the upgrade (every tier above the viewer's) or
// Manage billing (a subscriber's own tier). The viewer's tier is outlined and marked Current. The billing status, when there is one,
// is the last line; the legal links are in the view's head (SheetPlanLegal). Billing goes through the same path as the desktop Plan
// tab (usePlanBilling).

export const SheetPlan = (): React.ReactElement => {
  const { billing, error, pending, run } = usePlanBilling()

  if (!billing) {
    return (
      <div className='sheet-plan' data-sheet-plan='loading'>
        <p className={error ? 'sheet-plan__error' : 'sheet-plan__note'}>{error ?? 'Loading your plan...'}</p>
      </div>
    )
  }

  const note = error ?? describeStatus(billing) ?? (billing.available ? null : 'Paid plans are coming soon.')

  const button = (action: BillingAction, label: string, kind: 'upgrade' | 'manage'): React.ReactElement => (
    <button
      type='button'
      className={`sheet-plan__button sheet-plan__button--${kind}`}
      data-plan-action={kind}
      disabled={pending !== null}
      onClick={() => void run(action)}
    >
      {isSameAction(pending, action) ? 'Opening...' : label}
    </button>
  )

  return (
    <div className='sheet-plan' data-sheet-plan={billing.plan}>
      {PLAN_ORDER.map((tier) => {
        const current = tier === billing.plan
        const action = sheetTierAction(tier, billing)
        return (
          <div
            key={tier}
            className={`sheet-plan__tier${current ? ' sheet-plan__tier--current' : ''}`}
            data-plan-tier={tier}
            aria-current={current ? 'true' : undefined}
          >
            <div className='sheet-plan__head'>
              <span className='sheet-plan__name'>{PLAN_LABELS[tier]}</span>
              <span className='sheet-plan__price'>{PLAN_PRICE_LABELS[tier]}</span>
              {current && <span className='sheet-plan__current'>Current</span>}
              {action?.kind === 'upgrade' && button({ action: 'checkout', plan: action.plan }, `Upgrade to ${PLAN_LABELS[action.plan]}`, 'upgrade')}
              {action?.kind === 'manage' && button({ action: 'portal' }, 'Manage billing', 'manage')}
            </div>
            <p className='sheet-plan__perks'>{PLAN_PERKS[tier].join(' · ')}</p>
          </div>
        )
      })}
      {note && <p className={error ? 'sheet-plan__error' : 'sheet-plan__note'}>{note}</p>}
    </div>
  )
}

/** Terms and Privacy, in the Plan view's head beside its title, so the tiers keep the body's height. */
export const SheetPlanLegal = (): React.ReactElement => (
  <span className='sheet-plan__legal'>
    <a href='/terms' target='_blank' rel='noopener'>Terms</a>
    <a href='/privacy' target='_blank' rel='noopener'>Privacy</a>
  </span>
)
