import { Card, CardContent, Box, Typography, Stack, Collapse } from '@mui/material'
import CardHeaderBar from './CardHeaderBar'
import { diagnose } from '../utils/diagnosis'
import { useAfterPaint } from '../utils/useAfterPaint'
import { useStickyState } from '../utils/useStickyState'

const STATUS = {
  good: { mark: '◎', color: 'success.main' },
  ok:   { mark: '○', color: 'success.main' },
  warn: { mark: '△', color: 'warning.main' },
  bad:  { mark: '×', color: 'error.main' },
  na:   { mark: '—', color: 'text.disabled' },
}

const needsLook = (x) => x.status === 'warn' || x.status === 'bad'

/** 畳んでも見える結論。点数だけだと、下げている観点があることに気づけない */
function headline(result) {
  if (!result) return '集計中'
  if (result.score === null) return '記録が不足しています'
  const n = result.items.filter(needsLook).length
  return `${result.grade} ${result.score}点${n > 0 ? `・見直し ${n}件` : ''}`
}

/**
 * 家計診断。その請求月の家計を 5 つの観点で採点する。
 *
 * 数字は他のカードと同じ出どころ（monthlyBalance など）から読むので、
 * 収支サマリーと食い違う点数にはならない。
 */
export default function DiagnosisCard({ ym, rev }) {
  const [open, setOpen] = useStickyState('kk.diagnosisOpen', false)

  // 3ヶ月ぶんの収支 × カード枚数の読み込みになるので、最初の描画のあとに回す
  const result = useAfterPaint(() => diagnose(ym), [ym, rev])

  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar title="家計診断" open={open} onToggle={() => setOpen((v) => !v)} right={headline(result)} />
      <Collapse in={open} unmountOnExit>
        <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
          {result?.score === null && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
              収入または変動費を記録すると、点数を表示します
            </Typography>
          )}
          <Stack gap={1}>
            {result?.items.map((x) => (
              <Box key={x.key}>
                <Stack direction="row" alignItems="baseline" justifyContent="space-between" gap={1}>
                  <Typography variant="caption" sx={{ fontWeight: 700 }}>
                    <Box component="span" sx={{ color: STATUS[x.status].color, mr: 0.5 }}>
                      {STATUS[x.status].mark}
                    </Box>
                    {x.label}
                  </Typography>
                  <Typography variant="caption" sx={{ fontWeight: 700, color: STATUS[x.status].color }}>
                    {x.value}
                  </Typography>
                </Stack>
                <Typography sx={{ fontSize: 11, color: 'text.secondary', pl: 2 }}>{x.advice}</Typography>
              </Box>
            ))}
          </Stack>
        </CardContent>
      </Collapse>
    </Card>
  )
}
