import { useReducer, useState } from 'react'
import { Box, Button, Card, CardContent, Collapse, Stack, Typography } from '@mui/material'
import EditIcon from '@mui/icons-material/Edit'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { fmt } from '../utils/finance'
import {
  CARD_LIST, CHART_COLORS, LIVING_CATEGORIES, getBillingMonthsForRange, getRecentWeeks,
  loadLivingOverride, loadLivingUnit, loadVar, sumLiving, sumLivingByCategory,
} from '../utils/ccStorage'
import { cyclePeriodFor } from '../utils/cyclePeriod'
import { weeklyLivingSummary } from '../utils/livingSummary'
import { livingBudgetFor, livingSpentFor, livingWeeksFor } from '../utils/monthly'
import { useStickyState } from '../utils/useStickyState'
import CardHeaderBar from './CardHeaderBar'
import WeeklyBudgetDialog from './WeeklyBudgetDialog'

// 分類の並び（生活費・食費・日用品）に当てる色。CHART_COLORS の離れた色を使う
const CAT_COLORS = [CHART_COLORS[6], CHART_COLORS[4], CHART_COLORS[2]]

const TABS = ['今週', '週ごと', '請求月']
const NUM_SX = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', flexShrink: 0 }

function MiniBar({ pct }) {
  const fill = pct >= 100 ? 'error.main' : pct >= 80 ? 'warning.main' : 'success.main'
  return (
    <Box sx={{ height: 6, bgcolor: 'var(--surface-muted)', borderRadius: 3, overflow: 'hidden', flex: 1 }}>
      <Box sx={{ height: '100%', width: `${Math.max(0, Math.min(pct, 100))}%`, bgcolor: fill, borderRadius: 3, transition: 'width .3s' }} />
    </Box>
  )
}

/** 分類ごとの内訳。棒は合計に占める割合なので、多くても警告の色にはしない */
function CatBreakdown({ catMap, total }) {
  return (
    <Box sx={{ mt: 1 }}>
      {LIVING_CATEGORIES.map((cat, i) => {
        const amount = catMap[cat] ?? 0
        const pct = total > 0 ? Math.max(0, Math.min((amount / total) * 100, 100)) : 0
        return (
          <Stack key={cat} direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
            <Typography sx={{ fontSize: 11, color: 'text.secondary', width: 44, flexShrink: 0 }}>{cat}</Typography>
            <Box sx={{ height: 6, flex: 1, borderRadius: 3, bgcolor: 'var(--surface-muted)', overflow: 'hidden' }}>
              <Box sx={{ height: '100%', width: `${pct}%`, borderRadius: 3, bgcolor: CAT_COLORS[i] }} />
            </Box>
            <Typography sx={{ fontSize: 11, minWidth: 60, textAlign: 'right', ...NUM_SX }}>¥{fmt(amount)}</Typography>
          </Stack>
        )
      })}
    </Box>
  )
}

/** 残り（または超えた額）を大きく、根拠の「使用 ／ 予算」をその下に出す */
function Remaining({ period, used, budget, basis }) {
  const remain = budget - used
  return (
    <>
      <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{period}</Typography>
      <Stack direction="row" alignItems="baseline" gap={1}>
        <Typography sx={{ fontSize: 12 }}>{budget <= 0 ? '使った額' : remain >= 0 ? '残り' : '予算を超えた額'}</Typography>
        <Typography sx={{ fontSize: 22, fontWeight: 700, lineHeight: 1.4, ...NUM_SX,
          color: budget > 0 && remain < 0 ? 'error.main' : 'text.primary' }}>
          ¥{fmt(budget > 0 ? Math.abs(remain) : used)}
        </Typography>
      </Stack>
      {budget > 0 && (
        <>
          <Stack direction="row"><MiniBar pct={(used / budget) * 100} /></Stack>
          <Typography sx={{ mt: 0.5, fontSize: 11, color: 'text.secondary' }}>
            使用 ¥{fmt(used)} ／ 予算 ¥{fmt(budget)}{basis && `（${basis}）`}
          </Typography>
        </>
      )}
    </>
  )
}

