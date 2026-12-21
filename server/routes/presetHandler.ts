import type { Request, Response } from 'express'
import { presetService, toUpdatedAt } from '../services/PresetService.js'

const statusOf = (err: unknown): number | undefined =>
  err instanceof Error && 'status' in err && typeof err.status === 'number' ? err.status : undefined

/** GET /api/preset?id=: a preset with its config, for anyone who has its id (a shared link opens it signed out). */
export const presetHandler = async (req: Request, res: Response): Promise<void> => {
  const id = typeof req.query.id === 'string' ? req.query.id.trim() : ''
  if (!id) {
    res.status(400).json({ error: 'id query param is required' })
    return
  }
  try {
    const preset = await presetService.getPresetById(id)
    // Never the whole document: it holds the owner's account id.
    res.json({ id: String(preset._id), name: preset.name, config: preset.config, updatedAt: toUpdatedAt(preset.updatedAt) })
  } catch (err: unknown) {
    if (statusOf(err) === 404) {
      res.status(404).json({ error: 'Preset not found' })
      return
    }
    console.error('Failed to fetch preset:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
}
