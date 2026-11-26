type Listener<T> = (payload: T) => void

function channel<T>() {
  const listeners = new Set<Listener<T>>()
  return {
    on(fn: Listener<T>) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    emit(payload: T) {
      for (const fn of listeners) fn(payload)
    },
  }
}

/** Open editors write their unsaved drafts before a sync reads the database. */
export const flushRequests = channel<void>()

/** Notes whose content was replaced by a version from another device. */
export const remoteNoteChanges = channel<Set<string>>()
