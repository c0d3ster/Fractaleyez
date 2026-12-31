/**
 * One run at a time. Asking again for the same key joins the run that is on; another key gets a run of its own after it, so a sign-in as
 * somebody else is not left with the last account's answer.
 */
export const singleFlight = (): ((key: string | null, run: () => Promise<void>) => Promise<void>) => {
  let running: { key: string | null; done: Promise<void> } | null = null
  return (key, run) => {
    if (running?.key === key) return running.done
    const done: Promise<void> = (running ? running.done.then(run, run) : run()).finally(() => {
      if (running?.done === done) running = null
    })
    running = { key, done }
    return done
  }
}
