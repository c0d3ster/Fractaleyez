/**
 * A save whose name reads the same as another preset the user can see. Handlers answer 422 with `toJSON()`: not 409, which the
 * client answers by offering to overwrite. The message never says which preset it clashed with.
 */
export class NameConflictError extends Error {
  readonly status = 422
  readonly code = 'name_conflict'

  constructor() {
    super('Name is too close to another preset')
    this.name = 'NameConflictError'
  }

  toJSON(): { error: string; code: 'name_conflict' } {
    return { error: this.message, code: this.code }
  }
}

export const isNameConflictError = (err: unknown): err is NameConflictError => err instanceof NameConflictError
