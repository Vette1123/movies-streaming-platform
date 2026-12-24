import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, describe, expect, it } from 'vitest'

import { ApiError, isNotFound } from '@/lib/api-client'
import type { ImportRow } from '@/lib/import/parse'
import { continueLabel } from '@/lib/import/run'
import { errorToShow } from '@/hooks/use-shown-error'

// The real library, because its own behaviour is the bug: asking again with no
// data puts the query back to `pending` and drops the error.
const client = new QueryClient()
afterEach(() => client.clear())

const failing = (key: string, answers: Array<() => Promise<unknown>>) =>
  new QueryObserver(client, {
    queryKey: [key],
    retry: false,
    queryFn: () => answers.shift()!(),
  })

const settled = () => new Promise((done) => setTimeout(done, 5))

describe('a page that failed, while it asks again', () => {
  it('goes on showing the failure, and which failure it was', async () => {
    const gone = new ApiError(404, '/api/list/x')
    const observer = failing('list', [
      () => Promise.reject(gone),
      () => new Promise(() => {}),
    ])
    const stop = observer.subscribe(() => {})
    await settled()
    const failed = observer.getCurrentResult()
    expect(errorToShow(failed, null)).toBe(gone)

    void observer.refetch()
    await settled()
    const asking = observer.getCurrentResult()
    // What the page used to read.
    expect(asking.isError).toBe(false)
    expect(asking.isFetching).toBe(true)
    expect(isNotFound(errorToShow(asking, gone))).toBe(true)
    stop()
  })

  it('gives way to the answer', async () => {
    const down = new ApiError(500, '/api/list/x')
    const observer = failing('back', [
      () => Promise.reject(down),
      () => Promise.resolve('the list'),
    ])
    const stop = observer.subscribe(() => {})
    await settled()
    await observer.refetch()
    expect(errorToShow(observer.getCurrentResult(), down)).toBeNull()
    stop()
  })

  it('shows nothing before the first answer, whatever failed before it', () => {
    const observer = failing('new', [() => new Promise(() => {})])
    const stop = observer.subscribe(() => {})
    const last = new ApiError(500, '/api/list/other')
    expect(errorToShow(observer.getCurrentResult(), last)).toBeNull()
    stop()
  })
})

describe('the button that carries an import on', () => {
  const left = (n: number) => Array.from({ length: n }, () => ({}) as ImportRow)

  it.each([
    [0, 500, 'Import the rest'],
    [5, 5, 'Try those again'],
    [5, 505, 'Try again and import the rest'],
  ])('%i unanswered of %i left: %s', (failed, n, label) => {
    expect(continueLabel({ failed, left: left(n) })).toBe(label)
  })
})
