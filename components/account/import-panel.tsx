'use client'

import { useRef, useState } from 'react'
import { Download, Loader2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import { trackApiError, trackFeatureUsed } from '@/lib/analytics'
import { parseImport, type ImportRow } from '@/lib/import/parse'
import type { ResolvedRow } from '@/lib/import/routes'
import {
  combineTallies,
  continueLabel,
  destinationOf,
  importRows,
  MAX_ROWS,
  type Destination,
  type ImportTally,
} from '@/lib/import/run'
import { noteReferralActivity } from '@/lib/referral-activity'
import { useAccount } from '@/hooks/use-account'
import { Button } from '@/components/ui/button'

import { focusSectionHeading } from './focus-heading'
import { SupporterGate } from './supporter-gate'

/**
 * Bringing a library in from somewhere else.
 *
 * The switching cost is the reason people stay where they are: a decade of
 * Letterboxd ratings is not something anybody retypes. Both Letterboxd and IMDb
 * export CSV, so the file is parsed on this device (lib/import/parse.ts) and
 * only the titles that need a TMDB id are ever sent anywhere — never the
 * ratings, never the dates, never the file.
 *
 * Resolution runs a batch at a time so the whole thing stays inside the
 * 50-subrequest ceiling however large the export is, and nothing is written to
 * the library until every batch is done and the count is on screen.
 */

type Phase = 'idle' | 'working' | 'done'

/** What is being imported, kept so a second run carries on from the first. */
interface Job {
  destination: Destination
  source: string
  /** Lines with no title on them. */
  skipped: number
  tally: ImportTally
  /** Asked again, and still no answer. */
  stuck: boolean
}

const count = (n: number, one: string, many: string): string =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

export function ImportPanel() {
  const { pro } = useAccount()
  const fileInput = useRef<HTMLInputElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [job, setJob] = useState<Job | null>(null)

  if (!pro) {
    return (
      <SupporterGate
        title="Bring your Letterboxd or IMDb library with you"
        Icon={Upload}
        surface="import"
        cta="Unlock importing"
      >
        Years of ratings and a watchlist you have been adding to since forever —
        exported from Letterboxd or IMDb as a CSV and read straight in, matched
        to real titles, with your scores carried over onto Reely&rsquo;s
        ten-point scale. The file is read on this device and never uploaded;
        only the titles that need looking up are sent, and never your ratings.
      </SupporterGate>
    )
  }

  const run = async (
    rows: ImportRow[],
    {
      tally: before,
      ...about
    }: Omit<Job, 'tally' | 'stuck'> & { tally?: ImportTally }
  ) => {
    setPhase('working')
    const next = await importRows(
      rows,
      about.destination,
      resolveBatch,
      (done, total) => setProgress({ done, total })
    )
    if (next.added > 0) noteReferralActivity()
    // The button that carried on is about to go, and the focus with it.
    if (next.left.length === 0 && holdsFocus(result.current)) {
      focusSectionHeading(result.current)
    }
    setJob({
      ...about,
      tally: before ? combineTallies(before, next) : next,
      stuck: Boolean(before?.failed) && next.failed > 0,
    })
    setPhase('done')
    trackFeatureUsed({
      feature: 'library_import',
      action: 'completed',
      outcome: importOutcome(next),
      source: about.source,
      destination: about.destination,
      rows: rows.length,
      matched: next.added,
      unmatched: next.unmatched,
      lookup_failed: next.failed,
      rated: next.rated,
    })
  }

  const open = async (file: File) => {
    setJob(null)
    const parsed = parseImport(await file.text())
    if (parsed.kind === 'unknown' || parsed.rows.length === 0) {
      toast.error(
        'That does not look like a Letterboxd or IMDb export. Look for ratings.csv or watchlist.csv.'
      )
      trackFeatureUsed({
        feature: 'library_import',
        action: 'parsed',
        outcome: 'failed',
        reason: parsed.kind === 'unknown' ? 'unrecognized_file' : 'empty_file',
      })
      return
    }
    await run(parsed.rows, {
      destination: destinationOf(parsed.rows),
      source: parsed.kind,
      skipped: parsed.skipped,
    })
  }

  return (
    <div className="max-w-[65ch] space-y-6">
      <div className="space-y-3">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Export from{' '}
          <strong className="font-medium text-foreground">Letterboxd</strong>{' '}
          (Settings → Import &amp; Export → Export your data) or{' '}
          <strong className="font-medium text-foreground">IMDb</strong> (a list
          → Export), then drop the CSV here. A file with ratings becomes watch
          history and scores; a file without them becomes your watchlist.
        </p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          The file never leaves this device. Only titles that need a TMDB id are
          looked up, and your ratings are not part of that lookup.
        </p>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          // Cleared immediately so picking the same file twice still fires.
          event.target.value = ''
          if (file) void open(file)
        }}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button
          aria-disabled={phase === 'working'}
          onClick={() => {
            if (phase !== 'working') fileInput.current?.click()
          }}
        >
          {phase === 'working' ? (
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
          ) : (
            <Download className="mr-2 size-4" />
          )}
          Choose a CSV
        </Button>
        {phase === 'working' && progress.total > 0 && (
          <span className="font-mono text-sm text-muted-foreground tabular-nums">
            {progress.done.toLocaleString('en-US')} /{' '}
            {progress.total.toLocaleString('en-US')}
          </span>
        )}
      </div>

      {/* Always there: a live region that arrives with its text is not read. */}
      <div ref={result} role="status">
        {job && (
          <Result
            job={job}
            busy={phase === 'working'}
            onContinue={() => {
              if (phase !== 'working') void run(job.tally.left, job)
            }}
          />
        )}
      </div>
    </div>
  )
}

