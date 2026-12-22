import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { readJson, writeJson } from './storage'

const REPO = 'ma-garin/my_forward'

const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`
const LATEST_PAGE = `https://github.com/${REPO}/releases/latest`
// 答えの来ない回線で、「確認中…」のまま待たせない
const TIMEOUT_MS = 10_000

/** 常に最新版を指す */
export const APK_URL = `https://github.com/${REPO}/releases/latest/download/app-debug.apk`

/**
 * このビルドの番号。CI が VITE_BUILD_NUMBER に GitHub の run_number を入れる。
 * 手元でビルドしたものには入らないので null になる。
 */
export function buildNumber() {
  const n = parseInt(import.meta.env.VITE_BUILD_NUMBER ?? '', 10)
  return Number.isFinite(n) ? n : null
}

// リリースのタグは android-<ビルド番号>（ワークフローが run_number で付ける）
function tagNumber(tag) {
  const m = /^android-(\d+)$/.exec(tag ?? '')
  return m ? parseInt(m[1], 10) : null
}

// ─── 前に確認した日時 ───

// この端末のアプリの話なので、バックアップの対象（cc_ などの前置き）に入れない。
// 入れると、別の端末へ復元したときに「確認済み」まで引き継いでしまう
const CHECKED_AT_KEY = 'app_update_checked_at'
const CHECK_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000

/** 前に確認できた日時。まだ無ければ null */
export function lastUpdateCheckAt() {
  const at = new Date(readJson(CHECKED_AT_KEY, ''))
  return Number.isNaN(at.getTime()) ? null : at
}

/**
 * 「更新を確認」を促すか。前の確認から 7 日以上たっているか、一度も確認していない。
 * 促すだけで、通信は利用者が押したときにしかしない。Web 版は開けば最新なので促さない。
 */
export function isUpdateCheckDue(now = new Date()) {
  if (!Capacitor.isNativePlatform()) return false
  const last = lastUpdateCheckAt()
  return !last || now.getTime() - last.getTime() >= CHECK_INTERVAL_MS
}

/**
 * リリースの画面の転送先（…/releases/tag/android-86）から、最新のタグを読む。読めなければ空。
 * WebView からは転送先が見えないので、アプリ版でだけ使える。
 */
async function tagFromPage() {
  if (!Capacitor.isNativePlatform()) return ''
  try {
    const { headers } = await CapacitorHttp.request({
      method: 'HEAD', url: LATEST_PAGE, disableRedirects: true, connectTimeout: TIMEOUT_MS, readTimeout: TIMEOUT_MS,
    })
    const location = Object.entries(headers).find(([name]) => name.toLowerCase() === 'location')?.[1]
    return location?.split('/releases/tag/')[1] ?? ''
  } catch {
    return ''
  }
}

/**
 * 最新のリリース。API は同じ回線からの回数に 1 時間ごとの上限があり、ほかの人の分で
 * 使い切られていることがある（403）。そのときはリリースの画面から読む。
 */
async function latestRelease() {
  let status
  try {
    const res = await fetch(LATEST_API, {
      headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout?.(TIMEOUT_MS),
    })
    if (res.ok) return await res.json()
    status = res.status
  } catch {
    throw new Error('通信できませんでした。接続を確認してください')
  }
  const tag = await tagFromPage()
  if (!tag) throw new Error(`最新版を取得できませんでした（${status}）。時間をおいて、もう一度押してください`)
  return { tag_name: tag }
}

/**
 * 最新リリースを問い合わせて、今のビルドと比べる。
 * これはユーザーが明示的に押したときだけ走る唯一の外部通信で、家計データは送らない。
 */
export async function checkForUpdate() {
  const data = await latestRelease()
  const latest = tagNumber(data.tag_name)
  const current = buildNumber()
  // 答えが返ってきたときだけ。通信できなかったのを「確認した」ことにしない
  writeJson(CHECKED_AT_KEY, new Date().toISOString(), { bump: false, quiet: true })

  return {
    current,
    latest,
    tag: data.tag_name ?? '',
    publishedAt: data.published_at ?? '',
    // 番号が分からないときは「更新あり」と言い切らない
    hasUpdate: latest != null && current != null && latest > current,
    unknown: latest == null || current == null,
  }
}

// ─── 更新の取得とインストール（アプリ版のみ） ───

const AppUpdate = registerPlugin('AppUpdate')

const APK_FILE = 'my_forward-update.apk'

/** インストールまでアプリ内で完結できる環境か（Web 版では常に false） */
export const canSelfUpdate = () =>
  Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AppUpdate')

/** 「提供元不明のアプリ」の許可があるか */
export async function canInstall() {
  if (!canSelfUpdate()) return false
  try {
    const { granted } = await AppUpdate.canInstall()
    return !!granted
  } catch {
    return false
  }
}

/** 「提供元不明のアプリ」の許可画面を開く */
export async function openInstallSettings() {
  if (!canSelfUpdate()) return
  try {
    await AppUpdate.openInstallSettings()
  } catch {
    // 開けなくても画面の案内は残るので握りつぶす
  }
}

/**
 * APK を取得する。進捗は onProgress(0〜1) で返す。
 *
 * ダウンロードはネイティブ側で直接ファイルに書く（downloadFile）。
 * fetch でブリッジに載せると 13MB が base64 でメモリを通るため使わない。
 */
export async function downloadApk(onProgress) {
  if (!canSelfUpdate()) throw new Error('アプリ版でのみ更新できます')

  let handle
  if (onProgress) {
    handle = await Filesystem.addListener('progress', ({ bytes, contentLength }) => {
      if (contentLength > 0) onProgress(Math.min(1, bytes / contentLength))
    })
  }

  try {
    const { path } = await Filesystem.downloadFile({
      url: APK_URL,
      path: APK_FILE,
      directory: Directory.Cache,
      progress: true,
    })
    if (!path) throw new Error('ダウンロードに失敗しました')
    return path
  } catch (e) {
    throw new Error(`ダウンロードできませんでした: ${e?.message ?? ''}`)
  } finally {
    await handle?.remove()
  }
}

/**
 * 取得済みの APK をインストーラに渡す。
 * 実際に上書きするかはインストーラの画面でユーザーが決める（データは残る）。
 */
export async function installApk(path) {
  if (!canSelfUpdate()) throw new Error('アプリ版でのみ更新できます')
  await AppUpdate.install({ path })
}
