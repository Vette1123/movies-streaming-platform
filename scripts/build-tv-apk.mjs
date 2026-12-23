#!/usr/bin/env node
// Builds the Android TV app in tv/android/ into public/tv/reely-tv.apk.
//
// No Gradle, no AndroidX, no network: the launcher is a single Activity, so the
// Android SDK's own build-tools (aapt2 -> javac -> d8 -> zipalign -> apksigner)
// are run directly. That keeps the CI job to the tools already on the runner
// image (Android SDK at /usr/local/lib/android/sdk, JDK on PATH/JAVA_HOME).
//
// Signing key: stable across builds, or Android refuses to install an update
// over an existing app ("package appears to be invalid"). Locally it lives at
// .cache/tv/reely-tv.keystore, written from TV_KEYSTORE_BASE64 in .env.local; CI
// supplies the SAME key as TV_KEYSTORE_BASE64 + TV_KEYSTORE_PASSWORD and fails
// loudly if the secret is missing rather than silently shipping an unsignable
// update. See docs/tv.md.
//
// Run: pnpm tv:apk   (also run by scripts/build-cf.mjs before next build)

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const PACKAGE = 'space.reely.tv'
const VERSION_NAME = '1.0'
/** Android 7: the oldest that still gets a WebView the site renders in. */
const MIN_SDK = '24'
const MANIFEST = 'tv/android/AndroidManifest.xml'
const JAVA_SOURCE = 'tv/android/java'
const RES_SOURCE = 'tv/android/res'
const ICON_SOURCE = 'public/android-chrome-512x512.png'
const OUT_DIR = 'public/tv'
const OUT_APK = `${OUT_DIR}/reely-tv.apk`
const WORK = '.cache/tv'
const STAGE = `${WORK}/build`

const KEYSTORE = process.env.TV_KEYSTORE_PATH || `${WORK}/reely-tv.keystore`
const KEY_ALIAS = 'reely-tv'
const KEY_PASSWORD = process.env.TV_KEYSTORE_PASSWORD || 'reely-tv-local'

// Monotonic across builds without a checked-in counter: minutes since epoch is
// ~30M today, well inside Android's signed 32-bit versionCode, and every new
// build installs over the last one.
const VERSION_CODE = String(Math.floor(Date.now() / 60_000))

const isWindows = process.platform === 'win32'
const exe = isWindows ? '.exe' : ''

function fail(message) {
  throw new Error(message)
}

function run(label, command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.error) {
    fail(`${label}: could not start ${command}: ${result.error.message}`)
  }
  if (result.status !== 0) {
    fail(`${label}: ${command} exited ${result.status}`)
  }
}

function capture(label, command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.error) {
    fail(`${label}: could not start ${command}: ${result.error.message}`)
  }
  if (result.status !== 0) {
    fail(
      `${label}: ${command} exited ${result.status}\n${result.stderr || result.stdout}`
    )
  }
  return result.stdout.trim()
}

function findSdk() {
  const local = process.env.LOCALAPPDATA
  const home = process.env.HOME || process.env.USERPROFILE
  const roots = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    local && path.join(local, 'Android', 'Sdk'),
    home && path.join(home, 'Android', 'Sdk'),
    '/usr/local/lib/android/sdk',
    '/opt/android-sdk',
  ]
  for (const root of roots.filter(Boolean)) {
    if (
      fs.existsSync(path.join(root, 'build-tools')) &&
      fs.existsSync(path.join(root, 'platforms'))
    ) {
      return root
    }
  }
  fail(
    `Android SDK not found. Looked in: ${roots.filter(Boolean).join(', ')}. Set ANDROID_HOME.`
  )
}

function versionParts(value) {
  return value
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map(Number)
}

function compareVersions(a, b) {
  const left = versionParts(a)
  const right = versionParts(b)
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return a.localeCompare(b)
}

