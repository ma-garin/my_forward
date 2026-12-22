import { Box, Card, CardContent, Typography, Stack } from '@mui/material'
import { CARD_LIST, loadVar } from '../utils/ccStorage'
import { addMonth } from '../utils/date'
import { fmt, getCCTotal } from '../utils/finance'
import { useAfterPaint } from '../utils/useAfterPaint'
import CardHeaderBar from './CardHeaderBar'

// 返金・振替・昔の金額の扱いは getCCTotal に任せる。ここで足し直していたときは
// 返金を引いておらず、同じ月なのに支出合計のカード・現金と合わなかった
const totalOf = (ym) => CARD_LIST.reduce((s, c) => s + getCCTotal(c.id, ym).total, 0)

// 固定費は使い始める前の月にも出るので、変動費が 1 件も無い月は「記録なし」
// として 0 にする。去年の記録が無いのに「前年比 +5000%」と出ていた
const recordedTotal = (ym) =>
  (CARD_LIST.some((c) => loadVar(c.id, ym).length > 0) ? totalOf(ym) : 0)

const shortYen = (n) => (n >= 10000 ? `${(n / 10000).toFixed(1)}万` : fmt(n))

export default function MonthlyTrendCard({ currentBillingYm, rev }) {
  // 6 ヶ月 × 全カードぶんの localStorage 読み込みは重い。タブを開いた瞬間の
  // 描画を止めないよう、最初の描画のあとに計算する。
  const data = useAfterPaint(() => Array.from({ length: 6 }, (_, i) => {
    const ym = addMonth(currentBillingYm, i - 5)
    // 前年の同じ月。季節の出費（帰省・保険の年払い）は前月と比べても
    // 意味がないので、去年の同じ月と並べる
    return { ym, month: Number(ym.slice(5)), total: recordedTotal(ym), lastYear: recordedTotal(addMonth(ym, -12)) }
  }), [currentBillingYm, rev])

  if (!data || !data.some((d) => d.total > 0)) return null
  const max = Math.max(...data.flatMap((d) => [d.total, d.lastYear]), 1)
  const cur = data[data.length - 1]
  const diff = cur.total - cur.lastYear
  // 今月の記録がまだ無ければ、比べても「−100%」にしかならない
  const comparable = cur.lastYear > 0 && cur.total !== 0
  const sign = diff >= 0 ? '+' : '−'

  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar title="支出トレンド（6ヶ月）" />
      <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 2 } }}>
        <Stack direction="row" alignItems="stretch" spacing={0.5} sx={{ height: 128 }}>
          {data.map(({ ym, month, total, lastYear }) => {
            const isCurrent = ym === cur.ym
            const labelSx = { fontSize: 11, whiteSpace: 'nowrap',
              color: isCurrent ? 'text.primary' : 'text.secondary', fontWeight: isCurrent ? 700 : 400 }
            return (
              <Stack key={ym} alignItems="center" justifyContent="flex-end" sx={{ flex: 1, minWidth: 0, height: '100%' }}>
                {total > 0 && <Typography sx={labelSx}>{shortYen(total)}</Typography>}
                {/* 棒 = 今年。細い横線 = 前年の同じ月（超えたか下回ったかが一目で分かる） */}
                <Box sx={{ position: 'relative', width: '100%', flex: 1, display: 'flex', alignItems: 'flex-end' }}>
                  <Box sx={{
                    width: '100%',
                    height: `${Math.max((total / max) * 100, total > 0 ? 4 : 0)}%`,
                    bgcolor: isCurrent ? 'primary.main' : 'secondary.main',
                    opacity: isCurrent ? 1 : 0.45,
                    borderRadius: '3px 3px 0 0',
                    transition: 'height 0.3s',
                  }} />
                  {lastYear > 0 && (
                    <Box sx={{
                      position: 'absolute', left: 0, right: 0,
                      bottom: `${(lastYear / max) * 100}%`, height: 0,
                      borderTop: '1px dashed', borderColor: 'text.secondary',
                    }} />
                  )}
                </Box>
                <Typography sx={{ ...labelSx, mt: 0.4 }}>{month}月</Typography>
              </Stack>
            )
          })}
        </Stack>

        <Typography sx={{ mt: 1, fontSize: 11, color: 'text.secondary' }}>
          カード・現金で払った額。点線は前年の同じ月{cur.lastYear > 0 ? '' : '（去年の記録がある月に出ます）'}
        </Typography>
        {comparable && (
          <Stack direction="row" justifyContent="space-between" alignItems="baseline" flexWrap="wrap" columnGap={1}>
            <Typography variant="caption" color="text.secondary">
              前年の{cur.month}月 ¥{fmt(cur.lastYear)}
            </Typography>
            <Typography variant="caption" sx={{
              fontWeight: 700,
              color: diff === 0 ? 'text.secondary' : diff > 0 ? 'error.main' : 'success.main',
            }}>
              {sign}¥{fmt(Math.abs(diff))}（{sign}{Math.round((Math.abs(diff) / cur.lastYear) * 100)}%）
            </Typography>
          </Stack>
        )}
      </CardContent>
    </Card>
  )
}
