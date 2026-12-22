import { useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { fmt } from '../utils/finance'
import { limitBase, limitLabel, livingBase, remainingAfter } from '../utils/remaining'

const yen = (n) => (n < 0 ? `−¥${fmt(-n)}` : `¥${fmt(n)}`)

function Row({ label, before, after }) {
  return (
    <Typography variant="caption" component="p" noWrap
      sx={{ fontSize: 12, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
      {label} 残り{' '}
      <Box component="span" sx={{ color: before < 0 && before === after ? 'error.main' : 'inherit' }}>{yen(before)}</Box>
      {after !== before && (
        <>
          {' → '}
          <Box component="span" sx={{ fontWeight: 700, color: after < 0 ? 'error.main' : 'text.primary' }}>
            {yen(after)}
          </Box>
        </>
      )}
    </Typography>
  )
}

/**
 * 金額を打った時点の「この後の残り」。
 *
 * 記録を読むのは開いたとき（とカード・請求月を変えたとき）だけ。読み直したい
 * ときは key を変える。
 *
 * @param {object} p
 * @param {string} p.cardId @param {string} p.ym 保存先の請求月
 * @param {string} p.category @param {number} p.amount
 * @param {number} [p.baseAmount] もう使用分に入っている額（同じカード・分類のまま額だけ直すとき）
 * @param {object} [p.original] 直す前の記録（cardId・ym つき）。カードや分類も直せる画面はこちらを渡す
 * @param {0|1} [p.sign] @param {boolean} [p.transfer] @param {string} [p.date]
 */
export default function RemainingHint({ cardId, ym, category, amount, baseAmount = 0, original, sign, transfer, date }) {
  const [living] = useState(() => livingBase())
  const limit = useMemo(() => limitBase(cardId, ym), [cardId, ym])
  const rest = remainingAfter({
    cardId, ym, category, amount, delta: amount - baseAmount, original, sign, transfer, date, living, limit,
  })
  if (!rest.living && !rest.limit) return null

  return (
    <Box aria-live="polite">
      {rest.living && <Row label="今週の生活費" {...rest.living} />}
      {rest.limit && <Row label={limitLabel(cardId, ym)} {...rest.limit} />}
    </Box>
  )
}
