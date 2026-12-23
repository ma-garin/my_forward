import { Box, Card, CardContent, Stack, Typography } from '@mui/material'
import AmountField from './AmountField'
import { primaryCard } from '../utils/ccStorage'
import { cycleDatesForYm, cycleLabel, cutoffLabel, paymentLabel } from '../utils/billingCycle'
import { yen } from '../utils/expenseTotals'
import { currentBillingYm, fmt } from '../utils/finance'
import { dailyAllowance, forecastCycle } from '../utils/forecast'
import { livingBudgetFor, livingSpentFor } from '../utils/monthly'

// 地がカードの色（ライト/ダークで変わらない濃い色）なので、上に乗る文字と
// 状態の色も固定でよい
const WARN = '#ef9a9a'
const OK = '#a5d6a7'
const SUB_SX = { fontSize: 11, lineHeight: 1.5, opacity: 0.8 }
const PANEL_SX = { mt: 1, py: 0.75, px: 1, borderRadius: 1, bgcolor: 'rgba(255,255,255,.1)' }

// 欄の地はカードの色を少し明るくしたもの。薄い白では「¥」も「設定なし」も読めない
const LIMIT_SX = {
  mt: 0.5,
  '& .MuiInputBase-root': { height: 40, bgcolor: 'rgba(255,255,255,.1)' },
  '& .MuiInputAdornment-root .MuiTypography-root': { color: '#fff' },
  '& .MuiInputBase-input::placeholder': { opacity: 1 },
}

const barColor = (pct) => (pct >= 90 ? WARN : pct >= 70 ? '#ffe082' : 'rgba(255,255,255,.6)')

