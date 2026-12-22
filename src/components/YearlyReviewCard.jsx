import { useState } from 'react'
import { Card, CardContent, Box, Typography, Stack, Divider, Collapse, IconButton } from '@mui/material'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import CardHeaderBar from './CardHeaderBar'
import { primaryCutoffDay } from '../utils/ccStorage'
import { currentBillingYm, fmt } from '../utils/finance'
import { yearlyBalance } from '../utils/monthly'
import { useAfterPaint } from '../utils/useAfterPaint'
import { useStickyState } from '../utils/useStickyState'

const amt = (v) => `${v < 0 ? '−' : ''}¥${fmt(Math.abs(v))}`
const pct = (v) => `${v < 0 ? '−' : ''}${Math.abs(v)}%`
const tone = (v) => (v < 0 ? 'error.main' : 'success.main')
const CELL_SX = { flex: 1, fontSize: 11, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
const NAV_SX = { width: 40, height: 40 }

/**
 * 年次の振り返り。1 年でいくら入っていくら残ったか。
 *
 * 月ごとの数字は monthlyBalance（収支サマリー・支出合計と同じ足し方）。
 * ここで足し方を書くと、月の画面と年の画面で数字が食い違う。
 */
export default function YearlyReviewCard({ year: initialYear, rev }) {
  const [open, setOpen] = useStickyState('kk.yearlyOpen', false)
  const [year, setYear] = useState(initialYear)
  const latestYm = currentBillingYm(primaryCutoffDay())

  // 12 ヶ月 × カード枚数ぶんの読み込みになるので、最初の描画のあとに回す
  const data = useAfterPaint(() => yearlyBalance(year), [year, rev])

  const summary = !data ? '集計中'
    : data.filledCount === 0 ? '記録なし'
      : `貯蓄率 ${pct(data.savingRate)}（${data.filledCount}ヶ月ぶん）`
  // 棒の幅は「その年でいちばん大きい月」を基準にする
  const peak = Math.max(1, ...(data?.months ?? []).filter((m) => !m.empty).flatMap((m) => [m.income, m.expense]))

  return (
    <Card sx={{ mb: 1.5 }}>
      {/* 畳むと見出しだけになる。どの年の・何ヶ月ぶんの貯蓄率かは見出しが持つ
          （年を右に置くと、360px 幅では題名が切れる） */}
      <CardHeaderBar title={`${year}年の振り返り`} open={open} onToggle={() => setOpen((v) => !v)} right={summary} />

      <Collapse in={open} unmountOnExit>
        <CardContent sx={{ px: 2, py: 1, '&:last-child': { pb: 1.5 } }}>
          <Stack direction="row" alignItems="center" justifyContent="center" gap={1}>
            <IconButton aria-label="前の年" sx={NAV_SX} onClick={() => setYear((y) => y - 1)}>
              <ChevronLeftIcon fontSize="small" />
            </IconButton>
            <Typography variant="body2" fontWeight={700}>{year}年</Typography>
            <IconButton aria-label="次の年" sx={NAV_SX} disabled={year >= Number(latestYm.slice(0, 4))}
              onClick={() => setYear((y) => y + 1)}>
              <ChevronRightIcon fontSize="small" />
            </IconButton>
          </Stack>

          {!data || data.filledCount === 0 ? (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center', py: 1 }}>
              {data ? `${year}年の記録はまだありません。支出や手取りを入れた月から集計します` : '集計中'}
            </Typography>
          ) : (
            <>
              <Stack direction="row" divider={<Divider orientation="vertical" flexItem />} alignItems="flex-end" sx={{ mt: 0.5 }}>
                {[
                  { label: '入った', text: `¥${fmt(data.income)}` },
                  { label: '出た', text: `¥${fmt(data.expense)}` },
                  { label: '残った', text: amt(data.balance), result: true },
                ].map(({ label, text, result }) => (
                  <Stack key={label} alignItems="center" sx={{ flex: result ? 1.3 : 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{label}</Typography>
                    <Typography noWrap sx={{
                      fontSize: result ? 18 : 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                      color: result ? tone(data.balance) : 'inherit',
                    }}>
                      {text}
                    </Typography>
                  </Stack>
                ))}
              </Stack>

              <Typography sx={{ textAlign: 'center', fontSize: 11, color: 'text.secondary', mt: 0.5 }}>
                記録のある {data.filledCount}ヶ月ぶんの集計・1ヶ月あたり 収入 ¥{fmt(data.avgIncome)} / 支出 ¥{fmt(data.avgExpense)}
              </Typography>

              <Divider sx={{ my: 1 }} />
              <Stack direction="row" sx={{ pb: 0.4, color: 'text.secondary' }}>
                <Box sx={{ width: 32 }} />
                {['入った', '出た', '残った'].map((x) => (
                  <Typography key={x} sx={{ ...CELL_SX, fontWeight: 700 }}>{x}</Typography>
                ))}
              </Stack>

              {data.months.map((m) => (
                <Box key={m.ym} sx={{ py: 0.4, borderTop: '1px solid var(--surface-line)' }}>
                  <Stack direction="row" alignItems="center">
                    <Typography sx={{ width: 32, fontSize: 11, color: 'text.secondary' }}>{m.month}月</Typography>
                    {m.empty ? (
                      <Typography sx={{ ...CELL_SX, color: 'text.disabled' }}>
                        {m.ym > latestYm ? 'これから' : '記録なし'}
                      </Typography>
                    ) : (
                      <>
                        <Typography sx={CELL_SX}>¥{fmt(m.income)}</Typography>
                        <Typography sx={CELL_SX}>¥{fmt(m.expense)}</Typography>
                        <Typography sx={{ ...CELL_SX, fontWeight: 700, color: tone(m.balance) }}>{amt(m.balance)}</Typography>
                      </>
                    )}
                  </Stack>

                  {/* 横棒。縦棒だと親の高さが要る（過去に棒が消えた） */}
                  {!m.empty && (
                    <Stack sx={{ mt: 0.3, ml: 4, gap: '2px' }}>
                      <Box sx={{ height: 4, borderRadius: 2, bgcolor: 'success.main', opacity: 0.5,
                        width: `${(m.income / peak) * 100}%` }} />
                      <Box sx={{ height: 4, borderRadius: 2, bgcolor: 'error.main', opacity: 0.5,
                        width: `${(Math.max(0, m.expense) / peak) * 100}%` }} />
                    </Stack>
                  )}
                </Box>
              ))}

              <Typography sx={{ fontSize: 11, color: 'text.secondary', mt: 0.75 }}>
                収入は手取り（実績があれば実績）＋賞与＋その他収入。支出はカード・現金＋カードを通さない固定費＋生活費の残り。まだ来ていない月は入れていません。
              </Typography>
            </>
          )}
        </CardContent>
      </Collapse>
    </Card>
  )
}
