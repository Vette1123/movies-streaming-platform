// Can a film be paused with a click, Space and K, also while it buffers? In a
// real desktop Chrome, on the real player. `pnpm tv:probe` covers the remote.
//
//   pnpm dev                    # this repo, :3000
//   pnpm harness                # reely-pro-player, :8790
//   pnpm pause:probe [player]   # another harness: http://localhost:8791
//
// A stall is made by pinning `readyState` to 2 on a playing video: the player
// sees no data, the film keeps its place.

import {
  openHeadlessChrome,
  requireServer,
  sleep,
} from './lib/headless-chrome.mjs'

const SITE = 'http://localhost:3000'
const PLAYER = process.argv[2] ?? 'http://localhost:8790'

await requireServer(`${SITE}/robots.txt`, 'start `pnpm dev`')
await requireServer(
  `${PLAYER}/play`,
  'start `pnpm harness` in reely-pro-player'
)

let failed = 0
const check = (ok, what) => {
  console.log(`${ok ? '✓' : '✗'} ${what}`)
  if (!ok) failed++
}

const chrome = await openHeadlessChrome({
  port: Number(process.env.PAUSE_PROBE_PORT) || 9441,
  label: 'pause-probe',
  args: ['--window-size=1280,800', '--mute-audio'],
})
try {
  const { send, evaluate, onEvent } = chrome
  let world = null
  onEvent(({ method, params }) => {
    if (method !== 'Runtime.executionContextCreated') return
    const { origin, auxData, id } = params.context
    if (origin === PLAYER && auxData?.isDefault) world = id
  })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await send('Page.navigate', { url: `${SITE}/robots.txt` })
  await sleep(1200)

  const query = new URLSearchParams({
    type: 'movie',
    id: '133701',
    t: 'harness',
    o: SITE,
  })
  await evaluate(`{
    document.body.replaceChildren()
    document.body.style.margin = 0
    const frame = document.createElement('iframe')
    frame.allow = 'autoplay; fullscreen'
    frame.style = 'border:0;width:1200px;height:675px;display:block'
    frame.src = ${JSON.stringify(`${PLAYER}/play?${query}`)}
    document.body.append(frame)
  }`)

  const inPlayer = (expression) => evaluate(expression, world)
  const video = `document.querySelector('video')`
  const playing = () =>
    inPlayer(
      `${video}?.currentTime > 0 && !${video}.paused && ${video}.readyState > 2`
    )
  let started = false
  for (let i = 0; i < 60 && !started; i++) {
    await sleep(500)
    started = world !== null && (await playing().catch(() => false))
  }
  if (!started) throw new Error('the film did not start within 30 s')

  const paused = () => inPlayer(`${video}.paused`)
  const play = async () => {
    await inPlayer(`${video}.play().then(() => true)`)
    await sleep(400)
  }
  const buffer = (on) =>
    inPlayer(
      on
        ? `void Object.defineProperty(${video}, 'readyState', { configurable: true, get: () => 2 })`
        : `delete ${video}.readyState`
    )
  const click = async () => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      const at = { x: 600, y: 200, button: 'left', clickCount: 1 }
      await send('Input.dispatchMouseEvent', { type, ...at })
    }
    // Longer than the double-click window, or the next one goes fullscreen.
    await sleep(700)
  }
  const key = (code, text, keyCode) => async () => {
    const shared = { code, key: text, windowsVirtualKeyCode: keyCode }
    await send('Input.dispatchKeyEvent', { type: 'keyDown', text, ...shared })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...shared })
    await sleep(500)
  }

  // The click goes first: the player's keys work once it has been clicked.
  const ways = [
    ['a click', click],
    ['Space', key('Space', ' ', 32)],
    ['K', key('KeyK', 'k', 75)],
  ]
  for (const [name, act] of ways) {
    await act()
    check(await paused(), `${name} pauses`)
    await act()
    check(!(await paused()), `${name} plays`)
    await buffer(true)
    await act()
    check(await paused(), `${name} pauses a film that is buffering`)
    await buffer(false)
    await play()
  }
} finally {
  await chrome.close()
}
if (failed) throw new Error(`${failed} of 9 checks failed`)