function findBuildTools(sdk) {
  const root = path.join(sdk, 'build-tools')
  const usable = fs
    .readdirSync(root)
    .filter((version) => {
      const dir = path.join(root, version)
      return (
        fs.existsSync(path.join(dir, `aapt2${exe}`)) &&
        fs.existsSync(path.join(dir, `zipalign${exe}`)) &&
        fs.existsSync(path.join(dir, 'lib', 'd8.jar')) &&
        fs.existsSync(path.join(dir, 'lib', 'apksigner.jar'))
      )
    })
    .sort((a, b) => compareVersions(b, a))
  if (!usable.length) {
    fail(
      `No usable Android build-tools under ${root} (need aapt2, zipalign, lib/d8.jar, lib/apksigner.jar)`
    )
  }
  return path.join(root, usable[0])
}

function findAndroidJar(sdk) {
  const root = path.join(sdk, 'platforms')
  const candidates = fs
    .readdirSync(root)
    .map((name) => {
      const match = name.match(/^android-(\d+)(?:\.(\d+))?/)
      return match
        ? { name, api: Number(match[1]), minor: Number(match[2] ?? 0) }
        : null
    })
    .filter(
      (entry) =>
        entry &&
        entry.api >= 33 &&
        fs.existsSync(path.join(root, entry.name, 'android.jar'))
    )
    .sort((a, b) => b.api - a.api || b.minor - a.minor)
  if (!candidates.length) {
    fail(
      `No Android platform with android.jar (API 33 or newer) under ${root}. Install one with sdkmanager, e.g. "platforms;android-35".`
    )
  }
  return path.join(root, candidates[0].name, 'android.jar')
}

function findJdkBin() {
  const tools = ['java', 'javac', 'jar', 'keytool'].map((name) => name + exe)
  const candidates = []
  if (process.env.JAVA_HOME)
    candidates.push(path.join(process.env.JAVA_HOME, 'bin'))
  for (const dir of (process.env.PATH || '')
    .split(path.delimiter)
    .filter(Boolean)) {
    if (fs.existsSync(path.join(dir, 'javac' + exe))) candidates.push(dir)
  }
  if (isWindows) {
    const programFiles = process.env.ProgramFiles || 'C:/Program Files'
    candidates.push(
      path.join(programFiles, 'Android', 'Android Studio', 'jbr', 'bin')
    )
    const adoptium = path.join(programFiles, 'Eclipse Adoptium')
    if (fs.existsSync(adoptium)) {
      for (const entry of fs.readdirSync(adoptium)) {
        candidates.push(path.join(adoptium, entry, 'bin'))
      }
    }
  }
  for (const bin of candidates) {
    if (tools.every((tool) => fs.existsSync(path.join(bin, tool)))) return bin
  }
  fail(
    `JDK (java, javac, jar, keytool) not found. Set JAVA_HOME. Looked in: ${candidates.join(', ')}`
  )
}

function walkFiles(dir, extension) {
  const found = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...walkFiles(full, extension))
    else if (entry.name.endsWith(extension)) found.push(full)
  }
  return found
}

async function stageResources(resDir) {
  fs.cpSync(RES_SOURCE, resDir, { recursive: true })

  const densities = [
    ['mdpi', 48],
    ['hdpi', 72],
    ['xhdpi', 96],
    ['xxhdpi', 144],
    ['xxxhdpi', 192],
  ]
  for (const [density, size] of densities) {
    const dir = path.join(resDir, `mipmap-${density}`)
    fs.mkdirSync(dir, { recursive: true })
    await sharp(ICON_SOURCE)
      .resize(size, size)
      .png()
      .toFile(path.join(dir, 'ic_launcher.png'))
  }

  // Android TV's launcher banner is 320x180 dp; xhdpi is 640x360.
  const bannerDir = path.join(resDir, 'drawable-xhdpi')
  fs.mkdirSync(bannerDir, { recursive: true })
  const svg = `<svg width="640" height="360" viewBox="0 0 640 360" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0d2350"/>
      <stop offset="0.6" stop-color="#0b1830"/>
      <stop offset="1" stop-color="#05070f"/>
    </linearGradient>
  </defs>
  <rect width="640" height="360" fill="url(#bg)"/>
  <text x="356" y="218" font-family="Inter, 'Segoe UI', 'DejaVu Sans', Arial, sans-serif" font-size="104" font-weight="800" letter-spacing="-4" fill="#ffffff">Reely</text>
</svg>`
  const icon = await sharp(ICON_SOURCE).resize(190, 190).png().toBuffer()
  await sharp(Buffer.from(svg))
    .composite([{ input: icon, left: 140, top: 85 }])
    .png()
    .toFile(path.join(bannerDir, 'tv_banner.png'))
}

