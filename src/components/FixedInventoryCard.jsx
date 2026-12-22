import { Card, CardContent, Box, Typography, Stack, Chip, Collapse, Divider } from '@mui/material'
import CardHeaderBar from './CardHeaderBar'
import { fixedInventory } from '../utils/fixedInventory'
import { fixedAmountFor } from '../utils/fixedCost'
import { CARDS } from '../utils/ccStorage'
import { fmt } from '../utils/finance'
import { useAfterPaint } from '../utils/useAfterPaint'
import { useStickyState } from '../utils/useStickyState'

const NUM_SX = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }

/**
 * 固定費の棚卸し。
 *
 * 月額だと 500 円の積み重ねが軽く見える。年額に直して大きい順に並べ、
 * 「これは続けるのか」を判断できるようにする。値上げされた項目は上に出す。
 */
export default function FixedInventoryCard({ fromYm, rev }) {
  const [open, setOpen] = useStickyState('kk.inventoryOpen', false)

  // 全カード × 12 ヶ月ぶんの判定になるので、最初の描画のあとに回す
  const data = useAfterPaint(() => fixedInventory(fromYm), [fromYm, rev])

  if (!data || data.rows.length === 0) return null

  const ups = data.increases.length
  return (
    <Card sx={{ mb: 1.5 }}>
      {/* 値上げは畳んでいても見出しに件数を出す（気づかないと直せない） */}
      <CardHeaderBar title="固定費の棚卸し" open={open} onToggle={() => setOpen((v) => !v)}
        right={`${ups > 0 ? `値上げ ${ups}件・` : ''}年 ¥${fmt(data.annualTotal)}`} />
      <Collapse in={open} unmountOnExit>
        <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
          <Typography variant="caption" color="text.secondary">
            クレカタブの固定費・今後 12 ヶ月ぶん・月あたり ¥{fmt(data.monthlyAverage)}
          </Typography>

          {ups > 0 && (
            <Box sx={{ mt: 1, p: 1, borderRadius: 1, bgcolor: 'var(--tint-orange)' }}>
              <Typography variant="caption" fontWeight={700} sx={{ display: 'block' }}>
                この 3 ヶ月に値上げされた項目
              </Typography>
              {data.increases.map((c, i) => (
                <Typography key={`${c.id}-${i}`} variant="caption" sx={{ display: 'block' }}>
                  {c.name}: ¥{fmt(c.from)} → ¥{fmt(c.to)}
                </Typography>
              ))}
            </Box>
          )}

          <Box sx={{ mt: 1 }}>
            {data.rows.map((row, i) => (
              <Box key={`${row._cardId}-${row.id}`}>
                {i > 0 && <Divider />}
                <Stack direction="row" alignItems="center" gap={1} sx={{ py: 0.75 }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" alignItems="center" gap={0.75}>
                      <Typography fontSize={13} noWrap sx={{ minWidth: 0 }}>{row.name}</Typography>
                      <Chip label={CARDS[row._cardId]?.shortName ?? row._cardId} size="small"
                        sx={{ height: 18, fontSize: 11, flexShrink: 0, bgcolor: CARDS[row._cardId]?.color, color: '#fff' }} />
                    </Stack>
                    <Typography variant="caption" color="text.secondary">
                      ¥{fmt(fixedAmountFor(row, fromYm))} / {row._interval}
                    </Typography>
                  </Box>
                  <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                    <Typography fontSize={13} fontWeight={700} sx={NUM_SX}>年 ¥{fmt(row._annual)}</Typography>
                    <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>
                      全体の {Math.round((row._annual / data.annualTotal) * 100)}%
                    </Typography>
                  </Box>
                </Stack>
              </Box>
            ))}
          </Box>
        </CardContent>
      </Collapse>
    </Card>
  )
}
