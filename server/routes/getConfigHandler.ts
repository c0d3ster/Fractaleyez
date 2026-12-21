import type { Request, Response } from 'express'
import { presetRepository } from '../repositories/PresetRepository.js'

/** GET /api/getConfig/:name: a built-in preset's config by name. Older than /api/preset, kept for anything that still calls it. */
export const getConfigHandler = async (req: Request, res: Response): Promise<void> => {
  const { name } = req.params
  if (typeof name !== 'string' || !name) {
    res.status(400).json({ error: 'Invalid preset name' })
    return
  }

  try {
    // Names are only unique per owner and nobody signs in here, so users' presets are never looked up.
    const preset = await presetRepository.findBuiltInByName(name)
    if (!preset) {
      res.status(404).json({ error: `${name} preset could not be found` })
      return
    }
    res.json(preset.config)
  } catch (err) {
    console.error('Failed to fetch preset', err)
    res.status(500).json({ error: 'Internal server error' })
  }
}