function ensureKeystore(jdkBin) {
  const encoded = process.env.TV_KEYSTORE_BASE64
  if (encoded) {
    fs.mkdirSync(path.dirname(KEYSTORE), { recursive: true })
    const decoded = Buffer.from(encoded.trim(), 'base64')
    if (decoded.length < 1000) {
      fail(
        `TV_KEYSTORE_BASE64 decoded to ${decoded.length} bytes, expected a PKCS12/JKS keystore`
      )
    }
    fs.writeFileSync(KEYSTORE, decoded)
    return
  }
  if (process.env.CI) {
    fail(
      'CI build requires the TV_KEYSTORE_BASE64 and TV_KEYSTORE_PASSWORD secrets so every deploy is signed with the same key. See docs/tv.md.'
    )
  }
  if (fs.existsSync(KEYSTORE)) return
  fs.mkdirSync(path.dirname(KEYSTORE), { recursive: true })
  run('generate TV signing key', path.join(jdkBin, `keytool${exe}`), [
    '-genkeypair',
    '-keystore',
    KEYSTORE,
    '-storetype',
    'PKCS12',
    '-alias',
    KEY_ALIAS,
    '-keyalg',
    'RSA',
    '-keysize',
    '2048',
    '-validity',
    '10000',
    '-storepass',
    KEY_PASSWORD,
    '-keypass',
    KEY_PASSWORD,
    '-dname',
    'CN=Reely TV, O=Reely, C=EG',
  ])
  console.warn(
    `${KEYSTORE}: no TV_KEYSTORE_BASE64, so this APK is signed with a NEW key. It cannot update an installed Reely. See docs/tv.md.`
  )
}