const holdsFocus = (box: Element | null): boolean =>
  Boolean(box?.contains(document.activeElement))

const importOutcome = (tally: ImportTally): 'ok' | 'empty' | 'failed' => {
  if (tally.failed > 0) return 'failed'
  return tally.added > 0 ? 'ok' : 'empty'
}

/** Null is "no answer", which is not the same as "no match". */
async function resolveBatch(rows: ImportRow[]): Promise<ResolvedRow[] | null> {
  try {
    const response = await fetch('/api/import/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // Only what a lookup needs. The rating stays on this device.
        rows: rows.map((row) => ({
          imdb: row.imdb,
          title: row.title,
          year: row.year,
        })),
      }),
    })
    const body = await response.json()
    if (!response.ok || !body?.success) {
      trackApiError({
        source: 'import_resolve',
        message: `resolve failed: ${response.status}`,
        status: response.status,
      })
      return null
    }
    return (body.resolved ?? []) as ResolvedRow[]
  } catch {
    trackApiError({
      source: 'import_resolve',
      message: 'network failure',
      expected: true,
    })
    return null
  }
}

/** One line per thing that happened to the file, and none for what did not. */
function notesOf({ destination, skipped, tally }: Job): string[] {
  const where = destination === 'history' ? 'watch history' : 'watchlist'
  const waiting = tally.left.length - tally.failed
  return [
    tally.rated > 0 &&
      `${count(tally.rated, 'rating', 'ratings')} came across onto the ten-point scale.`,
    tally.already > 0 &&
      `${count(tally.already, 'title was', 'titles were')} already in your ${where} and stayed exactly as you had them.`,
    tally.unmatched > 0 &&
      `${count(tally.unmatched, 'title', 'titles')} could not be matched and ${tally.unmatched === 1 ? 'was' : 'were'} left out — usually a short, a re-release, or a name that means something different on TMDB.`,
    skipped > 0 &&
      `${count(skipped, 'line in the file had', 'lines in the file had')} no title and could not be read.`,
    tally.failed > 0 &&
      `${count(tally.failed, 'title', 'titles')} could not be looked up, because the server did not answer.`,
    waiting > 0 &&
      `${count(waiting, 'title is', 'titles are')} still to go: one run takes ${MAX_ROWS.toLocaleString('en-US')}.`,
    tally.full &&
      'This browser has no room left for Reely, so what was added will not survive a reload. Clear some site data and import again.',
  ].filter((note) => note !== false)
}

function Result({
  job,
  busy,
  onContinue,
}: {
  job: Job
  busy: boolean
  onContinue: () => void
}) {
  const { tally, destination } = job
  const where = destination === 'history' ? 'watch history' : 'watchlist'
  const notes = notesOf(job)

  return (
    <div className="space-y-3 rounded-lg border p-5">
      <p className="text-sm font-semibold">
        {tally.added.toLocaleString('en-US')} added to your {where}
      </p>
      {notes.map((note) => (
        <p key={note} className="text-sm leading-relaxed text-muted-foreground">
          {note}
        </p>
      ))}
      {tally.left.length > 0 && (
        <Button
          size="sm"
          variant="outline"
          aria-disabled={busy}
          className="h-auto min-h-9 py-1.5"
          onClick={onContinue}
        >
          {busy ? 'Working…' : continueLabel(tally)}
        </Button>
      )}
      {job.stuck && !busy && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Still no answer. Wait a minute, then try again. Your remaining titles
          are kept while you stay on Import.
        </p>
      )}
      {tally.added > 0 && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Your devices catch up on the next sync.
        </p>
      )}
    </div>
  )
}
