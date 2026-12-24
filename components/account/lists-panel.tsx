'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Globe, Plus, Star, Trash2, Wand2, X } from 'lucide-react'
import { toast } from 'sonner'

import { loadLists } from '@/lib/account-load'
import { trackApiError, trackFeatureUsed, trackShared } from '@/lib/analytics'
import { presetMediaType, type FilterPreset } from '@/lib/filter-presets'
import type { ListItem, StoredList } from '@/lib/lists/routes'
import { surface, surfaceDivide } from '@/lib/surfaces'
import { cn } from '@/lib/utils'
import { useAccount } from '@/hooks/use-account'
import { useCopy } from '@/hooks/use-copy'
import { useLocalStorage, type WatchedItem } from '@/hooks/use-local-storage'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SkeletonRows } from '@/components/ui/skeleton'
import { SmartListGrid } from '@/components/media/smart-list-grid'

import { focusSectionHeading } from './focus-heading'
import { LoadFailed } from './load-failed'
import { SupporterGate } from './supporter-gate'

/** 'created' for a save without an id, else the API action itself. */
const listAction = (body: Record<string, unknown>): string =>
  body.id ? String(body.action) : 'created'

/**
 * Lists: the part of an account that is actually creative rather than
 * administrative.
 *
 * Everything is built from titles the visitor has already saved or watched, so
 * there is no search, no TMDB call, and no empty text field to stare at. The
 * library is the palette.
 */
