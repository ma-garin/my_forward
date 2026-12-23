import { bumpDataVersion } from './dataVersion'
import { SaveFailedError, removeItem, writeItem } from './storage'
import { clearStickyState } from './useStickyState'

/**
 * バックアップの読み書き。
 *
 * localStorage の値はすべて文字列。以前は書き出すときに JSON.parse していたため、
 * 並び順（cc_var_sort）のような素の文字列が「解釈できない」として黙って捨てられ、
 * 復元しても戻らなかった。生の文字列のまま扱う。
 */

const APP_ID = 'my_forward'
// 1 = キーと値だけを並べた旧形式。2 = 書き出した日などを添えた今の形
const FORMAT_VERSION = 2

// この端末でいつ控えを取ったかの記録。家計のデータではないので書き出さず、
// 復元でも触らない（別の端末の「取った」を引き継ぐと、控えが無いのに有ると見える）
export const LAST_AUTO_KEY = 'cc_auto_backup_at'
export const LAST_EXPORT_KEY = 'cc_last_export_at'
const DEVICE_KEYS = [LAST_AUTO_KEY, LAST_EXPORT_KEY]

// 旧形式が書き出していなかったキー。ファイルに無いのは「空だった」からではない
// ので、復元で消さずに今の値を残す（消すと賞与の入る月が黙って変わる）
const LEGACY_MISSING_KEYS = ['salary_bonus_cycle_settings']

/**
 * データのまとまり。一部だけの書き出しと、置き換える範囲に使う。
 * キー名を 1 つずつ数え上げず接頭辞で見る（キーを足したときに漏れない）。
 */
export const GROUPS = [
  { id: 'card', label: 'カード・家計', match: (k) => k.startsWith('cc_') || k === 'life_weekly_budget' },
  { id: 'history', label: '給与履歴', match: (k) => k.startsWith('salary_base_') || k.startsWith('salary_extra_') },
  { id: 'salary', label: '給与シミュレーション', match: (k) => k.startsWith('salary_') },
]

/** どのまとまりのキーか。アプリのデータでなければ null */
const groupOf = (k) => (DEVICE_KEYS.includes(k) ? null : GROUPS.find((g) => g.match(k))?.id ?? null)

/** バックアップに含めるキー */
export const isBackupKey = (k) => groupOf(k) !== null

export function getAllKeys() {
  const keys = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k) keys.push(k)
  }
  return keys
}

/** 指定キーを生の文字列のまま取り出す */
export function createExportData(keys) {
  const data = {}
  keys.forEach((k) => {
    const v = localStorage.getItem(k)
    if (v !== null) data[k] = v
  })
  return data
}

const allGroupIds = () => GROUPS.map((g) => g.id)
const keysIn = (groups) => getAllKeys().filter((k) => groups.includes(groupOf(k)))

/** 書き出すファイルの中身 */
export function createBackup({ groups = allGroupIds(), now = new Date() } = {}) {
  return {
    app: APP_ID,
    version: FORMAT_VERSION,
    exportedAt: now.toISOString(),
    appVersion: __APP_VERSION__,
    groups,
    data: createExportData(keysIn(groups)),
  }
}

// ─── 中身を見る ─────────────────────────────────────────

