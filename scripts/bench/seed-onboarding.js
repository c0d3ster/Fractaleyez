// A new browser profile is a first visit, which waits for a click on the landing before it asks for the microphone. Seeding the flag
// makes the page start as it does for a returning visitor. The key is ONBOARDING_SEEN_KEY in src/utils/firstVisit.ts.
const ONBOARDING_SEEN_KEY = 'onboardingSeen'

// target: a Playwright context or page. Call it before the first goto.
const seedOnboarding = (target) => target.addInitScript((key) => {
  if (window !== window.top) return
  try { localStorage.setItem(key, '1') } catch { /* about:blank has no storage */ }
}, ONBOARDING_SEEN_KEY)

module.exports = { ONBOARDING_SEEN_KEY, seedOnboarding }