function WeekHistory({ unit }) {
  const [openWeek, setOpenWeek] = useState(null)
  return getRecentWeeks(4).map((w) => {
    const list = CARD_LIST.flatMap((c) =>
      getBillingMonthsForRange(w.from, w.to, c.cutoffDay).flatMap((m) => loadVar(c.id, m)))
    const used = sumLiving(list, w.from, w.to)
    const isOpen = openWeek === w.from
    const over = unit > 0 && used > unit
    return (
      <Box key={w.from}>
        <Box component="button" type="button" aria-expanded={isOpen}
          onClick={() => setOpenWeek(isOpen ? null : w.from)}
          sx={{
            width: '100%', minHeight: 40, p: 0, border: 'none', bgcolor: 'transparent', color: 'inherit',
            fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer',
          }}>
          <ExpandMoreIcon sx={{ fontSize: 16, color: 'text.secondary', transform: isOpen ? 'none' : 'rotate(-90deg)' }} />
          <Typography component="span" sx={{ fontSize: 11, width: 76, textAlign: 'left', flexShrink: 0 }}>{w.label}</Typography>
          <MiniBar pct={unit > 0 ? (used / unit) * 100 : 0} />
          <Typography component="span" sx={{ fontSize: 12, minWidth: 60, textAlign: 'right', ...NUM_SX,
            color: over ? 'error.main' : 'inherit' }}>
            ¥{fmt(used)}
          </Typography>
        </Box>
        <Collapse in={isOpen} unmountOnExit>
          <Box sx={{ pl: 3, pb: 0.5 }}>
            <CatBreakdown catMap={sumLivingByCategory(list, w.from, w.to)} total={used} />
          </Box>
        </Collapse>
      </Box>
    )
  })
}

export default function LivingExpenseCard({ ym, onChanged }) {
  // 週予算は描くたびに保存先から読む（支出合計の側で直した値とずれないように）
  const [, redraw] = useReducer((n) => n + 1, 0)
  const [tab, setTab] = useStickyState('kk.livingTab', 0)
  const [editOpen, setEditOpen] = useState(false)

  const unit = loadLivingUnit()

  // 今週の集計はウィジェットと共有する（別々に書くと表示が食い違う）
  const week = weeklyLivingSummary()

  // 請求月の使用額は収支サマリーと同じ数え方にする。日付の範囲で数え直すと、
  // 締め日の違うカードのぶんだけ「生活費の残り」と食い違う
  const monthSpent  = livingSpentFor(ym)
  const monthList   = CARD_LIST.flatMap((c) => loadVar(c.id, ym))
  const monthBudget = livingBudgetFor(ym)
  const month       = Number(ym.slice(5))

  return (
    <>
      <Card sx={{ mb: 1.5 }}>
        <CardHeaderBar
          title="生活費"
          sx={{ py: 0 }}
          right={
            <Button color="inherit" onClick={() => setEditOpen(true)} aria-label="生活費の週予算を編集"
              endIcon={<EditIcon sx={{ fontSize: '14px !important' }} />}
              sx={{ minHeight: 40, px: 0.5, fontSize: 12, textDecoration: 'underline', ...NUM_SX }}>
              {unit > 0 ? `週予算 ¥${fmt(unit)}` : '週予算を決める'}
            </Button>
          }
        />
        <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
          <Stack direction="row" sx={{ bgcolor: 'var(--surface-muted)', borderRadius: 2, p: '3px', gap: '3px', mb: 1.5 }}>
            {TABS.map((label, i) => (
              <Button key={label} onClick={() => setTab(i)} disableRipple aria-pressed={tab === i} sx={{
                flex: 1, minHeight: 40, fontSize: 12, borderRadius: 1.5,
                fontWeight: tab === i ? 700 : 500,
                color: tab === i ? 'text.primary' : 'text.secondary',
                bgcolor: tab === i ? 'var(--bg-paper)' : 'transparent',
              }}>{label}</Button>
            ))}
          </Stack>

          {tab === 0 && (
            <Box>
              <Remaining period={`${week.label.replace(' 〜 ', '〜')} の利用分`} used={week.used} budget={unit} />
              <CatBreakdown catMap={sumLivingByCategory(week.list, week.from, week.to)} total={week.used} />
            </Box>
          )}

          {tab === 1 && <WeekHistory unit={unit} />}

          {tab === 2 && (
            <Box>
              <Remaining
                period={`${month}月の請求ぶん（${cyclePeriodFor(ym).label}）`}
                used={monthSpent} budget={monthBudget}
                basis={loadLivingOverride(ym) != null ? 'この月だけの予算' : `${livingWeeksFor(ym)}週 × ¥${fmt(unit)}`}
              />
              <CatBreakdown catMap={sumLivingByCategory(monthList)} total={monthSpent} />
            </Box>
          )}
        </CardContent>
      </Card>
      {editOpen && (
        <WeeklyBudgetDialog ym={ym} onClose={() => setEditOpen(false)} onSaved={() => { redraw(); onChanged?.() }} />
      )}
    </>
  )
}
