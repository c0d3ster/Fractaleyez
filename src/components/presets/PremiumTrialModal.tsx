import React from 'react'
import './PremiumTrialModal.css'

type PremiumTrialModalProps = {
  /** What was previewed: a pack, or an option. */
  name: string
  /** What Lucid and Third Eye do for it, after "Go Lucid or Third Eye to". */
  perk: string
  onDismiss: () => void
  /** Opens the upgrade prompt (Lucid and up include every built-in premium pack and option). */
  onSubscribe: () => void
}

export const PremiumTrialModal = ({ name, perk, onDismiss, onSubscribe }: PremiumTrialModalProps): React.ReactElement => (
  <div className='premium-trial-overlay'>
    <div className='premium-trial-card'>
      <div className='premium-trial-badge'>✦ Premium</div>
      <h2 className='premium-trial-title'>You're previewing {name}</h2>
      <p className='premium-trial-body'>
        Go Lucid or Third Eye to {perk}.
      </p>
      <div className='premium-trial-actions'>
        <button className='premium-trial-subscribe' onClick={onSubscribe}>Subscribe</button>
        <button className='premium-trial-dismiss' onClick={onDismiss}>Maybe Later</button>
      </div>
    </div>
  </div>
)
