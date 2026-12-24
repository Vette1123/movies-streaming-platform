import { loadLists } from '@/lib/account-load'
import { SYNCED_STORES } from '@/lib/library-sync'
import { readStore } from '@/hooks/use-local-storage'

export interface ExportShape {
  exported_at: string
  account: { email: string | null; name: string | null } | null
  library: Record<string, unknown[]>
  lists?: unknown[]
}

/**
 * The whole library, as one JSON file, built entirely in the browser.
 *
 * Lists only exist server-side, and outlive the support that made them, so
 * everybody signed in is asked about. A failure there must not cost somebody the library half of their export, and must not pass as a
 * complete one either: the next button on that page deletes the account.
 */
export async function buildExport(
  account: {
    signedIn?: boolean
    email: string | null
    name: string | null
  } | null
): Promise<{ data: ExportShape; listsMissing: boolean }> {
  const library: Record<string, unknown[]> = {}
  for (const { key } of SYNCED_STORES) library[key] = readStore(key)

  const data: ExportShape = {
    exported_at: new Date().toISOString(),
    account: account ? { email: account.email, name: account.name } : null,
    library,
  }
  if (!account?.signedIn) return { data, listsMissing: false }

  const lists = await loadLists('data_export_lists')
  if (!lists) return { data, listsMissing: true }
  return { data: { ...data, lists }, listsMissing: false }
}