const parseRaw = (raw) => {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

// 古い値上げの記録。接頭辞は同じだが固定費の一覧ではない
const isFixedList = (k) => k.startsWith('cc_fixed_') && k !== 'cc_fixed_price_log'
// 並び順や手当て済みの印も同じ接頭辞なので、請求月で終わるものだけを一覧とみなす
const isVarList = (k) => /^cc_var_.+_\d{4}-\d{2}$/.test(k)
const isSlipList = (k) => k.startsWith('salary_base_') || k.startsWith('salary_extra_')

const RECORD_KEYS = [
  'salary_simulation', 'salary_simulation_monthly',
  'cc_summary_fixed', 'cc_accounts', 'cc_salary_override_by_ym',
]
const isRecordKey = (k) => isFixedList(k) || isVarList(k) || isSlipList(k) || RECORD_KEYS.includes(k)

// 給与シミュレーションに最初から入っている値。これだけでは「入力した」ことにならない
const NOT_CONTENT = ['version', 'migratedLegacy', 'overtime']

function hasContent(v) {
  if (v == null || typeof v === 'boolean') return false
  if (typeof v !== 'object') return v !== '' && v !== 0
  if (Array.isArray(v)) return v.some(hasContent)
  return Object.entries(v).some(([k, x]) => !NOT_CONTENT.includes(k) && hasContent(x))
}

/**
 * 利用者の記録が 1 件でもあるか。
 *
 * キーの有無では見ない。支払い元の既定（cc_cards）などは起動しただけで書かれる
 * ので、データが全部消えていてもキーは残る（それで復元を勧められなかった）。
 */
export const hasRecords = (data = createExportData(getAllKeys())) =>
  Object.entries(data).some(([k, raw]) => isRecordKey(k) && hasContent(parseRaw(raw)))

/** 確認に出す件数。cards はカードの一覧が入っていないとき null */
function summarize(data) {
  const sizeOf = (match) => Object.entries(data).reduce((sum, [k, raw]) => {
    const v = match(k) ? parseRaw(raw) : null
    return sum + (Array.isArray(v) ? v.length : 0)
  }, 0)
  return {
    records: sizeOf((k) => isFixedList(k) || isVarList(k)),
    slips: sizeOf((k) => k === 'salary_base_data' || k === 'salary_extra_data'),
    cards: 'cc_cards' in data ? sizeOf((k) => k === 'cc_cards') : null,
  }
}

const LIST_KEYS = ['cc_cards', 'cc_accounts', 'cc_summary_fixed']
const MAP_KEYS = ['salary_simulation', 'salary_simulation_monthly', 'cc_salary_override_by_ym']

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * 画面が読める形にして返す。読めなければ null。
 * 読めないまま書くと、その記録は「無い」ように見える。
 *
 * 一覧の中の壊れた行だけを落とす。1 行のために丸ごと読めない扱いにすると、
 * 同じ月の正しい記録まで戻らない。
 *
 * @returns {{ raw: string, dropped: number }|null} dropped は落とした行の数
 */
function salvage(k, raw) {
  if (typeof raw !== 'string') return null
  const isList = isFixedList(k) || isVarList(k) || isSlipList(k) || LIST_KEYS.includes(k)
  if (!isList && !MAP_KEYS.includes(k)) return { raw, dropped: 0 }
  const v = parseRaw(raw)
  if (v === null) return { raw, dropped: 0 }
  if (!isList) return isPlainObject(v) ? { raw, dropped: 0 } : null
  if (!Array.isArray(v)) return null
  const rows = v.filter(isPlainObject)
  if (rows.length === v.length) return { raw, dropped: 0 }
  return rows.length > 0 ? { raw: JSON.stringify(rows), dropped: v.length - rows.length } : null
}

// ─── 読み込む ───────────────────────────────────────────

// 使い始めれば必ず書かれるキー。記録が無くてもこのアプリの書き出しと分かる
const MARKER_KEYS = ['cc_cards', 'cc_init_v4']
const NOT_BACKUP = 'このアプリの書き出しファイルではありません'

/**
 * ファイルの中身を確かめて、書き戻せる形にする。まだ何も書かない。
 * 受け付けられなければ、利用者に見せる文言で投げる。
 *
 * 旧形式のファイルは値が JSON.parse 済み（配列・オブジェクト・数値）のことがある。
 * 文字列かどうかで見分けて、文字列に戻す。
 *
 * unreadable は読めなかったキー、kept は旧形式に入っていないキー。どちらも今の値を残す。
 * droppedRows は一覧の中で落とした行の数。
 *
 * @returns {{ data: object, groups: string[], exportedAt: string|null,
 *   unreadable: string[], droppedRows: number, kept: string[],
 *   summary: { records: number, slips: number, cards: number|null } }}
 */
export function parseBackup(text) {
  const json = parseRaw(String(text).replace(/^\uFEFF/, ''))
  if (json === undefined) throw new Error('ファイルが壊れているため読み込めません')
  if (!isPlainObject(json)) throw new Error(NOT_BACKUP)

  const isCurrent = 'app' in json || 'data' in json
  if (isCurrent && (json.app !== APP_ID || !isPlainObject(json.data))) throw new Error(NOT_BACKUP)
  if (isCurrent && json.version > FORMAT_VERSION) {
    throw new Error('新しいバージョンのアプリで書き出されたファイルです。アプリを更新してから読み込んでください')
  }

  const source = isCurrent ? json.data : json
  // 旧形式には名乗りが無い。接頭辞が偶然同じだけの別のファイルを通さない
  if (!isCurrent && !Object.keys(source).some((k) => isRecordKey(k) || MARKER_KEYS.includes(k))) {
    throw new Error(NOT_BACKUP)
  }
  const data = {}
  const unreadable = []
  let droppedRows = 0
  for (const [k, v] of Object.entries(source)) {
    if (!isBackupKey(k)) continue
    const raw = isCurrent || typeof v === 'string' ? v : JSON.stringify(v)
    const read = salvage(k, raw)
    if (!read) { unreadable.push(k); continue }
    data[k] = read.raw
    droppedRows += read.dropped
  }

  if (Object.keys(data).length === 0) {
    throw new Error(unreadable.length > 0 ? 'ファイルが壊れているため読み込めません' : NOT_BACKUP)
  }

  // 旧形式には「何の書き出しか」が書かれていない。入っているまとまりだけを
  // 置き換える（給与だけのファイルで家計の記録を消さない）
  const listed = Array.isArray(json.groups) && isCurrent
    ? allGroupIds().filter((id) => json.groups.includes(id))
    : []
  const found = allGroupIds().filter((id) => Object.keys(data).some((k) => groupOf(k) === id))
  const groups = allGroupIds().filter((id) => listed.includes(id) || found.includes(id))
  return {
    data,
    groups,
    exportedAt: isCurrent && Number.isFinite(Date.parse(json.exportedAt)) ? json.exportedAt : null,
    unreadable,
    droppedRows,
    kept: isCurrent ? [] : LEGACY_MISSING_KEYS.filter((k) => !(k in source) && groups.includes(groupOf(k))),
    summary: summarize(data),
  }
}

/**
 * 今のデータを置き換える。書き戻した件数（キーの数）を返す。
 *
 * 書き出しに無いキーは消す。残すと、今の記録と混ざって書き出した時点の
 * 合計にならない。読めなかったキーと、旧形式が書き出していなかったキーは今のまま残す。
 * 途中で書けなければ全部元に戻して SaveFailedError を投げる。
 */
export function restoreBackup({ data, groups, unreadable = [], kept = [] }) {
  const targets = keysIn(groups).filter((k) => !unreadable.includes(k) && !kept.includes(k))
  const before = createExportData(targets)
  const quiet = { bump: false, quiet: true }
  const clear = (keys) => keys.forEach((k) => removeItem(k, { bump: false }))

  // 先に消して場所を空ける。容量の上限に近いと、上書きの途中であふれる
  clear(targets)
  const entries = Object.entries(data)
  if (!entries.every(([k, v]) => writeItem(k, v, quiet))) {
    clear(entries.map(([k]) => k))
    const undone = Object.entries(before).filter(([k, v]) => !writeItem(k, v, quiet))
    bumpDataVersion()
    throw new SaveFailedError(undone.length === 0
      ? '保存できなかったため、元のデータに戻しました'
      : '保存に失敗し、元のデータの一部を復旧できませんでした。控えから復元してください')
  }

  // 前のデータで見ていた月やカードを引き継ぐと、無いカードを開こうとする
  clearStickyState()
  bumpDataVersion()
  return entries.length
}

// ─── 最後に書き出した日 ───────────────────────────────────

const STALE_DAYS = 30
const MS_PER_DAY = 24 * 60 * 60 * 1000

export const markExported = (now = new Date()) =>
  writeItem(LAST_EXPORT_KEY, now.toISOString(), { bump: false, quiet: true })

/** 手で書き出してからどれだけ経ったか。一度も書き出していなければ lastAt は null */
export function exportStatus(now = new Date()) {
  const at = Date.parse(localStorage.getItem(LAST_EXPORT_KEY) ?? '')
  if (!Number.isFinite(at)) return { lastAt: null, days: null, stale: true }
  const days = Math.max(0, Math.floor((now.getTime() - at) / MS_PER_DAY))
  return { lastAt: new Date(at), days, stale: days >= STALE_DAYS }
}
