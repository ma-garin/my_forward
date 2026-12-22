import { Box, Card, CardContent, Collapse, Stack, Typography } from '@mui/material'
import CollapsibleHeader from './CollapsibleHeader'
import { CARDS, loadVar } from '../utils/ccStorage'
import { currentBillingYm, fmt, getCCTotal, ymStr } from '../utils/finance'
import { useAfterPaint } from '../utils/useAfterPaint'
import { useStickyState } from '../utils/useStickyState'

const FIXED_COLOR = '#78909c'
const VAR_COLOR = '#42a5f5'

/**
 * 1 年ぶんの月別合計。各月の額は画面の使用額と同じ getCCTotal から取る。
 *
 * まだ来ていない月は固定費だけが先に入るので数えない（年の途中でも 12 ヶ月
 * ぶん払ったように見える）。先の日付で入れた記録がある月は数える。
 */
function summarize(year, cardId) {
  const latestYm = currentBillingYm(CARDS[cardId]?.cutoffDay ?? 0)
  const months = Array.from({ length: 12 }, (_, i) => {
    const ym = ymStr(year, i + 1)
    const counted = ym <= latestYm || loadVar(cardId, ym).length > 0
    const { fixed, variable, total } = counted ? getCCTotal(cardId, ym) : { fixed: 0, variable: 0, total: 0 }
    return { month: i + 1, fixed, variable, total, counted }
  })
  return {
    months,
    max: Math.max(...months.map((d) => d.total), 1),
    total: months.reduce((s, d) => s + d.total, 0),
    partial: months.some((d) => !d.counted),
  }
}

const pct = (v, max) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`

function Legend({ color, label }) {
  return (
    <Stack direction="row" alignItems="center" gap={0.5}>
      <Box sx={{ width: 8, height: 8, bgcolor: color, borderRadius: 1 }} />
      <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{label}</Typography>
    </Stack>
  )
}

/** @param {*} version 記録が変わった合図。変わるたびに数え直す */
export default function YearlySummary({ year, cardId, version }) {
  const [open, setOpen] = useStickyState('cc.yearlyOpen', false)
  // 12 ヶ月ぶんの読み込みは重い。最初の描画のあとに計算する
  const summary = useAfterPaint(() => summarize(year, cardId), [year, cardId, version])

  return (
    <Card sx={{ mb: 1.5 }}>
      <CollapsibleHeader
        title={`年間サマリー ${year}年`}
        right={summary ? `合計 ¥${fmt(summary.total)}` : '集計中…'}
        open={open} onToggle={() => setOpen((v) => !v)}
      />
      <Collapse in={open}>
        <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
          {summary?.months.map(({ month, fixed, variable, total }) => (
            <Stack key={month} direction="row" alignItems="center" spacing={1} sx={{ mb: 0.75 }}>
              <Typography sx={{ width: 32, flexShrink: 0, fontSize: 11, color: 'text.secondary' }}>{month}月</Typography>
              <Box sx={{ flex: 1, height: 8, bgcolor: 'var(--surface-muted)', borderRadius: 2, overflow: 'hidden', display: 'flex' }}>
                <Box sx={{ height: '100%', width: pct(fixed, summary.max), bgcolor: FIXED_COLOR }} />
                <Box sx={{ height: '100%', width: pct(variable, summary.max), bgcolor: VAR_COLOR }} />
              </Box>
              <Typography sx={{ width: 76, flexShrink: 0, textAlign: 'right', fontSize: 11, fontVariantNumeric: 'tabular-nums',
                fontWeight: total !== 0 ? 600 : 400, color: total !== 0 ? 'text.primary' : 'text.disabled' }}>
                {total !== 0 ? `¥${fmt(total)}` : '—'}
              </Typography>
            </Stack>
          ))}
          <Stack direction="row" gap={2} sx={{ mt: 1 }}>
            <Legend color={FIXED_COLOR} label="固定" />
            <Legend color={VAR_COLOR} label="変動" />
          </Stack>
          {summary?.partial && (
            <Typography sx={{ mt: 0.5, fontSize: 11, color: 'text.secondary' }}>
              まだ来ていない月は合計に入れていません
            </Typography>
          )}
        </CardContent>
      </Collapse>
    </Card>
  )
}
