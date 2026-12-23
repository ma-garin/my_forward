import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { LAST_AUTO_KEY, createBackup, hasRecords, parseBackup } from './backup'
import { toDateStr } from './date'
import { downloadFile } from './saveFile'
import { writeItem } from './storage'

/**
 * 自動バックアップ。
 *
 * データは localStorage にしか無く、WebView のストレージが整理されると消える。
 * 手で書き出す運用だと「消えてから気づく」ので、定期的にアプリ内へ控えを取る。
 *
 * これは端末内の控えなので、端末ごと失う事故には効かない。端末の外へ出すのは
 * データ管理 → 書き出す（保存先を選ぶ）の役目。
 */

const DIR = Directory.Data
const FOLDER = 'backups'
const PREFIX = 'myforward_auto_'
// 復元で置き換える前のデータ。間違えて戻したときに引き返せるようにする
const BEFORE_PREFIX = 'myforward_before_'
// 書き出しで上書きしたファイルの、元の中身。書けたと確かめられず、元にも戻せなかったときだけ、
// ネイティブ側（SaveFilePlugin）がここに残す
const KEPT_PREFIX = 'myforward_kept_'
export const KEEP = 5
// 種類ごとに残す世代数
const GENERATIONS = { [PREFIX]: KEEP, [BEFORE_PREFIX]: 2 }
// 上書きしたファイルの元の中身は、数ではなく日数で消す。同じファイルへの失敗が続くと、2 回目からは
// 書きかけの中身が残る。新しいほうから数えて残すと、最初に残した本物が先に消える
const KEPT_DAYS = 90
const INTERVAL_DAYS = 7

const MS_PER_DAY = 24 * 60 * 60 * 1000

export const isAutoBackupAvailable = () => Capacitor.isNativePlatform()

const pad = (n) => String(n).padStart(2, '0')

// 時刻まで入れる。日付だけだと、消えたあとに同じ日に取った控えが、
// 消える前の控えを上書きする
const stamp = (d) => `${toDateStr(d)}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`

export const backupFileName = (date, prefix = PREFIX) => `${prefix}${stamp(date)}.json`

const KINDS = { [PREFIX]: 'auto', [BEFORE_PREFIX]: 'before', [KEPT_PREFIX]: 'kept' }
/** 控えの種類（auto / before / kept）。控えでなければ undefined */
const kindOf = (name) => name.endsWith('.json') ? KINDS[name.match(/^myforward_[a-z]+_/)?.[0]] : undefined
/** 書き出しで上書きしたファイルの、元の中身か。名前の日時は、中身の日付ではなく上書きした日時 */
export const isKeptFile = (name) => kindOf(name) === 'kept'
const stampOf = (name) => name.replace(/^myforward_[a-z]+_/, '').replace(/\.json$/, '')

/** 画面に出す日時（12/20 21:10）。日付しか持たない古い控えは日付だけ */
export function backupLabel(name) {
  const m = stampOf(name).match(/^\d{4}-(\d{2})-(\d{2})(?:_(\d{2})(\d{2}))?/)
  if (!m) return stampOf(name)
  const day = `${Number(m[1])}/${Number(m[2])}`
  return m[3] ? `${day} ${m[3]}:${m[4]}` : day
}

/** 前回から INTERVAL_DAYS 経ったか。まだ一度も取っていなければ取る */
export function isDue(now, lastRunAt) {
  if (!lastRunAt) return true
  const last = new Date(lastRunAt).getTime()
  if (!Number.isFinite(last)) return true
  return now.getTime() - last >= INTERVAL_DAYS * MS_PER_DAY
}

/** 新しい順に並べ、KEEP 世代を超えたぶんの名前を返す */
export function pickStale(names, keep = KEEP, prefix = PREFIX) {
  return names
    .filter((n) => n.startsWith(prefix))
    .sort()
    .reverse()
    .slice(keep)
}

/** もう要らない控えの名前 */
function staleBackups(names, now) {
  const limit = stamp(new Date(now.getTime() - KEPT_DAYS * MS_PER_DAY))
  return [
    ...Object.entries(GENERATIONS).flatMap(([prefix, keep]) => pickStale(names, keep, prefix)),
    ...names.filter((n) => isKeptFile(n) && stampOf(n) < limit),
  ]
}