async function main() {
  const sdk = findSdk()
  const buildTools = findBuildTools(sdk)
  const androidJar = findAndroidJar(sdk)
  const jdkBin = findJdkBin()
  const aapt2 = path.join(buildTools, `aapt2${exe}`)
  const zipalign = path.join(buildTools, `zipalign${exe}`)
  const java = path.join(jdkBin, `java${exe}`)
  const javac = path.join(jdkBin, `javac${exe}`)
  const jar = path.join(jdkBin, `jar${exe}`)
  const d8Jar = path.join(buildTools, 'lib', 'd8.jar')
  const apksignerJar = path.join(buildTools, 'lib', 'apksigner.jar')

  console.log(
    `TV APK: build-tools ${path.basename(buildTools)}, platform ${path.basename(path.dirname(androidJar))}, JDK ${jdkBin}`
  )

  fs.rmSync(STAGE, { recursive: true, force: true })
  const resDir = path.join(STAGE, 'res')
  const resZip = path.join(STAGE, 'resources.zip')
  const genDir = path.join(STAGE, 'gen')
  const classesDir = path.join(STAGE, 'classes')
  const dexDir = path.join(STAGE, 'dex')
  const unsignedApk = path.join(STAGE, 'app-unsigned.apk')
  const alignedApk = path.join(STAGE, 'app-aligned.apk')
  for (const dir of [genDir, classesDir, dexDir]) {
    fs.mkdirSync(dir, { recursive: true })
  }

  await stageResources(resDir)

  run('compile resources', aapt2, ['compile', '--dir', resDir, '-o', resZip])
  run('link resources', aapt2, [
    'link',
    '-o',
    unsignedApk,
    '-I',
    androidJar,
    '--manifest',
    MANIFEST,
    '--java',
    genDir,
    '--version-code',
    VERSION_CODE,
    '--version-name',
    VERSION_NAME,
    '--auto-add-overlay',
    resZip,
  ])

  const rJava = path.join(genDir, ...PACKAGE.split('.'), 'R.java')
  if (!fs.existsSync(rJava)) {
    fail(`${rJava} was not generated by aapt2 link`)
  }
  const sources = [rJava, ...walkFiles(JAVA_SOURCE, '.java')]
  run('compile Java', javac, [
    '--release',
    '8',
    '-Xlint:-options',
    '-encoding',
    'UTF-8',
    '-classpath',
    androidJar,
    '-d',
    classesDir,
    ...sources,
  ])

  const classFiles = walkFiles(classesDir, '.class')
  if (!classFiles.length) fail(`${classesDir} has no .class files to dex`)
  run('dex classes', java, [
    '-cp',
    d8Jar,
    'com.android.tools.r8.D8',
    '--min-api',
    MIN_SDK,
    '--lib',
    androidJar,
    '--output',
    dexDir,
    ...classFiles,
  ])
  if (!fs.existsSync(path.join(dexDir, 'classes.dex'))) {
    fail(`${dexDir}/classes.dex was not produced by d8`)
  }

  run('add classes.dex', jar, [
    '--update',
    '--file',
    unsignedApk,
    '-C',
    dexDir,
    'classes.dex',
  ])
  run('align APK', zipalign, ['-f', '-p', '4', unsignedApk, alignedApk])

  ensureKeystore(jdkBin)
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.rmSync(OUT_APK, { force: true })
  run('sign APK', java, [
    '-jar',
    apksignerJar,
    'sign',
    // v4 is for `adb install --incremental`; it leaves a stray .idsig in public/.
    '--v4-signing-enabled',
    'false',
    '--ks',
    KEYSTORE,
    '--ks-key-alias',
    KEY_ALIAS,
    '--ks-pass',
    `pass:${KEY_PASSWORD}`,
    '--key-pass',
    `pass:${KEY_PASSWORD}`,
    '--out',
    OUT_APK,
    alignedApk,
  ])
  capture('verify APK signature', java, [
    '-jar',
    apksignerJar,
    'verify',
    '--print-certs',
    OUT_APK,
  ])

  const badging = capture('read APK badging', aapt2, [
    'dump',
    'badging',
    OUT_APK,
  ])
  const expected = [
    `package: name='${PACKAGE}' versionCode='${VERSION_CODE}'`,
    `versionName='${VERSION_NAME}'`,
    `minSdkVersion:'${MIN_SDK}'`,
    "targetSdkVersion:'34'",
    "application-label:'Reely'",
    "application: label='Reely'",
    "banner='res/drawable-xhdpi-v4/tv_banner.png'",
    `launchable-activity: name='${PACKAGE}.MainActivity'`,
    `leanback-launchable-activity: name='${PACKAGE}.MainActivity'`,
    "uses-permission: name='android.permission.INTERNET'",
    "uses-feature-not-required: name='android.software.leanback'",
    "uses-feature-not-required: name='android.hardware.touchscreen'",
  ]
  for (const needle of expected) {
    if (!badging.includes(needle)) {
      fail(`APK badging is missing ${needle}\n${badging}`)
    }
  }
  const { size } = fs.statSync(OUT_APK)
  if (size < 5000) fail(`${OUT_APK} is only ${size} bytes`)
  console.log(
    `${OUT_APK}: ${size} bytes, versionCode ${VERSION_CODE}, signed with ${KEY_ALIAS}`
  )
}

main().catch((error) => {
  console.error(`build-tv-apk: ${error.message}`)
  process.exit(1)
})
