/**
 * コミット 1 つを、アプリの「変更点」に出す項目にする。
 *
 * 普段は 1 行目（squash マージの題名）がそのまま 1 項目になる。まとめて直した
 * ときに 1 行だけでは何が変わったか伝わらないので、本文に `- feat: …` の形の行が
 * あれば、題名の代わりにそれを並べる。
 *
 * GitHub が squash のときに自動で付ける本文は `* fix: …`（アスタリスク）で、
 * 前のマージに入った分まで繰り返し載る。拾うと同じ変更が何度も出るので拾わない。
 */

// 使うのは利用者に関係のある種類だけ。chore / docs / test / ci は出さない
const KINDS = { feat: '追加', fix: '修正', perf: '改善' }
const TITLE = /^(feat|fix|perf)(?:\([^)]*\))?:\s*(.+)$/
const BULLET = /^- (feat|fix|perf)(?:\([^)]*\))?:\s*(.+)$/

const toItem = (m) => {
  // squash の (#123) は読む人に関係がない
  const text = m[2].replace(/\s*\(#\d+\)\s*$/, '').trim()
  return text ? { kind: KINDS[m[1]], text } : null
}

/**
 * @param {string} subject 1 行目
 * @param {string} [body] 2 行目から先
 * @returns {{ kind: '追加'|'修正'|'改善', text: string }[]}
 */
export function changelogItems(subject, body = '') {
  const bullets = body.split('\n')
    .map((line) => BULLET.exec(line.trimEnd()))
    .filter(Boolean).map(toItem).filter(Boolean)
  if (bullets.length > 0) return bullets
  const title = TITLE.exec(subject)
  const item = title && toItem(title)
  return item ? [item] : []
}
