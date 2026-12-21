import React, { useState, useEffect, useSyncExternalStore } from 'react'
import './Checkbox.css'
import './ConfigVideoBody.css'

import { connectConfigActions } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { AppConfig } from '../../config/configDefaults'
import { isLiveClip, LIVE_CLIP } from '../../config/video.config'
import { cameraSource, CameraState } from '../../visualization/camera-source'
import clipThumbs from '../../config/clipThumbs.json'

type ClipThumb = { thumb: string, duration: number }

/** Each clip's screenshot and length, made ahead of time by `pnpm clip-thumbs`, so the picker loads no clip to show them. */
const CLIP_THUMBS: Record<string, ClipThumb | undefined> = clipThumbs

type ClipRowProps = {
  clip: string
  active: boolean
  onToggle: () => void
}

const formatDuration = (seconds: number): string => {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export const useCameraState = (): CameraState => useSyncExternalStore(cameraSource.subscribe, cameraSource.getState)

/** A clip's length from its metadata, for a clip with no entry in clipThumbs.json (one added without running `pnpm clip-thumbs`). */
const useMetadataDuration = (clip: string, skip: boolean): string | null => {
  const [duration, setDuration] = useState<string | null>(null)

  useEffect(() => {
    if (skip) return
    let cancelled = false
    const video = document.createElement('video')
    video.preload = 'metadata'
    const onLoaded = (): void => {
      if (cancelled) return
      setDuration(formatDuration(video.duration))
      video.removeAttribute('src')
      video.load()
    }
    video.onloadedmetadata = onLoaded
    video.src = `/${clip}`
    return () => {
      cancelled = true
      video.onloadedmetadata = null
      video.removeAttribute('src')
      video.load()
    }
  }, [clip, skip])

  return duration
}

/** The live camera's picture in place of a screenshot. */
const CameraIcon = (): React.ReactElement => (
  <svg className='clip-card__icon' viewBox='0 0 24 24' width='30' height='30' aria-hidden='true'>
    <path
      d='M4 7.5h3l1.6-2h6.8l1.6 2h3A1.5 1.5 0 0 1 21.5 9v9a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 18V9A1.5 1.5 0 0 1 4 7.5Z'
      fill='none'
      stroke='currentColor'
      strokeWidth='1.6'
      strokeLinejoin='round'
    />
    <circle cx='12' cy='13.5' r='3.6' fill='none' stroke='currentColor' strokeWidth='1.6' />
  </svg>
)

const ClipRow = ({ clip, active, onToggle }: ClipRowProps): React.ReactElement => {
  const known = CLIP_THUMBS[clip]
  const metadataDuration = useMetadataDuration(clip, known !== undefined)
  const duration = known ? formatDuration(known.duration) : metadataDuration
  const name = clip.replace(/\.[^.]+$/, '')

  return (
    <div className='config-checkbox-container clip-card-container'>
      <input
        type='checkbox'
        id={clip}
        checked={active}
        onChange={onToggle}
      />
      <label htmlFor={clip} className='clip-card'>
        <span className='clip-card__name'>{name}</span>
        {known ? (
          <img className='clip-card__thumb' src={`/${known.thumb}`} alt='' decoding='async' draggable={false} />
        ) : (
          <span className='clip-card__thumb clip-card__thumb--blank' />
        )}
        <span className='clip-card__info'>{duration ?? ''}</span>
      </label>
    </div>
  )
}

const LIVE_STATUS: Record<CameraState['status'], string> = {
  idle: 'cam',
  starting: '…',
  live: '● live',
  error: '!',
}

/** The camera entry: a camera icon for a screenshot, and its status where a clip's length goes. */
const LiveCard = ({ active, onToggle }: Omit<ClipRowProps, 'clip'>): React.ReactElement => {
  const { status } = useCameraState()

  return (
    <div className='config-checkbox-container clip-card-container'>
      <input type='checkbox' id={LIVE_CLIP} checked={active} onChange={onToggle} />
      <label
        htmlFor={LIVE_CLIP}
        className='clip-card clip-card--live'
        title='Live feed from a camera plugged into this computer (C switches between it and the clips)'
      >
        <span className='clip-card__name'>live</span>
        <span className='clip-card__thumb clip-card__thumb--blank'>
          <CameraIcon />
        </span>
        <span className={`clip-card__info${active && status === 'live' ? ' clip-live' : ''}`}>
          {active ? LIVE_STATUS[status] : LIVE_STATUS.idle}
        </span>
      </label>
    </div>
  )
}

export type LiveExtrasProps = { active: boolean }

/** Under the cards while the camera is on: its error, and a camera picker when more than one is plugged in. */
const DesktopLiveExtras = ({ active }: LiveExtrasProps): React.ReactElement | null => {
  const { error, devices, deviceId } = useCameraState()
  const selected = devices.some((device) => device.deviceId === deviceId) ? deviceId ?? '' : ''

  const onDeviceChange = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    cameraSource.setDevice(event.target.value || null)
  }

  if (!active) return null
  return (
    <>
      {error && <div className='clip-live-error'>{error}</div>}
      {devices.length > 1 && (
        <select className='clip-camera-select' aria-label='Camera' value={selected} onChange={onDeviceChange}>
          <option value=''>Default camera</option>
          {devices.map((device) => (
            <option key={device.deviceId} value={device.deviceId}>{device.label}</option>
          ))}
        </select>
      )}
    </>
  )
}

type ConfigVideoBodyProps = {
  /** What shows under the cards for the camera (the mobile Video page has its Front | Rear choice and a status line). */
  LiveExtras?: React.ComponentType<LiveExtrasProps>
  updateVideoClips: (clips: string[]) => void
  toggleLiveVideo: () => void
}

const selectVideo = (config: AppConfig): AppConfig['video'] => config.video

const ConfigVideoBodyInner = ({ LiveExtras = DesktopLiveExtras, updateVideoClips, toggleLiveVideo }: ConfigVideoBodyProps): React.ReactElement => {
  const { clips, allClips = clips } = useConfigSelector(selectVideo)

  const toggle = (clip: string): void => {
    const isActive = clips.includes(clip)
    if (isLiveClip(clip)) {
      toggleLiveVideo()
      return
    }
    // The camera plays on its own: picking a clip while it is on switches back to clips.
    const files = clips.filter((c) => !isLiveClip(c))
    updateVideoClips(isActive ? files.filter((c) => c !== clip) : [...files, clip])
  }

  return (
    <>
      <div className='clip-grid'>
        {allClips.map((clip) => (isLiveClip(clip) ? (
          <LiveCard key={clip} active={clips.includes(clip)} onToggle={() => toggle(clip)} />
        ) : (
          <ClipRow key={clip} clip={clip} active={clips.includes(clip)} onToggle={() => toggle(clip)} />
        )))}
      </div>
      <LiveExtras active={clips.some(isLiveClip)} />
    </>
  )
}

export const ConfigVideoBody = connectConfigActions(ConfigVideoBodyInner)