function Figure({ label, value, big = false, color, align = 'flex-start' }) {
  return (
    <Stack alignItems={align} sx={{ minWidth: 0 }}>
      <Typography sx={SUB_SX}>{label}</Typography>
      <Typography sx={{ fontSize: big ? 28 : 15, fontWeight: 700, lineHeight: 1.3, color, fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </Typography>
    </Stack>
  )
}

/** 数字と、その根拠を 1 行で添えた帯 */
function Panel({ label, value, warn, basis }) {
  return (
    <Box sx={PANEL_SX}>
      <Stack direction="row" alignItems="baseline" justifyContent="space-between" gap={1}>
        <Typography sx={{ fontSize: 12 }}>{label}</Typography>
        <Typography sx={{ fontSize: 16, fontWeight: 700, color: warn ? WARN : 'inherit', fontVariantNumeric: 'tabular-nums' }}>
          {value}
        </Typography>
      </Stack>
      <Typography sx={SUB_SX}>{basis}</Typography>
    </Box>
  )
}

/** 生活費は家計の締め日まで。見ているカードの締め日と違うときは、そうと分かるように書く */
function untilLabel(basis, card) {
  if (basis === 'limit') return card.noBilling ? '月末' : '締め日'
  return card.id === primaryCard()?.id ? '締め日' : '家計の締め日'
}

/** 何を何日で割ったか。生活費は家計全体の予算なので、そう書く */
function allowanceBasis({ basis, remaining, remainingDays, over }, card) {
  const what = basis === 'limit' ? '上限までの残額' : '生活費予算の残額（全支払い元）'
  const until = untilLabel(basis, card)
  const days = remainingDays > 0 ? `${until}まで残り${remainingDays}日` : `今日が${until}`
  return over
    ? `${basis === 'limit' ? '上限' : '生活費予算'}を ¥${fmt(-remaining)} 超過しています（${days}）`
    : `${what} ¥${fmt(remaining)}${remainingDays > 0 ? ` ÷ ${days}` : `（${days}）`}`
}

function forecastBasis({ typicalVar }, { fixedTotal, varTotal }) {
  const fixed = `固定 ¥${fmt(fixedTotal)}`
  if (typicalVar == null) return `${fixed} + 現在までの変動費 ${yen(varTotal)}（過去の記録なし）`
  return varTotal >= typicalVar
    ? `${fixed} + 変動費 ${yen(varTotal)}（過去3ヶ月の水準 ${yen(typicalVar)} を超過）`
    : `${fixed} + 変動費 ${yen(typicalVar)}（過去3ヶ月の水準。現在 ${yen(varTotal)}）`
}

/**
 * 選んでいるカードの使用額。上限・残り・1 日あたりの利用可能額・締め日の見込み。
 *
 * @param {object} cycle readCardCycle の結果
 * @param {(raw: string) => void} onLimitChange
 */
export default function CardSummaryCard({ card, ym, cycle, onLimitChange }) {
  const { fixedTotal, varTotal, livingTotal, total, pastVarTotals } = cycle
  const limit = parseFloat(cycle.limit) || 0
  const left = limit - total
  const pct = limit > 0 ? Math.min(Math.max(total / limit * 100, 0), 100) : 0
  const { cutoffDate, payDate } = cycleDatesForYm(card, ym)
  const fc = forecastCycle({ card, ym, varTotal, fixedTotal, pastVarTotals, limit })
  const household = primaryCard()
  // 生活費は家計の区切りで数える。見ているカードの請求月とは 1 つずれることがある
  const livingYm = currentBillingYm(household?.cutoffDay ?? 0)
  const allowance = dailyAllowance({
    card, ym, varTotal, fixedTotal, limit,
    living: { card: household, budget: livingBudgetFor(livingYm), spent: livingSpentFor(livingYm) },
  })

  return (
    <Card sx={{ mb: 1.5, bgcolor: card.color, color: '#fff' }}>
      <CardContent sx={{ px: 2.5, py: 2, '&:last-child': { pb: 2 } }}>
        <Typography noWrap sx={SUB_SX}>{card.name}</Typography>

        {/* 桁の多い額や大きい文字では 1 行に入らない。重ねずに、上限と残りを次の行へ送る */}
        <Stack direction="row" flexWrap="wrap" useFlexGap justifyContent="space-between" alignItems="flex-end" columnGap={2}>
          <Figure label="使用額" value={yen(total)} big color={limit > 0 && left < 0 ? WARN : undefined} />
          {limit > 0 && (
            <Stack direction="row" columnGap={2} sx={{ ml: 'auto' }}>
              <Figure label="上限" value={`¥${fmt(limit)}`} align="flex-end" />
              <Figure label={left < 0 ? '超過' : '残額'} value={`¥${fmt(Math.abs(left))}`}
                color={left < 0 ? WARN : OK} align="flex-end" />
            </Stack>
          )}
        </Stack>

        {limit > 0 && (
          <Box sx={{ mt: 1 }}>
            <Box sx={{ height: 6, bgcolor: 'rgba(255,255,255,.2)', borderRadius: 3, overflow: 'hidden' }}>
              <Box sx={{ height: '100%', width: `${pct}%`, bgcolor: barColor(pct), borderRadius: 3, transition: 'width .4s ease' }} />
            </Box>
            <Typography sx={{ ...SUB_SX, mt: 0.25 }}>{Math.round(total / limit * 100)}% 使用</Typography>
          </Box>
        )}

        {allowance && (
          <Panel
            label={allowance.basis === 'limit' ? '1日あたりの利用可能額' : '1日あたりの生活費の目安'}
            value={`¥${fmt(allowance.perDay)}`} warn={allowance.over}
            basis={allowanceBasis(allowance, card)}
          />
        )}

        {/* 残りの額だけだと、使いすぎているのか、いつもどおりなのかが分からない */}
        {fc && (
          <Panel
            label={card.noBilling ? '月末の見込み' : '締め日の見込み'}
            value={yen(fc.forecast)} warn={fc.overBy > 0}
            basis={`${forecastBasis(fc, cycle)}${fc.overBy > 0 ? `。上限を ¥${fmt(fc.overBy)} 超過する見込み` : ''}`}
          />
        )}

        <Stack direction="row" flexWrap="wrap" useFlexGap columnGap={2} sx={{ mt: 1 }}>
          <Typography sx={SUB_SX}>固定 ¥{fmt(fixedTotal)}</Typography>
          <Typography sx={SUB_SX}>生活費 {yen(livingTotal)}</Typography>
          <Typography sx={SUB_SX}>その他 {yen(varTotal - livingTotal)}</Typography>
        </Stack>

        {/* 現金など請求サイクルを持たないものに締め日・支払日は無い */}
        {!card.noBilling && (
          <Stack direction="row" flexWrap="wrap" useFlexGap columnGap={1.5} sx={{ mt: 0.5 }}>
            <Typography sx={SUB_SX}>{cutoffLabel(card)} {paymentLabel(card)}</Typography>
            <Typography sx={SUB_SX}>{cycleLabel('締め日', cutoffDate)}</Typography>
            <Typography sx={SUB_SX}>{cycleLabel('支払日', payDate)}</Typography>
          </Stack>
        )}

        <Box sx={{ mt: 1.5 }}>
          <Typography sx={SUB_SX}>月間上限</Typography>
          <AmountField dark allowZero value={cycle.limit} onChange={onLimitChange} placeholder="設定なし"
            inputSx={LIMIT_SX} />
        </Box>
      </CardContent>
    </Card>
  )
}