export function ListsPanel() {
  const { pro, prefs, signedIn } = useAccount()
  const [lists, setLists] = useState<StoredList[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const sending = useRef(false)

  // A failed refresh keeps the lists already on screen.
  const load = useCallback(async (): Promise<boolean> => {
    const next = await loadLists('lists_load')
    if (next) setLists(next)
    setFailed(next === null)
    return next !== null
  }, [])

  useEffect(() => {
    // Not only for supporters: lists outlive the support that made them, and a
    // public one stays public until its owner can reach the switch.
    if (!signedIn) return
    // Fetch-on-mount: the lists live on the server and there is nothing to show
    // until they arrive. The rule fires on the synchronous failure branch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load, signedIn])

  const send = useCallback(
    async (body: Record<string, unknown>) => {
      // The one guard: the buttons only look disabled, so they keep the focus.
      if (sending.current) return null
      sending.current = true
      setBusy(true)
      setError(null)
      try {
        const response = await fetch('/api/lists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const data = await response.json().catch(() => null)
        const action = listAction(body)
        if (!response.ok || data?.success !== true) {
          setError(data?.error ?? 'That did not save. Try again.')
          trackFeatureUsed({
            feature: 'lists',
            action,
            outcome: 'failed',
            status: response.status,
          })
          return null
        }
        trackFeatureUsed({ feature: 'lists', action, outcome: 'ok' })
        if (!(await load())) {
          setError(
            'Done, but this page could not refresh. Reload to see your current lists.'
          )
        }
        return data as { id?: string; slug?: string | null }
      } catch {
        setError('Could not reach the server.')
        trackApiError({
          source: 'lists_save',
          message: 'network failure',
          expected: true,
        })
        return null
      } finally {
        sending.current = false
        setBusy(false)
      }
    },
    [load]
  )

  // The button that did it goes with the change, so the words and the focus
  // have to land somewhere that stays.
  const settle = (message: string) => {
    toast.success(message)
    const at = document.activeElement
    if (at === document.body || box.current?.contains(at)) {
      focusSectionHeading(box.current)
    }
  }

  const remove = async (id: string): Promise<boolean> => {
    if (!(await send({ action: 'delete', id }))) return false
    settle('List deleted')
    return true
  }

  const hide = async (id: string) => {
    if (await send({ action: 'unpublish', id })) {
      settle('The list is private now')
    }
  }

  if (!pro) {
    return (
      <div ref={box} className="space-y-8">
        <SupporterGate title="Lists worth sharing">
          Group titles into lists that mean something — a weekend, a marathon,
          the five films you make everyone watch. Add a note and a personal
          score to each, then publish any list as a real link that unfurls with
          poster art wherever you paste it.
        </SupporterGate>
        {failed && lists === null && (
          <LoadFailed onRetry={load}>
            Could not check for lists you made before. If you have any, nothing
            is lost: they are stored on your account.
          </LoadFailed>
        )}
        {lists && lists.length > 0 && (
          <KeptLists
            lists={lists}
            busy={busy}
            error={error}
            onHide={(id) => void hide(id)}
            onDelete={(id) => void remove(id)}
          />
        )}
      </div>
    )
  }

  if (lists === null) {
    if (!failed) return <SkeletonRows rows={3} />
    return (
      <LoadFailed onRetry={load}>
        Your lists could not be loaded. Nothing is lost: they are stored on your
        account.
      </LoadFailed>
    )
  }

  const open = lists.find((list) => list.id === editing) ?? null

  return (
    <div ref={box} className="space-y-4">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {open ? (
        <ListEditor
          list={open}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={(payload) =>
            send({ action: 'save', id: open.id, ...payload })
          }
          onPublish={(publish) =>
            send({ action: publish ? 'publish' : 'unpublish', id: open.id })
          }
          onDelete={async () => {
            if (await remove(open.id)) setEditing(null)
          }}
        />
      ) : (
        <>
          {lists.length === 0 ? (
            <p className="max-w-[60ch] text-sm leading-relaxed text-muted-foreground">
              No lists yet. Start one and pull titles into it from everything
              you have saved or watched.
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {lists.map((list) => (
                <li key={list.id}>
                  <button
                    type="button"
                    onClick={() => setEditing(list.id)}
                    className="w-full rounded-lg border p-4 text-left transition-colors hover:border-primary/50 hover:bg-card"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{list.name}</span>
                      {list.slug && (
                        <Globe className="size-4 shrink-0 text-primary" />
                      )}
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {summaryOf(list)}
                      {list.slug ? ' · public' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <NewList
            busy={busy}
            presets={prefs.presets ?? []}
            onCreate={async (name, smart) => {
              const created = await send({
                action: 'save',
                name,
                items: [],
                smart_query: smart ?? null,
              })
              if (created?.id) setEditing(created.id)
            }}
          />
        </>
      )}
    </div>
  )
}

/**
 * The lists of somebody whose support ended: still theirs, so still theirs to
 * take down. Everything else about them needs support.
 */
function KeptLists({
  lists,
  busy,
  error,
  onHide,
  onDelete,
}: {
  lists: StoredList[]
  busy: boolean
  error: string | null
  onHide: (id: string) => void
  onDelete: (id: string) => void
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">Lists you already made</h2>
        <p className="max-w-[60ch] text-sm leading-relaxed text-muted-foreground">
          They stay on your account, and a public one keeps its page. You can
          make a list private or delete it here. Editing and publishing need
          support.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ul className={cn(surface, surfaceDivide)}>
        {lists.map((list) => (
          <li
            key={list.id}
            className="flex flex-wrap items-center justify-between gap-3 p-4"
          >
            <div className="min-w-0 flex-[1_1_12rem]">
              <p className="font-medium wrap-anywhere">{list.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {summaryOf(list)}
                {list.slug ? ' · public' : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {list.slug && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-disabled={busy}
                  aria-label={`Make private: ${list.name}`}
                  onClick={() => onHide(list.id)}
                >
                  <Globe className="mr-2 size-4" aria-hidden />
                  Make private
                </Button>
              )}
              <DeleteList
                name={list.name}
                busy={busy}
                size="sm"
                onDelete={() => onDelete(list.id)}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Longer than a double-click, shorter than reading "Delete for good". */
const SECOND_PRESS_MS = 500

/** Two presses, because a deleted list cannot be brought back. */
function DeleteList({
  name,
  busy,
  onDelete,
  size = 'default',
  className,
}: {
  name: string
  busy: boolean
  onDelete: () => void
  size?: 'default' | 'sm'
  className?: string
}) {
  const [armed, setArmed] = useState(false)
  const armedAt = useRef(0)
  const label = armed ? 'Delete for good' : 'Delete'

  return (
    <Button
      variant={armed ? 'destructive' : 'ghost'}
      size={size}
      className={cn(
        !armed && 'text-destructive hover:text-destructive',
        className
      )}
      aria-disabled={busy}
      aria-label={`${label}: ${name}`}
      onBlur={() => setArmed(false)}
      onKeyDown={(event) => {
        // A held Enter presses again and again.
        if (event.repeat && event.key === 'Enter') event.preventDefault()
      }}
      onClick={(event) => {
        // Safari gives a tapped button no focus, so there would be no blur.
        event.currentTarget.focus()
        if (busy) return
        if (armed && event.timeStamp - armedAt.current < SECOND_PRESS_MS) return
        if (armed) onDelete()
        armedAt.current = event.timeStamp
        setArmed(!armed)
      }}
    >
      <Trash2 className="mr-2 size-4" aria-hidden />
      {label}
    </Button>
  )
}

/** What a row says it holds. A smart list has no fixed count to report. */
const summaryOf = (list: StoredList): string => {
  if (list.smart_query) return 'follows a filter'
  return `${list.items.length} ${list.items.length === 1 ? 'title' : 'titles'}`
}

function NewList({
  busy,
  presets,
  onCreate,
}: {
  busy: boolean
  presets: FilterPreset[]
  onCreate: (name: string, smart?: string) => void
}) {
  const [name, setName] = useState('')
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        const trimmed = name.trim()
        if (!trimmed) return
        onCreate(trimmed)
        setName('')
      }}
    >
      <div className="min-w-[min(12rem,100%)] flex-1 space-y-2">
        <Label htmlFor="new-list">New list</Label>
        <Input
          id="new-list"
          value={name}
          maxLength={80}
          placeholder="Sunday marathon"
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <Button type="submit" disabled={busy || !name.trim()}>
        <Plus className="mr-2 size-4" />
        Create
      </Button>

      {presets.length > 0 && (
        <div className="w-full space-y-2 pt-2">
          <p className="text-sm text-muted-foreground">
            Or start one from a filter you saved — a smart list keeps itself up
            to date instead of holding the titles you put in it.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={busy}
                onClick={() =>
                  onCreate(
                    preset.name,
                    `${preset.query}&mediaType=${presetMediaType(preset)}`
                  )
                }
                className="flex items-center gap-1.5 rounded-full border border-border/70 px-2.5 py-1 text-xs transition-colors hover:bg-accent"
              >
                <Wand2 className="size-3" />
                {preset.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </form>
  )
}

interface EditorProps {
  list: StoredList
  busy: boolean
  onClose: () => void
  onSave: (payload: {
    name: string
    description: string | null
    items: ListItem[]
    smart_query: string | null
  }) => Promise<unknown>
  onPublish: (publish: boolean) => Promise<unknown>
  onDelete: () => void
}

function ListEditor({
  list,
  busy,
  onClose,
  onSave,
  onPublish,
  onDelete,
}: EditorProps) {
  const [name, setName] = useState(list.name)
  const [description, setDescription] = useState(list.description ?? '')
  const [items, setItems] = useState<ListItem[]>(list.items)
  const [saved, setSaved] = useState(false)

  const save = async () => {
    const kept = await onSave({
      name: name.trim() || list.name,
      description: description.trim() || null,
      items,
      // Sent back unchanged: the save is one UPDATE of the whole row, so
      // omitting it would turn a smart list into an empty ordinary one.
      smart_query: list.smart_query,
    })
    // The panel says what went wrong. "Saved" here would contradict it.
    if (!kept) return
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="w-full max-w-md space-y-3">
          <div className="space-y-2">
            <Label htmlFor="list-name">Name</Label>
            <Input
              id="list-name"
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="list-description">Description</Label>
            <Input
              id="list-description"
              value={description}
              maxLength={400}
              placeholder="What ties these together"
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Back">
          <X className="size-4" />
        </Button>
      </div>

      {list.smart_query ? (
        <section className="space-y-3">
          <p className="max-w-[62ch] text-sm leading-relaxed text-muted-foreground">
            This list follows a saved filter. Nothing is added or removed by
            hand — what it holds is whatever matches right now, here and on the
            public page. Below is what that is at this moment.
          </p>
          <SmartListGrid
            query={list.smart_query}
            sizes="(min-width: 1024px) 10rem, (min-width: 640px) 24vw, 45vw"
          />
        </section>
      ) : (
        <>
          <ListItems items={items} onChange={setItems} />

          <AddFromLibrary
            items={items}
            onAdd={(item) => setItems((current) => [...current, item])}
          />
        </>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <Button onClick={() => void save()} aria-disabled={busy}>
          {saved ? <Check className="mr-2 size-4" /> : null}
          {saved ? 'Saved' : 'Save list'}
        </Button>

        <Button
          variant="outline"
          aria-disabled={busy}
          onClick={() => void onPublish(!list.slug)}
        >
          <Globe className="mr-2 size-4" />
          {list.slug ? 'Make private' : 'Publish'}
        </Button>

        {list.slug && <ShareLink slug={list.slug} />}

        <DeleteList
          name={list.name}
          busy={busy}
          onDelete={onDelete}
          className="ml-auto"
        />
      </div>
    </div>
  )
}

function ShareLink({ slug }: { slug: string }) {
  const { copied, copy } = useCopy()
  const url =
    typeof window === 'undefined' ? '' : `${location.origin}/l/${slug}`

  return (
    <Button
      variant="secondary"
      onClick={async () => {
        if (await copy(url))
          trackShared({ surface: 'list_link', method: 'clipboard' })
      }}
    >
      {copied ? (
        <Check className="mr-2 size-4" />
      ) : (
        <Copy className="mr-2 size-4" />
      )}
      {copied ? 'Link copied' : 'Copy link'}
    </Button>
  )
}

function ListItems({
  items,
  onChange,
}: {
  items: ListItem[]
  onChange: (next: ListItem[]) => void
}) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing in this list yet. Add something from your library below.
      </p>
    )
  }

  const update = (index: number, patch: Partial<ListItem>) => {
    onChange(
      items.map((item, i) => (i === index ? { ...item, ...patch } : item))
    )
  }

  return (
    <ul className="grid grid-cols-1 gap-3">
      {items.map((item, index) => (
        <li
          key={`${item.type}:${item.id}`}
          className="grid grid-cols-1 gap-3 rounded-lg border bg-card/50 p-3 sm:grid-cols-[minmax(0,1fr)_auto]"
        >
          <div className="min-w-0 space-y-2">
            <p className="truncate text-sm font-medium">{item.title}</p>
            <Input
              value={item.note ?? ''}
              maxLength={500}
              placeholder="Why it is here"
              onChange={(event) => update(index, { note: event.target.value })}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Rating
              value={item.rating ?? 0}
              onChange={(rating) => update(index, { rating })}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove ${item.title}`}
              onClick={() => onChange(items.filter((_, i) => i !== index))}
            >
              <X className="size-4" />
            </Button>
          </div>
        </li>
      ))}
    </ul>
  )
}

/**
 * A 1-10 score, as ten buttons rather than a slider.
 *
 * A slider would need a label to say what it currently reads, and a rating is
 * chosen, not dialled. Ten targets is also the only version of this that works
 * with a thumb.
 */
function Rating({
  value,
  onChange,
}: {
  value: number
  onChange: (value: number) => void
}) {
  return (
    <div
      className="grid w-fit grid-cols-5 gap-0.5 sm:flex sm:items-center"
      role="group"
      aria-label="Rating"
    >
      {Array.from({ length: 10 }, (_, index) => index + 1).map((score) => (
        <button
          key={score}
          type="button"
          aria-label={`${score} out of 10`}
          aria-pressed={value === score}
          onClick={() => onChange(value === score ? 0 : score)}
          className="group tap-target grid place-items-center rounded-sm p-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
        >
          <Star
            className={
              score <= value
                ? 'size-3.5 fill-primary text-primary'
                : 'size-3.5 text-muted-foreground/40 group-hover:text-muted-foreground'
            }
          />
        </button>
      ))}
    </div>
  )
}

/**
 * The picker: everything already in the library, minus what is already in this
 * list, filtered by whatever is typed.
 */
function AddFromLibrary({
  items,
  onAdd,
}: {
  items: ListItem[]
  onAdd: (item: ListItem) => void
}) {
  const [query, setQuery] = useState('')
  const [watchlist] = useLocalStorage('watchlist', [])
  const [history] = useLocalStorage('watchedItems', [])

  const present = useMemo(
    () => new Set(items.map((item) => `${item.type}:${item.id}`)),
    [items]
  )

  const candidates = useMemo(() => {
    const seen = new Map<string, WatchedItem>()
    for (const item of [...watchlist, ...history]) {
      const key = `${item.type}:${item.id}`
      if (present.has(key) || seen.has(key)) continue
      seen.set(key, item)
    }
    const needle = query.trim().toLowerCase()
    const all = [...seen.values()]
    const matched = needle
      ? all.filter((item) => item.title.toLowerCase().includes(needle))
      : all
    return matched.slice(0, 12)
  }, [history, present, query, watchlist])

  return (
    <div className="space-y-3 border-t pt-4">
      <div className="space-y-2">
        <Label htmlFor="list-add">Add from your library</Label>
        <Input
          id="list-add"
          value={query}
          placeholder="Type a title you have saved or watched"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {candidates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing left to add from your library.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {candidates.map((item) => (
            <button
              key={`${item.type}:${item.id}`}
              type="button"
              onClick={() =>
                onAdd({
                  id: item.id,
                  type: item.type,
                  title: item.title,
                  poster_path: item.poster_path || null,
                })
              }
              className="rounded-full border px-3 py-1.5 text-xs hover:border-primary/60 hover:bg-accent"
            >
              <Plus className="mr-1 inline size-3" />
              {item.title}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
