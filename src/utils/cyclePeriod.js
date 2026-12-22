import { primaryCutoffDay } from './ccStorage'
import { addMonth } from './date'

const lastDay = (y, m) => new Date(y, m, 0).getDate()
const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`

/**
 * 請求月に入る利用日の範囲（締め日の翌日〜翌月の締め日。月末締めなら暦月）。
 *
 * 見出しの「12/16〜1/15」を画面ごとに文字列で書くと、締め日を変えたときに
 * 中身だけ動いて見出しが古いままになる。家計タブの見出しと生活費カードが使う。
 *
 * @returns {{ from: Date, to: Date, label: string }}
 */
export function cyclePeriodFor(ym, cutoffDay = primaryCutoffDay()) {
  const [y, m] = ym.split('-').map(Number)
  if (cutoffDay <= 0) {
    const from = new Date(y, m - 1, 1)
    const to = new Date(y, m, 0)
    return { from, to, label: `${md(from)}〜${md(to)}` }
  }
  // 30 日締めの 2 月のように、締め日が無い月は月末で締まる
  const [ny, nm] = addMonth(ym, 1).split('-').map(Number)
  const from = new Date(y, m - 1, Math.min(cutoffDay, lastDay(y, m)) + 1)
  const to = new Date(ny, nm - 1, Math.min(cutoffDay, lastDay(ny, nm)))
  return { from, to, label: `${md(from)}〜${md(to)}` }
}
