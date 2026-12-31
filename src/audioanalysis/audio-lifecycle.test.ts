import { describe, expect, it, vi } from 'vitest'

import { AudioLifecycle, type MicPermission, type SoundHint } from './audio-lifecycle'

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

type FakeContext = {
  state: string
  resumeResult: 'ok' | 'reject' | 'hang'
  resume: ReturnType<typeof vi.fn<() => Promise<void>>>
  addEventListener: (type: 'statechange', listener: () => void) => void
  setState: (state: string) => void
}

const makeContext = (): FakeContext => {
  let listener: (() => void) | null = null
  const context: FakeContext = {
    state: 'suspended',
    resumeResult: 'ok',
    resume: vi.fn((): Promise<void> => {
      if (context.resumeResult === 'reject') return Promise.reject(new Error('not allowed'))
      if (context.resumeResult === 'hang') return new Promise<void>(() => undefined)
      context.setState('running')
      return Promise.resolve()
    }),
    addEventListener: (_type, next) => {
      listener = next
    },
    setState: (state) => {
      context.state = state
      listener?.()
    },
  }
  return context
}

type FakeTrack = { readyState: string; addEventListener: (type: 'ended', listener: () => void) => void; end: () => void }

type FakeMic = { mediaStream: { getAudioTracks: () => FakeTrack[] }; track: FakeTrack }

const makeMic = (): FakeMic => {
  let onEnded: (() => void) | null = null
  const track: FakeTrack = {
    readyState: 'live',
    addEventListener: (_type, listener) => {
      onEnded = listener
    },
    end: () => {
      track.readyState = 'ended'
      onEnded?.()
    },
  }
  return { track, mediaStream: { getAudioTracks: () => [track] } }
}

type FakeTarget = {
  listeners: Map<string, Set<(event: Event) => void>>
  visibilityState: string
  addEventListener: (type: string, listener: (event: Event) => void) => void
  removeEventListener: (type: string, listener: (event: Event) => void) => void
  fire: (type: string, event?: Partial<PageTransitionEvent>) => void
}

const makeTarget = (): FakeTarget => {
  const listeners = new Map<string, Set<(event: Event) => void>>()
  return {
    listeners,
    visibilityState: 'visible',
    addEventListener: (type, listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(listener)
    },
    removeEventListener: (type, listener) => {
      listeners.get(type)?.delete(listener)
    },
    fire: (type, event = {}) => {
      listeners.get(type)?.forEach((listener) => listener(event as Event))
    },
  }
}

type Options = { permission?: MicPermission | null; micResults?: ('ok' | string)[]; resume?: 'ok' | 'reject' | 'hang'; start?: boolean; now?: () => number }

const setup = ({ permission = null, micResults = ['ok'], resume = 'ok', start = true, now }: Options = {}) => {
  const context = makeContext()
  context.resumeResult = resume
  const mics: FakeMic[] = []
  const hints: SoundHint[] = []
  const results = [...micResults]
  const connectMicrophone = vi.fn((): Promise<FakeMic> => {
    const result = results.shift() ?? 'ok'
    if (result !== 'ok') return Promise.reject(Object.assign(new Error(result), { name: result }))
    const mic = makeMic()
    mics.push(mic)
    return Promise.resolve(mic)
  })
  const deps = {
    context,
    connectMicrophone,
    onMicrophone: vi.fn(),
    queryMicPermission: vi.fn(() => Promise.resolve(permission)),
    pauseDrawing: vi.fn(),
    resumeDrawing: vi.fn(),
    onContextResumed: vi.fn(),
    setHint: (hint: SoundHint): void => {
      hints.push(hint)
    },
    onMicOutcome: vi.fn(),
    now,
  }
  const lifecycle = new AudioLifecycle(deps)
  if (start) lifecycle.start()
  return { lifecycle, context, mics, hints, deps, lastHint: (): SoundHint | undefined => hints[hints.length - 1] }
}

