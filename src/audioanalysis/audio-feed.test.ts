import { afterEach, describe, expect, it, vi } from 'vitest'

import { createAudioAnalysis } from '../audio'
import { configDefaults } from '../config/configDefaults'
import { AudioFeed } from './audio-feed'
import type { ByteSource } from './visual-tap'

const source: ByteSource = {
  sampleRate: 48000,
  binCount: 256,
  read: () => ({ timeDomain: new Uint8Array(256).fill(128), frequency: new Uint8Array(256) }),
}

const pushLoudFrames = (feed: AudioFeed): void => {
  for (let index = 1; index <= 5; index++) feed.push({ index, levels: [80, 80, 80, 80, 80], energy: 50 }, index * 17)
}

describe('AudioFeed settings', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('takes sound that arrives before the config is set, while a preset link is still loading', () => {
    vi.stubGlobal('window', {})
    const feed = new AudioFeed(source, createAudioAnalysis())
    expect(() => pushLoudFrames(feed)).not.toThrow()
    vi.stubGlobal('window', { config: configDefaults })
    expect(() => pushLoudFrames(feed)).not.toThrow()
  })
})
