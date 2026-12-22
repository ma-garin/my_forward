import { keepCurrentData } from './autoBackup'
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
    throw new Error('今のデータを控えられなかったため、置き換えをやめました', { cause: e })
  }
  restoreBackup(parsed)
  toast('データを置き換えました。アプリを読み直します')
  // 支払い元の一覧はメモリにも持っているので、読み直すまでが復元
  setTimeout(reload, RELOAD_DELAY_MS)
}

const slash = (d) => toDateStr(d).replaceAll('-', '/')

/** 書き出した日。旧形式は中に日付が無いので、ファイル名の日付を使う */
export function backupDateLabel(parsed, fileName = '') {
  if (parsed.exportedAt) return slash(new Date(parsed.exportedAt))
  return fileName.match(/\d{4}-\d{2}-\d{2}/)?.[0].replaceAll('-', '/') ?? null
}

/** 「記録 312 件・カード 5 枚」。入っていない種類は出さない */
export function summaryLabel({ groups, summary }) {
  const parts = []
  if (groups.includes('card')) parts.push(`記録 ${summary.records.toLocaleString()} 件`)
  if (summary.cards !== null) parts.push(`カード ${summary.cards} 枚`)
  if (summary.slips > 0) parts.push(`給与明細 ${summary.slips} 件`)
  return parts.join('・')
}