describe('AudioLifecycle', () => {
  it('asks for the microphone and resumes the context at load, and shows no hint when that gets running sound', async () => {
    const { context, deps, mics, hints } = setup()
    // Both asked for synchronously, at load, with no tap.
    expect(context.resume).toHaveBeenCalledOnce()
    expect(deps.connectMicrophone).toHaveBeenCalledOnce()
    await flush()
    expect(deps.onMicrophone).toHaveBeenCalledWith(mics[0])
    expect(context.state).toBe('running')
    expect(hints.every((hint) => hint === null)).toBe(true)
  })

  it('says how each request ended', async () => {
    const { lifecycle, deps } = setup({ micResults: ['NotAllowedError', 'ok'] })
    await flush()
    expect(deps.onMicOutcome.mock.calls).toEqual([['denied']])
    lifecycle.retry()
    await flush()
    expect(deps.onMicOutcome.mock.calls).toEqual([['denied'], ['granted']])
  })

  it.each([
    ['prompt', 'Permission dismissed', 'dismissed'],
    ['prompt', 'Permission denied', 'denied'],
    ['granted', 'Permission denied by system', 'denied'],
    ['denied', 'Permission denied', 'denied'],
  ])('tells a closed prompt from a refusal: state %s, "%s" is %s', async (state, message, answer) => {
    const { deps } = setup({ start: false, permission: { state, onchange: null } })
    deps.connectMicrophone.mockImplementationOnce(() => Promise.reject(Object.assign(new Error(message), { name: 'NotAllowedError' })))
    const lifecycle = new AudioLifecycle(deps)
    lifecycle.start()
    await flush()
    expect(deps.onMicOutcome.mock.calls).toEqual([[answer]])
  })

  it.each(['NotFoundError', 'AbortError'])('says the microphone is unavailable after %s', async (error) => {
    const { deps } = setup({ micResults: [error] })
    await flush()
    expect(deps.onMicOutcome.mock.calls).toEqual([['unavailable']])
  })

  it('standing by asks for nothing until the hint is pressed, not on a tap or a return to the page', async () => {
    const { lifecycle, deps, lastHint } = setup({ start: false })
    lifecycle.standBy()
    await flush()
    expect(lastHint()).toBe('tap')
    lifecycle.gesture()
    lifecycle.setVisible(false)
    lifecycle.setVisible(true)
    expect(deps.connectMicrophone).not.toHaveBeenCalled()
    expect(lifecycle.retry()).toBe(true)
    await flush()
    expect(deps.connectMicrophone).toHaveBeenCalledOnce()
    expect(lastHint()).toBeNull()
  })

  it('asks for nothing before start', () => {
    const { lifecycle, context, deps } = setup({ start: false })
    lifecycle.gesture()
    expect(context.resume).not.toHaveBeenCalled()
    expect(deps.connectMicrophone).not.toHaveBeenCalled()
  })

  it('shows the tap hint when the context stays suspended at load, and the tap resumes it', async () => {
    const { lifecycle, context, deps, lastHint } = setup({ resume: 'reject' })
    await flush()
    expect(deps.onMicrophone).toHaveBeenCalledOnce()
    expect(context.state).toBe('suspended')
    expect(lastHint()).toBe('tap')
    context.resumeResult = 'ok'
    lifecycle.gesture()
    // Resumed synchronously, inside the tap; the microphone is live, so not asked for again.
    expect(context.resume).toHaveBeenCalledTimes(3)
    expect(deps.connectMicrophone).toHaveBeenCalledOnce()
    await flush()
    expect(lastHint()).toBeNull()
  })

  it('shows the tap hint a second after the microphone opened when the context resume never answers', async () => {
    vi.useFakeTimers()
    try {
      const { lastHint } = setup({ resume: 'hang' })
      await flush()
      expect(lastHint()).toBeNull()
      vi.advanceTimersByTime(1000)
      expect(lastHint()).toBe('tap')
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the tap hint when the load-time request is rejected, and a press on it asks again inside the gesture', async () => {
    const { lifecycle, context, deps, mics, lastHint } = setup({ permission: { state: 'prompt', onchange: null }, micResults: ['NotAllowedError', 'ok'], resume: 'reject' })
    await flush()
    expect(lastHint()).toBe('tap')
    context.resumeResult = 'ok'
    lifecycle.retry()
    expect(context.resume).toHaveBeenCalledTimes(2)
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(2)
    await flush()
    expect(deps.onMicrophone).toHaveBeenCalledWith(mics[0])
    expect(lastHint()).toBeNull()
  })

  it('does not open the microphone twice when one tap fires several gesture events', async () => {
    const { lifecycle, deps } = setup()
    lifecycle.gesture()
    lifecycle.gesture()
    await flush()
    lifecycle.gesture()
    expect(deps.connectMicrophone).toHaveBeenCalledOnce()
  })

  it('asks again on a press of the hint after the prompt was dismissed', async () => {
    const { lifecycle, deps, lastHint } = setup({ permission: { state: 'prompt', onchange: null }, micResults: ['NotAllowedError', 'ok'] })
    await flush()
    expect(lastHint()).toBe('tap')
    lifecycle.retry()
    await flush()
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(2)
    expect(deps.onMicrophone).toHaveBeenCalledOnce()
    expect(lastHint()).toBeNull()
  })

  it('reads a tap\'s request refused with no prompt shown as blocked, though the permission still reads prompt', async () => {
    let clock = 0
    const { lifecycle, deps, lastHint } = setup({ permission: { state: 'prompt', onchange: null }, micResults: ['NotAllowedError', 'NotAllowedError'], now: () => clock })
    await flush()
    // The load-time refusal is not a tap's: a dismissed prompt, so a tap asks again.
    expect(lastHint()).toBe('tap')
    lifecycle.retry()
    clock += 20
    await flush()
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(2)
    expect(lastHint()).toBe('blocked')
  })

  it('keeps the tap hint when a tap\'s prompt is dismissed after a person could answer it', async () => {
    let clock = 0
    let answer: (() => void) | null = null
    const { lifecycle, deps, lastHint } = setup({ permission: { state: 'prompt', onchange: null }, micResults: ['NotAllowedError'], now: () => clock })
    await flush()
    deps.connectMicrophone.mockImplementationOnce(() => new Promise((_resolve, reject) => {
      answer = () => reject(Object.assign(new Error('dismissed'), { name: 'NotAllowedError' }))
    }))
    lifecycle.retry()
    clock += 2000
    answer!()
    await flush()
    expect(lastHint()).toBe('tap')
  })

  it('says sound is blocked when the permission is denied, and opens the microphone without a reload once it is allowed', async () => {
    const permission: MicPermission & { state: string } = { state: 'denied', onchange: null }
    const { deps, lastHint } = setup({ permission, micResults: ['NotAllowedError', 'ok'] })
    await flush()
    expect(lastHint()).toBe('blocked')
    permission.state = 'granted'
    permission.onchange?.({} as Event)
    await flush()
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(2)
    expect(deps.onMicrophone).toHaveBeenCalledOnce()
    expect(lastHint()).toBeNull()
  })

  it('asks a hard-denied microphone again on a press of the hint, synchronously, and keeps the blocked hint while it fails', async () => {
    const { lifecycle, context, deps, lastHint } = setup({ permission: { state: 'denied', onchange: null }, micResults: ['NotAllowedError', 'NotAllowedError', 'ok'], resume: 'reject' })
    await flush()
    expect(lastHint()).toBe('blocked')
    lifecycle.retry()
    // Both asked for in the press itself, nothing awaited first.
    expect(context.resume).toHaveBeenCalledTimes(2)
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(2)
    expect(lastHint()).toBe('blocked')
    await flush()
    expect(lastHint()).toBe('blocked')
    // The site setting was changed: the next press opens it.
    context.resumeResult = 'ok'
    lifecycle.retry()
    await flush()
    expect(deps.onMicrophone).toHaveBeenCalledOnce()
    expect(lastHint()).toBeNull()
  })

  it('keeps the tap hint up while a retried request is pending, and hides it once the sound runs', async () => {
    const { lifecycle, context, hints, lastHint } = setup({ permission: { state: 'prompt', onchange: null }, micResults: ['NotAllowedError', 'ok'], resume: 'reject' })
    await flush()
    expect(lastHint()).toBe('tap')
    const shown = hints.length
    context.resumeResult = 'ok'
    lifecycle.retry()
    expect(hints.length).toBe(shown)
    await flush()
    expect(lastHint()).toBeNull()
  })

  it('turns the blocked hint into the tap hint when the permission resets to ask, without asking for the microphone', async () => {
    const permission: MicPermission & { state: string } = { state: 'denied', onchange: null }
    const { deps, lastHint } = setup({ permission, micResults: ['NotAllowedError', 'ok'] })
    await flush()
    expect(lastHint()).toBe('blocked')
    permission.state = 'prompt'
    permission.onchange?.({} as Event)
    await flush()
    // Only a press can prompt: no request without one.
    expect(deps.connectMicrophone).toHaveBeenCalledOnce()
    expect(lastHint()).toBe('tap')
  })

  it('reports whether a retry asked, and sets the hint again once its request is answered even when unchanged', async () => {
    let answer: (() => void) | null = null
    const { lifecycle, deps, hints, lastHint } = setup({ permission: { state: 'prompt', onchange: null }, micResults: ['NotAllowedError'], resume: 'reject' })
    await flush()
    expect(lastHint()).toBe('tap')
    const dismissed = Object.assign(new Error('dismissed'), { name: 'NotAllowedError' })
    deps.connectMicrophone.mockImplementationOnce(() => new Promise<FakeMic>((_resolve, reject) => { answer = () => reject(dismissed) }))
    const shown = hints.length
    expect(lifecycle.retry()).toBe(true)
    await flush()
    expect(hints.length).toBe(shown)
    answer!()
    await flush()
    expect(hints.length).toBe(shown + 1)
    expect(lastHint()).toBe('tap')
  })

  it('says sound is blocked after a denial where the Permissions API is missing', async () => {
    const { lastHint } = setup({ permission: null, micResults: ['NotAllowedError'] })
    await flush()
    expect(lastHint()).toBe('blocked')
  })

  it('retries a denied microphone on return to the page', async () => {
    const { lifecycle, deps } = setup({ micResults: ['NotAllowedError', 'ok'] })
    await flush()
    lifecycle.setVisible(false)
    lifecycle.setVisible(true)
    await flush()
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(2)
    expect(deps.onMicrophone).toHaveBeenCalledOnce()
  })

  it('stops asking and hides the hint when there is no microphone to open', async () => {
    const { lifecycle, deps, lastHint } = setup({ micResults: ['NotFoundError'] })
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await flush()
    lifecycle.gesture()
    expect(deps.connectMicrophone).toHaveBeenCalledOnce()
    expect(lastHint()).toBeNull()
    error.mockRestore()
  })

  it('pauses the drawing when hidden and on return resumes the context, the drawing and the clock', async () => {
    const { lifecycle, context, deps } = setup()
    await flush()
    expect(deps.onContextResumed).toHaveBeenCalledOnce()
    lifecycle.setVisible(false)
    context.setState('interrupted')
    expect(deps.pauseDrawing).toHaveBeenCalledOnce()
    lifecycle.setVisible(true)
    expect(context.resume).toHaveBeenCalledTimes(2)
    expect(deps.resumeDrawing).toHaveBeenCalledOnce()
    expect(deps.onContextResumed).toHaveBeenCalledTimes(2)
    // The microphone is still live: not asked for again.
    expect(deps.connectMicrophone).toHaveBeenCalledOnce()
  })

  it('reopens the microphone on return when the system ended its track', async () => {
    const { lifecycle, deps, mics } = setup()
    await flush()
    lifecycle.setVisible(false)
    mics[0]!.track.end()
    lifecycle.setVisible(true)
    await flush()
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(2)
    expect(deps.onMicrophone).toHaveBeenLastCalledWith(mics[1])
  })

  it('ignores the old track ending while a new microphone request is pending', async () => {
    const { lifecycle, deps, mics } = setup()
    await flush()
    // The system ended the track, and the browser reports it before the ended event fires.
    mics[0]!.track.readyState = 'ended'
    deps.connectMicrophone.mockImplementationOnce(() => new Promise<FakeMic>(() => undefined))
    lifecycle.gesture()
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(2)
    mics[0]!.track.end()
    lifecycle.gesture()
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['throws', (): void => {
      throw new Error('tap failed')
    }],
    ['rejects', (): Promise<void> => Promise.reject(new Error('capture not set up'))],
  ])('is not live, and stops asking, when routing the microphone %s', async (_name, onMicrophone) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { lifecycle, deps, hints, lastHint } = setup({ start: false })
    deps.onMicrophone.mockImplementation(onMicrophone)
    lifecycle.start()
    await flush()
    expect(error).toHaveBeenCalled()
    // No hint at any point: tapping cannot fix it.
    expect(hints).toEqual([null])
    lifecycle.gesture()
    await flush()
    expect(deps.connectMicrophone).toHaveBeenCalledOnce()
    expect(lastHint()).toBeNull()
    error.mockRestore()
  })

  it('pauses the drawing when attached to a page that is already hidden', () => {
    const { lifecycle, deps } = setup()
    const doc = makeTarget()
    doc.visibilityState = 'hidden'
    lifecycle.attach(doc, makeTarget())
    expect(deps.pauseDrawing).toHaveBeenCalledOnce()
    doc.visibilityState = 'visible'
    doc.fire('visibilitychange')
    expect(deps.resumeDrawing).toHaveBeenCalledOnce()
  })

  it('shows the tap hint while iOS holds the context interrupted, and the next tap resumes it', async () => {
    const { lifecycle, context, lastHint } = setup()
    await flush()
    context.resumeResult = 'reject'
    context.setState('interrupted')
    expect(lastHint()).toBe('tap')
    context.resumeResult = 'ok'
    lifecycle.gesture()
    await flush()
    expect(context.state).toBe('running')
    expect(lastHint()).toBeNull()
  })

  it('wires taps, visibility and the back-forward cache, and unwires them', async () => {
    const { lifecycle, context, deps } = setup({ resume: 'reject' })
    await flush()
    const doc = makeTarget()
    const win = makeTarget()
    const detach = lifecycle.attach(doc, win)
    win.fire('touchend')
    expect(context.resume).toHaveBeenCalledTimes(3)
    await flush()
    doc.visibilityState = 'hidden'
    doc.fire('visibilitychange')
    expect(deps.pauseDrawing).toHaveBeenCalledOnce()
    win.fire('pageshow', { persisted: true })
    expect(deps.resumeDrawing).toHaveBeenCalledOnce()
    win.fire('pagehide')
    expect(deps.pauseDrawing).toHaveBeenCalledTimes(2)
    detach()
    expect([...win.listeners.values(), ...doc.listeners.values()].every((set) => set.size === 0)).toBe(true)
  })

  it('never asks for the microphone on a tap anywhere: only the hint and the icon ask', async () => {
    const { lifecycle, deps } = setup({ permission: { state: 'prompt', onchange: null }, micResults: ['NotAllowedError', 'ok'] })
    await flush()
    const calls = deps.connectMicrophone.mock.calls.length
    lifecycle.gesture()
    lifecycle.gesture()
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(calls)
    lifecycle.retry()
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(calls + 1)
  })
})

