import type { Request, Response } from 'express'
import { presetService } from '../services/PresetService.js'

/** GET /api/presetLink?pack=&preset=: the preset a shared link names, for anyone who has the link. */
export const presetLinkHandler = async (req: Request, res: Response): Promise<void> => {
  const { pack, preset: name } = req.query
  if (typeof pack !== 'string' || typeof name !== 'string' || !pack || !name) {
    res.status(400).json({ error: 'pack and preset query params are required' })
    return
  }
  try {
    const preset = await presetService.findByLink(pack, name)
    if (!preset) {
      res.status(404).json({ error: 'Preset not found' })
      return
    }
    res.json(preset)
  } catch (err) {
    console.error('Failed to look up a preset link:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
}