async function ensureFolder() {
  try {
    await Filesystem.mkdir({ path: FOLDER, directory: DIR, recursive: true })
  } catch {
    // すでにあるときも例外になるので、ここは無視してよい
  }
}

/** 控えの一覧。新しい順。kind は控えの種類（kindOf） */
export async function listBackups() {
  if (!isAutoBackupAvailable()) return []
  try {
    const { files } = await Filesystem.readdir({ path: FOLDER, directory: DIR })
    return files
      .map((f) => ({ name: f.name, size: f.size ?? 0, kind: kindOf(f.name) }))
      .filter((f) => f.kind)
      .sort((a, b) => (stampOf(a.name) < stampOf(b.name) ? 1 : -1))
  } catch {
    // まだ一度も取っていなければフォルダが無い
    return []
  }
}

export async function readBackup(name) {
  const { data } = await Filesystem.readFile({
    path: `${FOLDER}/${name}`, directory: DIR, encoding: Encoding.UTF8,
  })
  return data
}

/** 控えを 1 つ書き、古いものを片付ける。書けなければ投げる */
async function writeBackup(prefix, now) {
  const name = backupFileName(now, prefix)
  await ensureFolder()
  await Filesystem.writeFile({
    path: `${FOLDER}/${name}`,
    directory: DIR,
    encoding: Encoding.UTF8,
    data: JSON.stringify(createBackup({ now })),
  })
  try {
    const { files } = await Filesystem.readdir({ path: FOLDER, directory: DIR })
    const stale = staleBackups(files.map((f) => f.name), now)
    await Promise.all(stale.map((old) => Filesystem.deleteFile({ path: `${FOLDER}/${old}`, directory: DIR })))
  } catch (e) {
    // 新しい控えは取れている。片付けは次に取るときにまたやる
    console.warn('古い控えを削除できませんでした', e)
  }
  return name
}

/** 家計の記録が 1 件も無いか。復元を勧めてよいかの判断に使う */
export const hasNoData = () => !hasRecords()

/**
 * 期限が来ていれば控えを取る。取ったらファイル名、取らなければ null。
 * 記録が無いときは取らない（消えた直後の空の控えで、残っている世代を押し出さない）。
 * @param {Date} now
 */
export async function runAutoBackup(now = new Date()) {
  if (!isAutoBackupAvailable()) return null
  if (!isDue(now, localStorage.getItem(LAST_AUTO_KEY)) || hasNoData()) return null
  try {
    const name = await writeBackup(PREFIX, now)
    // 記録できなくても控えは取れている（次回また取るだけ）
    writeItem(LAST_AUTO_KEY, now.toISOString(), { bump: false, quiet: true })
    return name
  } catch (e) {
    // 控えが取れなくても家計簿としては動くので、画面は止めない
    console.warn('自動バックアップを作成できませんでした', e)
    return null
  }
}

/**
 * 復元で置き換える前に、今のデータを控える。取れなければ投げる。
 * Web 版はアプリの中にファイルを置けないので、ダウンロードとして残す。
 */
export async function keepCurrentData(now = new Date()) {
  if (hasNoData()) return null
  if (isAutoBackupAvailable()) return writeBackup(BEFORE_PREFIX, now)
  const name = backupFileName(now, BEFORE_PREFIX)
  downloadFile(new Blob([JSON.stringify(createBackup({ now }))], { type: 'application/json' }), name)
  return name
}

/**
 * 復元を勧める控え。記録の入っているいちばん新しいもの。無ければ null。
 * 新しいだけで選ぶと、消えたあとに取られた空の控えや壊れた控えを勧めてしまう。
 * 上書きしたファイルの元の中身は、残した時刻より前のデータなので、ほかに無いときだけ勧める。
 */
export async function findRestorable() {
  const list = await listBackups()
  const kept = (x) => x.kind === 'kept'
  for (const { name } of [...list.filter((x) => !kept(x)), ...list.filter(kept)]) {
    try {
      const parsed = parseBackup(await readBackup(name))
      if (hasRecords(parsed.data)) return { name, parsed }
    } catch (e) {
      console.warn(`控えを読み取れませんでした: ${name}`, e)
    }
  }
  return null
}
