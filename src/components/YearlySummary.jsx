import { useState } from 'react'
import { Box, Card, CardContent, Collapse, Stack, Typography } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { loadFixed, loadVar } from '../utils/ccStorage'
import { fmt, isActiveForYm, signedAmount, ymStr } from '../utils/finance'
import { useAfterPaint } from '../utils/useAfterPaint'

export default function YearlySummary({ year, cardId }) {
  const [open, setOpen] = useState(false)
  // 12 ヶ月ぶんの localStorage 読み込みは重い。タブを開いた瞬間の描画を止めない
  // よう、最初の描画のあとに計算する（固定費リストはループの外で 1 回だけロード）。
  const summary = useAfterPaint(() => {
    const fixedAll = loadFixed(cardId)
    const data = Array.from({ length: 12 }, (_, i) => {
      const m = i + 1
      const ym = ymStr(year, m)
      const fixedTotal = fixedAll.filter(x => isActiveForYm(x, ym)).reduce((s, x) => s + x.amount, 0)
      const vl = loadVar(cardId, ym)
      const varTotal = vl.reduce((s, x) => s + signedAmount(x), 0)
      return { m, fixedTotal, varTotal, total: fixedTotal + varTotal }
    })
    const maxTotal = Math.max(...data.map(d => d.total), 1)
    const yearTotal = data.reduce((s, d) => s + d.total, 0)
    return { data, maxTotal, yearTotal }
  }, [year, cardId])
  const { data, maxTotal, yearTotal } = summary ?? { data: [], maxTotal: 1, yearTotal: null }

  return (
    <Card sx={{ mb: 1.5 }}>
      <Box onClick={() => setOpen(v => !v)}
        sx={{ bgcolor: 'var(--surface-header)', px: 2, py: 0.75, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', userSelect: 'none' }}>
        <Stack direction="row" alignItems="center" gap={1}>
          <ExpandMoreIcon sx={{ fontSize: 16, color: '#fff', transform: open ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform .2s' }} />
          <Typography variant="caption" sx={{ color: 'rgba(255,255,255,.9)', fontWeight: 600, letterSpacing: 0.5 }}>年間サマリー {year}年</Typography>
        </Stack>
        <Typography variant="caption" sx={{ color: 'rgba(255,255,255,.7)', fontSize: 10 }}>
          {yearTotal == null ? '集計中…' : `合計 ¥${fmt(yearTotal)}`}
        </Typography>
      </Box>
      <Collapse in={open}>
        <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
          {data.map(({ m, fixedTotal, varTotal, total }) => (
            <Stack key={m} direction="row" alignItems="center" spacing={1} sx={{ mb: 0.75 }}>
              <Typography variant="caption" sx={{ width: 24, flexShrink: 0, fontSize: 10, color: 'text.secondary' }}>{m}月</Typography>
              <Box sx={{ flex: 1 }}>
                <Box sx={{ height: 8, bgcolor: 'var(--surface-muted)', borderRadius: 2, overflow: 'hidden', display: 'flex' }}>
                  <Box sx={{ height: '100%', width: `${total > 0 ? fixedTotal / maxTotal * 100 : 0}%`, bgcolor: '#78909c', borderRadius: '2px 0 0 2px' }} />
                  <Box sx={{ height: '100%', width: `${total > 0 ? varTotal / maxTotal * 100 : 0}%`, bgcolor: '#42a5f5' }} />
                </Box>
              </Box>
              <Typography variant="caption" sx={{ fontSize: 10, fontWeight: total > 0 ? 600 : 400, width: 60, textAlign: 'right', flexShrink: 0, color: total > 0 ? 'text.primary' : 'text.disabled' }}>
                {total > 0 ? `¥${fmt(total)}` : '—'}
              </Typography>
            </Stack>
          ))}
          <Stack direction="row" gap={2} sx={{ mt: 1 }}>
            <Stack direction="row" alignItems="center" gap={0.5}><Box sx={{ width: 8, height: 8, bgcolor: '#78909c', borderRadius: 1 }} /><Typography variant="caption" sx={{ fontSize: 9, color: 'text.secondary' }}>固定</Typography></Stack>
            <Stack direction="row" alignItems="center" gap={0.5}><Box sx={{ width: 8, height: 8, bgcolor: '#42a5f5', borderRadius: 1 }} /><Typography variant="caption" sx={{ fontSize: 9, color: 'text.secondary' }}>変動</Typography></Stack>
          </Stack>
        </CardContent>
      </Collapse>
    </Card>
  )
}
