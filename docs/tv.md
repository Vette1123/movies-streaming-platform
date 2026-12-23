# Reely on a TV

An Android app for Android TV, Google TV, Fire TV (Fire OS) and Android IPTV
boxes. It is the website in TV mode inside a full-screen WebView, so anything
shipped to the site is on the TV without a new APK.

## Install

On the TV, allow unknown sources, then open this in Downloader or a browser:

```
reely.space/tv
```

Android 7 or newer, with Android System WebView 111 or newer. An older WebView
gets a message saying so. Vega OS Fire TV sticks cannot install APKs.

## How it fits together

- **`lib/tv-mode.ts`**: when TV mode is on (`?tv=1`, remembered; or `ReelyTV/` in
  the user agent), where an arrow goes, what a media key means. Pure, tested in
  `tests/tv-remote.test.ts`.
- **`components/tv/tv-remote.tsx`**: moves real DOM focus. Owns Back and the media
  keys through `window.__reelyTvBack()` and `window.__reelyTvMedia(action)`. Both
  answer `true` only when they did something; on `false` the app acts itself.
- **`styles/globals.css`**, `html[data-tv]`: focus ring, type size, and the player
  filling the screen.
- **`tv/android/`**: one Activity, no Gradle, no AndroidX. Back, media keys,
  native fullscreen, sign-in by code (the same `/api/device/*` as Kodi), a retry
  screen when the site cannot load.
- **`reely-pro-player`** (private repo), `src/tv-keys.mjs`: OK and the arrows
  inside the house player. Third-party embeds only get the raw keys.

| Key          | Browsing                     | House player                                   |
| ------------ | ---------------------------- | ---------------------------------------------- |
| Arrows       | Move focus                   | Left/Right seek, Up/Down in and out of the bar |
| OK           | Press                        | Play or pause, or take the skip on offer       |
| Back         | History, then closes the app | Server bar first, then closes the player       |
| Play / Pause | Nothing                      | Play or pause                                  |
| Next / FF    | Nothing                      | 10 seconds on (Previous / Rewind: back)        |

## Building

`pnpm tv:apk` writes `public/tv/reely-tv.apk`; `build:cf` runs it, so every deploy
ships a fresh one. It needs an Android SDK (build-tools, platform 33+) and a JDK.

**The signing key can never change.** Android refuses an update signed with
another key, and everyone would have to uninstall first. It lives in the GitHub
secrets `TV_KEYSTORE_BASE64` and `TV_KEYSTORE_PASSWORD`, and in `.env.local` under
the same names. GitHub cannot read a secret back, so `.env.local` is the only copy
you can recover. Without it the script makes a new key and says so.

## Checking

```
pnpm tv:probe
```

Drives the real pages and the real player with remote keys at the size a 1080p
Android TV reports. Needs `pnpm dev`, and `pnpm harness` in `../reely-pro-player`.
`--only browse,player,gate,windows`, `TV_PROBE_SIZE=1280x720` (some boxes) or `1920x1080`, `TV_PROBE_SHOTS=<dir>`.

It does not run the Android side. The build only proves that compiles, is signed,
and declares the right launcher entries.

**Speed.** On the live homepage with the CPU slowed six times, a press moves focus in
32 to 96 ms. The very first press of a new install takes about 300 ms more, while the
graphics driver compiles its shaders; the page's own share of any press is under 10 ms
at full speed.

**Cloudflare's bot check.** The homepage, the static titles and sign-in by code let the
app straight through. Search and the less popular titles are checked first, as in any
browser. When the check wants a press it is Down, Down, OK: WebView moves the remote
inside a page that is not ours by itself, because a TV has no touchscreen. Back puts the
check away.

**Links that want a new window** open in this one. An address off the site goes to the
TV's browser, or, if it has none, the app says which address to open on a phone.

Not seen on a real TV yet: the app itself, how often Cloudflare lets its WebView through
without a press, and media keys on the third-party servers.

## Not there yet

Voice search, updating itself, casting from a phone, email links (a TV has no mail app).
