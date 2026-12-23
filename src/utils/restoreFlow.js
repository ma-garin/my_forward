import { backupLabel, isKeptFile, keepCurrentData } from './autoBackup'
import { restoreBackup } from './backup'
import { toDateStr } from './date'
import { toast } from './toast'

/**
 * 復元の手順。ファイルの読み込み・自動バックアップの一覧・起動時の提案の
 * 3 か所から使う。手順を画面ごとに書くと、控えを取らない経路ができる。
 */

const RELOAD_DELAY_MS = 1500

/** 今のデータを控えてから置き換え、知らせて読み直す */
export async function restoreAndReload(parsed, reload = () => window.location.reload()) {
  try {
    await keepCurrentData()
  } catch (e) {
    console.warn('復元の前の控えを取れませんでした', e)
    throw new Error('現在のデータの控えを保存できなかったため、置き換えを中止しました', { cause: e })
  }
  restoreBackup(parsed)
  toast('データを置き換えました。アプリを再読み込みします')
  // 支払い元の一覧はメモリにも持っているので、読み直すまでが復元
  setTimeout(reload, RELOAD_DELAY_MS)
}

const slash = (d) => toDateStr(d).replaceAll('-', '/')

/** 書き出した日。旧形式は中に日付が無いので、ファイル名の日付を使う */
export function backupDateLabel(parsed, fileName = '') {
  if (parsed.exportedAt) return slash(new Date(parsed.exportedAt))
  return fileName.match(/\d{4}-\d{2}-\d{2}/)?.[0].replaceAll('-', '/') ?? null
}

/**
 * アプリの中の控えの題。上書きしたファイルの元の内容は、名前の日時（上書きした日時）だけを出すと、
 * その日のデータだと取り違えて古いデータに戻してしまう。中身を書き出した日を添える。
 */
export function backupTitle(name, parsed) {
  const label = backupLabel(name)
  if (!isKeptFile(name)) return `${label} の控え`
  const date = backupDateLabel(parsed)
  return `${label} に上書きしたファイルの、元の内容${date ? `（${date} に書き出したもの）` : ''}`
}

/** 「記録 312 件・カード 5 枚」。入っていない種類は出さない */
export function summaryLabel({ groups, summary }) {
  const parts = []
  if (groups.includes('card')) parts.push(`記録 ${summary.records.toLocaleString()} 件`)
  if (summary.cards !== null) parts.push(`カード ${summary.cards} 枚`)
  if (summary.slips > 0) parts.push(`給与明細 ${summary.slips} 件`)
  return parts.join('・')
}
