import { describe, expect, it } from 'vitest'

import { TourController } from './tourController'
import { TourLogo } from './tourLogo'

const setup = () => {
  const tour = new TourController({ storage: null, isLayerOn: () => true })
  let made = 0
  const logo = new TourLogo({ getTour: tour.getSnapshot, createUrl: () => `blob:${++made}` })
  const goToLogo = (): void => {
    tour.restart()
    while (tour.getSnapshot().step.id !== 'logo') tour.next()
  }
  return { tour, logo, goToLogo }
}
const picture = new Blob(['logo'])
const convert = async (): Promise<Blob> => picture

describe('TourLogo', () => {
  it('is only open on the Logo step', async () => {
    const { tour, logo, goToLogo } = setup()
    expect(logo.isOpen()).toBe(false)
    await expect(logo.upload(convert)).rejects.toThrow()
    goToLogo()
    expect(logo.isOpen()).toBe(true)
    tour.next()
    expect(logo.isOpen()).toBe(false)
    goToLogo()
    tour.skip()
    expect(logo.isOpen()).toBe(false)
  })

  it('takes one a tour, and gives its address and the image behind it', async () => {
    const { logo, goToLogo } = setup()
    goToLogo()
    const upload = logo.upload(convert)
    expect(logo.isOpen()).toBe(false)
    expect(await upload).toBe('blob:1')
    expect(logo.getUrl()).toBe('blob:1')
    expect(logo.getImage('blob:1')).toBe(picture)
    expect(logo.getImage('fractaleye.png')).toBeNull()
    expect(logo.isOpen()).toBe(false)
    goToLogo()
    expect(logo.isOpen()).toBe(true)
  })

  it('can be tried again when the image could not be used', async () => {
    const { logo, goToLogo } = setup()
    goToLogo()
    await expect(logo.upload(async () => { throw new Error('too big') })).rejects.toThrow('too big')
    expect(logo.getUrl()).toBeNull()
    expect(logo.isOpen()).toBe(true)
  })
})

describe('the logo of a tour a reload cut off', () => {
  it('is that tour\'s one logo again, at the address the page started with', () => {
    const { tour, logo } = setup()
    let told = 0
    logo.subscribe(() => { told++ })
    logo.adopt('blob:booted', picture, 1)
    tour.resume('logo', true)
    expect(logo.getUrl()).toBe('blob:booted')
    expect(logo.getImage('blob:booted')).toBe(picture)
    expect(logo.isOpen()).toBe(false)
    expect(told).toBe(1)
  })

  it('leaves a tour taken from the start after it its own upload', async () => {
    const { tour, logo, goToLogo } = setup()
    logo.adopt('blob:booted', picture, 1)
    tour.resume('orbit', true)
    goToLogo()
    expect(logo.isOpen()).toBe(true)
    expect(await logo.upload(convert)).toBe('blob:1')
    expect(logo.getImage('blob:booted')).toBe(picture)
  })
})