describe('AudioLifecycle.request (a first visit)', () => {
  const denied = (): MicPermission & { state: string } => ({ state: 'denied', onchange: null })

  it('asks for nothing and shows no hint before the request, whatever is pressed, even when already denied', async () => {
    const permission = denied()
    const { lifecycle, context, deps, hints } = setup({ start: false, permission })
    await flush()
    lifecycle.gesture()
    expect(lifecycle.retry()).toBe(false)
    context.setState('interrupted')
    context.setState('suspended')
    permission.state = 'granted'
    permission.onchange?.({} as Event)
    await flush()
    expect(lifecycle.isStarted()).toBe(false)
    expect(context.resume).not.toHaveBeenCalled()
    expect(deps.connectMicrophone).not.toHaveBeenCalled()
    expect(hints.every((hint) => hint === null)).toBe(true)
  })

  it('does not connect on return to the page before the request, but draws again', async () => {
    const { lifecycle, context, deps, hints } = setup({ start: false })
    lifecycle.setVisible(false)
    lifecycle.setVisible(true)
    lifecycle.restored()
    await flush()
    expect(deps.resumeDrawing).toHaveBeenCalledTimes(2)
    expect(context.resume).not.toHaveBeenCalled()
    expect(deps.connectMicrophone).not.toHaveBeenCalled()
    expect(hints.every((hint) => hint === null)).toBe(true)
  })

  it('opens the microphone and resumes the context in the click itself, and shows no hint once the sound runs', async () => {
    const { lifecycle, context, deps, mics, hints } = setup({ start: false })
    await flush()
    expect(lifecycle.request()).toBe(true)
    expect(context.resume).toHaveBeenCalledOnce()
    expect(deps.connectMicrophone).toHaveBeenCalledOnce()
    await flush()
    expect(deps.onMicrophone).toHaveBeenCalledWith(mics[0])
    expect(context.state).toBe('running')
    expect(hints.every((hint) => hint === null)).toBe(true)
  })

  it('reads a request refused with no prompt shown as blocked, and a slow refusal as dismissed', async () => {
    for (const [elapsed, hint] of [[20, 'blocked'], [2000, 'tap']] as const) {
      let clock = 0
      const { lifecycle, lastHint } = setup({ start: false, permission: { state: 'prompt', onchange: null }, micResults: ['NotAllowedError'], now: () => clock })
      await flush()
      lifecycle.request()
      clock += elapsed
      await flush()
      expect(lastHint()).toBe(hint)
    }
  })

  it('shows the blocked hint only once the request is refused when the microphone was already denied', async () => {
    const { lifecycle, lastHint } = setup({ start: false, permission: denied(), micResults: ['NotAllowedError'] })
    await flush()
    lifecycle.request()
    expect(lastHint()).toBeNull()
    await flush()
    expect(lastHint()).toBe('blocked')
  })

  it('looks again for a microphone that was not there, when asked', async () => {
    const { lifecycle, deps } = setup({ micResults: ['NotFoundError', 'ok'] })
    await flush()
    expect(lifecycle.retry()).toBe(false)
    expect(lifecycle.request()).toBe(true)
    await flush()
    expect(deps.onMicOutcome.mock.calls).toEqual([['unavailable'], ['granted']])
  })

  it('is a retry once started: asks again after a refusal, and not while the microphone is open', async () => {
    const { lifecycle, deps } = setup({ micResults: ['NotAllowedError', 'ok'] })
    await flush()
    expect(lifecycle.request()).toBe(true)
    await flush()
    expect(lifecycle.request()).toBe(false)
    expect(deps.connectMicrophone).toHaveBeenCalledTimes(2)
  })
})
