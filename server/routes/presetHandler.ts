import type { Request, Response } from 'express'
import { AuthUnauthorizedError, verifyAuth } from '../auth.js'
import { presetService, toUpdatedAt } from '../services/PresetService.js'

const statusOf = (err: unknown): number | undefined =>
  err instanceof Error && 'status' in err && typeof err.status === 'number' ? err.status : undefined

/** GET /api/preset?id=: a preset the viewer may see, with its config. Signing in is only needed for the viewer's own. */
export const presetHandler = async (req: Request, res: Response): Promise<void> => {
  const id = typeof req.query.id === 'string' ? req.query.id.trim() : ''
  if (!id) {
    res.status(400).json({ error: 'id query param is required' })
    return
  }
  try {
    const auth = req.headers.authorization
    const viewerId = auth ? await verifyAuth(auth) : null
    const preset = await presetService.getPresetById(id, viewerId)
    // Never the whole document: it holds the owner's account id.
    res.json({ id: String(preset._id), name: preset.name, config: preset.config, updatedAt: toUpdatedAt(preset.updatedAt) })
  } catch (err: unknown) {
    if (err instanceof AuthUnauthorizedError) {
      res.status(401).json({ error: 'Unauthorized' })
      return
    }
    if (statusOf(err) === 404) {
      res.status(404).json({ error: 'Preset not found' })
      return
    }
    console.error('Failed to fetch preset:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
}
