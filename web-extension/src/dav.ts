// Pure CalDAV write helpers (no OpenCloud dependency), unit-testable under Node.

/** Changed somewhere else in the meantime: the server's precondition failed, or both changed the same field. */
export class ConflictError extends Error {}

/** The server answered with an error status. */
export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

/** Sends a request; throws ConflictError on 412, HttpError on any other error status. */
export type Dav = (
  method: string,
  href: string,
  body?: string,
  headers?: Record<string, string>
) => Promise<{ data: string; headers: Record<string, unknown> }>

const ICS = { 'Content-Type': 'text/calendar; charset=utf-8' }

function ifMatch(etag: unknown): Record<string, string> {
  return etag ? { 'If-Match': String(etag) } : {}
}

/**
 * Rewrites the stored object with ``change``, on top of its latest version (If-Match on the ETag just read).
 * ``change`` throws ConflictError when that version does not allow it. Moves the object when ``collection`` is
 * another collection. Returns its href.
 */
export async function rewriteObject(dav: Dav, href: string, change: (ics: string) => string, collection?: string) {
  const { data, headers } = await dav('GET', href)
  const ics = change(data)
  if (!collection || href.startsWith(collection)) {
    await dav('PUT', href, ics, { ...ICS, ...ifMatch(headers.etag) })
    return href
  }
  // Moving to another collection: write the copy first, then remove the original.
  const target = `${collection}${href.split('/').pop()}`
  const copy = await dav('PUT', target, ics, { ...ICS, 'If-None-Match': '*' })
  try {
    await removeOriginal(dav, href, headers.etag)
  } catch (error) {
    // Refused: the original is still there, so the copy goes. Without an answer, the original may be gone:
    // better a duplicate than no object at all.
    if (isRefusal(error)) await dav('DELETE', target, undefined, ifMatch(copy.headers.etag)).catch(() => {})
    throw error
  }
  return target
}

/** Deletes the original of a move, trying again when the outcome is unknown (connection lost, 5xx). */
async function removeOriginal(dav: Dav, href: string, etag: unknown) {
  const remove = async () => {
    try {
      await dav('DELETE', href, undefined, ifMatch(etag))
    } catch (error) {
      // Already gone: nothing left to remove.
      if (!(error instanceof HttpError && error.status === 404)) throw error
    }
  }
  try {
    await remove()
  } catch (error) {
    if (isRefusal(error)) throw error
    await remove()
  }
}

/** The server answered that it did not do it, as opposed to an unknown outcome. */
function isRefusal(error: unknown) {
  return error instanceof ConflictError || (error instanceof HttpError && error.status >= 400 && error.status < 500)
}
