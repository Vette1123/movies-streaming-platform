// Reading an account section from the Worker, where a failure must never look
// like an empty answer.
//
// The lists, gifts and profile sections each did this by hand and each got the
// same thing wrong: a 500 became "No lists yet", zero codes, or a skeleton that
// never ended, and the export left lists out of a file called "everything".
// Nothing reported it either, because only a thrown fetch was tracked.

import { refreshAccount } from '@/lib/account'
import { trackApiError } from '@/lib/analytics'
import type { StoredList } from '@/lib/lists/routes'

/** The body, or null when there is no answer to show. Never an empty default. */
export async function loadAccountData<T>(
  path: string,
  source: string,
  isAnswer: (body: Partial<T>) => boolean,
  init?: RequestInit
): Promise<T | null> {
  let status: number | undefined
  try {
    const response = await fetch(path, init)
    status = response.status
    const body = (await response.json().catch(() => null)) as Partial<T> | null
    if (response.ok && body && isAnswer(body)) return body as T
  } catch {
    trackApiError({ source, message: 'network failure', expected: true })
    return null
  }

  trackApiError({
    source,
    message: `${source} failed: ${status}`,
    status,
    // The session ended, which is an answer about the account, not a fault.
    expected: status === 401,
  })
  // Settles this tab as signed out, so the page asks for a sign-in instead of
  // offering a retry that can only fail again.
  if (status === 401) await refreshAccount({ force: true })
  return null
}

/** Every list on the account, or null when they could not be read. */
export async function loadLists(source: string): Promise<StoredList[] | null> {
  const body = await loadAccountData<{ lists: StoredList[] }>(
    '/api/lists',
    source,
    ({ lists }) => Array.isArray(lists)
  )
  return body?.lists ?? null
}
