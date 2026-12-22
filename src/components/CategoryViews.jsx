import { useState, useMemo, useCallback, memo } from 'react'
import {
  Box, Card, CardContent, Typography, Stack, Divider,
  Dialog, DialogTitle, DialogContent, DialogActions, Button,
} from '@mui/material'
import CardHeaderBar from './CardHeaderBar'
import { ymLabel } from '../utils/date'
import { signedAmount } from '../utils/finance'
import { shares, spendTypeShares, sumBy, yen } from '../utils/expenseTotals'
import { toast } from '../utils/toast'
import {
  CARD_LIST, CARDS, CHART_COLORS, SPEND_TYPE_COLORS,
  fixedForYm, loadCategoryBudgets, loadVar, saveCategoryBudgets,
} from '../utils/ccStorage'
import { parseAmount } from '../utils/amount'
import AmountField from './AmountField'
import { ExpenseRow } from './CCExpenseViews'
import { useExpenseEditor } from './useExpenseEditor'

const colorAt = (i) => CHART_COLORS[i % CHART_COLORS.length]
const byCategory = (x) => x.category

const NAME_SX  = { fontSize: 12, minWidth: 0 }
const PCT_SX   = { fontSize: 11, color: 'text.secondary' }
const VALUE_SX = { fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }

const Dot = ({ color }) => (
  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
)

const Bar = ({ pct, color, height = 6 }) => (
  <Box sx={{ flex: 1, height, bgcolor: 'var(--surface-muted)', borderRadius: 2, overflow: 'hidden' }}>
    <Box sx={{ height: '100%', width: `${Math.min(Math.max(pct, 0), 100)}%`, bgcolor: color, borderRadius: 2 }} />
  </Box>
)

/** 返金のほうが多い項目は割合を持たない（円や棒では表せない）ので「返金超過」と書く */
const shareLabel = (pct) => (pct === null ? '返金超過' : `${pct}%`)

const summaryText = (rows) => rows.map((r) => `${r.label} ${yen(r.amount)}（${shareLabel(r.pct)}）`).join('、')

const DONUT_GAP = 0.025

/** 円の中央は差し引きの合計。円の配分は支出が残っている項目だけで作る */
function DonutChart({ rows, total, size = 160 }) {
  const data = rows.map((r, i) => ({ value: r.amount, color: colorAt(i) })).filter((d) => d.value > 0)
  const base = data.reduce((s, d) => s + d.value, 0)
  if (base === 0) return null

  const cx = size / 2, cy = size / 2
  const R  = size * 0.46
  const ri = size * 0.28
  const at = (r, a) => `${cx + r * Math.cos(a)} ${cy + r * Math.sin(a)}`

  const slices = data.map(({ value, color }, i) => {
    const before = data.slice(0, i).reduce((s, d) => s + d.value, 0)
    const full   = (value / base) * 2 * Math.PI
    const theta  = Math.max(full - DONUT_GAP, 0.001)
    const a1 = (before / base) * 2 * Math.PI - Math.PI / 2 + DONUT_GAP / 2
    const a2 = a1 + theta
    const large = theta > Math.PI ? 1 : 0
    return {
      color,
      path: `M${at(R, a1)} A${R} ${R} 0 ${large} 1 ${at(R, a2)} L${at(ri, a2)} A${ri} ${ri} 0 ${large} 0 ${at(ri, a1)} Z`,
    }
  })

  return (
    <Box sx={{ color: 'text.primary', flexShrink: 0, lineHeight: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
        aria-label={`カテゴリ別の割合。合計 ${yen(total)}。${summaryText(rows)}`}>
        {slices.map((s, i) => <path key={i} d={s.path} fill={s.color} />)}
        <text x={cx} y={cy - 6} textAnchor="middle" fontSize={11} fill="currentColor" opacity={0.7}>合計</text>
        <text x={cx} y={cy + 10} textAnchor="middle" fontSize={12} fontWeight="bold" fill="currentColor">
          {yen(total)}
        </text>
      </svg>
    </Box>
  )
}

function CategoryChartBase({ fixedList, varList }) {
  const { rows, total } = useMemo(() => {
    const sums = sumBy([...fixedList, ...varList], byCategory)
    return { rows: shares(sums), total: sums.reduce((s, r) => s + r.amount, 0) }
  }, [fixedList, varList])

  if (rows.length === 0) return null

  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar title="カテゴリ別グラフ" />
      <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 2 } }}>
        <Stack direction="row" alignItems="center" spacing={1.5}>
          <DonutChart rows={rows} total={total} size={128} />
          <Stack spacing={0.75} sx={{ flex: 1, minWidth: 0 }}>
            {rows.map(({ label, amount, pct }, i) => (
              <Stack key={label} spacing={0.4}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" gap={0.5}>
                  <Stack direction="row" alignItems="center" gap={0.5} sx={{ minWidth: 0 }}>
                    <Dot color={colorAt(i)} />
                    <Typography variant="caption" sx={{ ...NAME_SX, fontSize: 11 }} noWrap>{label}</Typography>
                  </Stack>
                  <Stack direction="row" alignItems="baseline" gap={0.5} sx={{ flexShrink: 0 }}>
                    <Typography variant="caption" sx={PCT_SX}>{shareLabel(pct)}</Typography>
                    <Typography variant="caption" sx={{ ...VALUE_SX, fontSize: 11 }}>{yen(amount)}</Typography>
                  </Stack>
                </Stack>
                <Stack direction="row"><Bar pct={pct ?? 0} color={colorAt(i)} /></Stack>
              </Stack>
            ))}
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  )
}

const shortDate = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : '')

const budgetColor = (pct) => {
  if (pct >= 90) return 'error.main'
  return pct >= 70 ? 'warning.main' : 'success.main'
}

/** カテゴリごとの、全部の支払い元を合わせた額 */
const householdTotals = (ym) => new Map(
  sumBy(CARD_LIST.flatMap((c) => [...fixedForYm(c.id, ym), ...loadVar(c.id, ym)]), byCategory)
    .map((r) => [r.label, r.amount]))

/**
 * カテゴリ 1 つの行。押すと内訳、右端で月間予算。
 * household は全部の支払い元の合計。行の額がカード 1 枚分のときだけ渡す
 */
function CategoryLine({ row, color, diff, budget, household, onOpen, onEditBudget }) {
  const { label, amount, pct } = row
  const used = budget ? Math.max(0, Math.round(((household ?? amount) / budget) * 100)) : 0
  return (
    <Box>
      <Stack direction="row" alignItems="center" gap={0.5}>
        <Box
          {...(onOpen ? { component: 'button', type: 'button', onClick: () => onOpen(label), 'aria-label': `${label}の内訳を見る ${yen(amount)}` } : {})}
          sx={{
            flex: 1, minWidth: 0, minHeight: 40, display: 'flex', alignItems: 'center', gap: 1, p: 0,
            border: 'none', bgcolor: 'transparent', color: 'inherit', font: 'inherit', textAlign: 'left',
            borderRadius: 1, ...(onOpen ? { cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } } : {}),
          }}
        >
          <Stack direction="row" alignItems="center" gap={0.75} sx={{ flex: 1, minWidth: 0 }}>
            <Dot color={color} />
            <Typography variant="caption" sx={NAME_SX} noWrap>{label}</Typography>
          </Stack>
          {!budget && !!diff && (
            <Typography variant="caption" sx={{ fontSize: 11, color: diff > 0 ? 'error.main' : 'success.main', fontWeight: 600, whiteSpace: 'nowrap' }}>
              {diff > 0 ? '+' : ''}{yen(diff)}
            </Typography>
          )}
          <Typography variant="caption" sx={PCT_SX}>{shareLabel(pct)}</Typography>
          <Typography variant="body2" fontWeight={600} sx={{ whiteSpace: 'nowrap', color: amount < 0 ? 'success.main' : 'inherit' }}>
            {yen(amount)}
          </Typography>
        </Box>
        <Button size="small" color="inherit" onClick={() => onEditBudget(label)}
          aria-label={`${label}の月間予算を設定`}
          sx={{ minWidth: 56, minHeight: 40, px: 0.5, fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap', flexShrink: 0 }}>
          {budget ? `予算 ${yen(budget)}` : '予算設定'}
        </Button>
      </Stack>
      {budget && (
        <Stack direction="row" alignItems="center" gap={1} sx={{ pb: 0.75 }}>
          <Bar pct={used} color={budgetColor(used)} height={5} />
          <Typography variant="caption" sx={{ ...PCT_SX, flexShrink: 0 }}>{household === undefined ? '' : '全カードで'}予算の{used}%</Typography>
        </Stack>
      )}
    </Box>
  )
}

function CategoryBreakdownBase({ fixedList, varList, cardId, ym, onUpdate, prevFixedList = [], prevVarList = [] }) {
  const [selectedCat, setSelectedCat] = useState(null)
  const [budgets, setBudgets] = useState(loadCategoryBudgets)
  const [budgetDlg, setBudgetDlg] = useState(null)

  const { rows, prevMap } = useMemo(() => ({
    rows: shares(sumBy([...fixedList, ...varList], byCategory)),
    prevMap: new Map(sumBy([...prevFixedList, ...prevVarList], byCategory).map((r) => [r.label, r.amount])),
  }), [fixedList, varList, prevFixedList, prevVarList])

  // 予算は家計全体で 1 つ。カード 1 枚の画面でもその 1 枚分とは比べず、
  // 家計タブと同じ割合を出す
  const household = cardId === 'all' || Object.keys(budgets).length === 0 ? null : householdTotals(ym)

  // 内訳の行。家計タブは全カードの合算なので、行ごとに _cardId を持っている
  const catItems = useMemo(() => {
    if (!selectedCat) return []
    const tag = (type) => (x) => ({
      ...x, _type: type, _cardId: x._cardId ?? cardId, _ym: ym,
      notes: [x._cardId && (CARDS[x._cardId]?.shortName ?? x._cardId), shortDate(x.date)],
    })
    return [...fixedList.map(tag('fixed')), ...varList.map(tag('var'))]
      .filter((x) => (x.category || '未分類') === selectedCat)
      .sort((a, b) => signedAmount(b) - signedAmount(a))
  }, [selectedCat, fixedList, varList, cardId, ym])

  const onChanged = useCallback(() => onUpdate?.(), [onUpdate])
  const { edit, remove, editor } = useExpenseEditor({
    onChanged,
    onSaved: ({ ym: savedYm, message }) => {
      onChanged()
      toast(savedYm === ym ? message : `${ymLabel(savedYm)}分に保存しました`)
    },
  })

  if (rows.length === 0) return null

  const hasPrev = prevMap.size > 0
  const interactive = !!cardId || [...fixedList, ...varList].some((x) => x._cardId)

  const storeBudgets = (next) => {
    if (saveCategoryBudgets(next)) setBudgets(next)
    setBudgetDlg(null)
  }
  const budgetValue = parseAmount(budgetDlg?.value)

  return (
    <>
      <Card sx={{ mb: 1.5 }}>
        <CardHeaderBar title="カテゴリ別集計" />
        <CardContent sx={{ px: 2, py: 1, '&:last-child': { pb: 1.5 } }}>
          <Stack divider={<Divider />}>
            {rows.map((row, i) => (
              <CategoryLine
                key={row.label}
                row={row}
                color={colorAt(i)}
                diff={hasPrev ? row.amount - (prevMap.get(row.label) ?? 0) : 0}
                budget={budgets[row.label]}
                household={household ? household.get(row.label) ?? 0 : undefined}
                onOpen={interactive ? setSelectedCat : undefined}
                onEditBudget={(cat) => setBudgetDlg({ cat, value: budgets[cat] ? String(budgets[cat]) : '' })}
              />
            ))}
          </Stack>
          {hasPrev && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: 11, mt: 0.5 }}>
              色の付いた ± は前の月との差です
            </Typography>
          )}
        </CardContent>
      </Card>

      {/* カテゴリ内訳。行の見た目と操作は他の一覧と同じ（タップで編集・左スワイプで削除） */}
      <Dialog open={!!selectedCat} onClose={() => setSelectedCat(null)} fullWidth maxWidth="sm">
        <DialogTitle sx={{ pb: 1, fontSize: 16 }}>{selectedCat}の内訳</DialogTitle>
        <DialogContent sx={{ px: 0, pt: 0 }}>
          {catItems.length === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ px: 3, py: 2 }}>
              この月の{selectedCat}の支出はなくなりました
            </Typography>
          )}
          {catItems.map((item) => (
            <ExpenseRow key={`${item._type}-${item._cardId}-${item.id}`}
              item={item} notes={item.notes} onEdit={edit} onDelete={(_id, target) => remove(target)} />
          ))}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSelectedCat(null)} sx={{ minHeight: 40 }}>閉じる</Button>
        </DialogActions>
      </Dialog>

      {editor}

      <Dialog open={!!budgetDlg} onClose={() => setBudgetDlg(null)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ pb: 1, fontSize: 15 }}>{budgetDlg?.cat} の月間予算</DialogTitle>
        <DialogContent sx={{ pt: '8px !important' }}>
          <AmountField
            value={budgetDlg?.value ?? ''}
            onChange={v => setBudgetDlg(d => ({ ...d, value: v }))}
            label="月間予算（円）"
            autoFocus
          />
        </DialogContent>
        <DialogActions>
          {budgets[budgetDlg?.cat] && (
            <Button color="error" size="small" sx={{ minHeight: 40, mr: 'auto' }}
              onClick={() => storeBudgets(Object.fromEntries(Object.entries(budgets).filter(([cat]) => cat !== budgetDlg.cat)))}>
              予算をなくす
            </Button>
          )}
          <Button onClick={() => setBudgetDlg(null)} size="small" color="inherit" sx={{ minHeight: 40 }}>キャンセル</Button>
          <Button variant="contained" size="small" disabled={budgetValue <= 0} sx={{ minHeight: 40 }}
            onClick={() => storeBudgets({ ...budgets, [budgetDlg.cat]: budgetValue })}>
            保存
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}

// 消費分類は変動費のみが対象（固定費は分類を持たない）。
function SpendTypeChartBase({ varList }) {
  const rows = useMemo(() => spendTypeShares(varList), [varList])

  if (rows.every((r) => r.amount <= 0)) return null

  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar title="消費分類" />
      <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 2 } }}>
        {/* 積み上げバー */}
        <Box role="img" aria-label={`消費分類の割合。${summaryText(rows)}`}
          sx={{ height: 12, borderRadius: 2, overflow: 'hidden', display: 'flex', mb: 1.5 }}>
          {rows.filter((r) => r.pct > 0).map((r) => (
            <Box key={r.label} sx={{ flex: r.amount, bgcolor: SPEND_TYPE_COLORS[r.label], height: '100%' }} />
          ))}
        </Box>
        {/* 凡例 */}
        <Stack spacing={0.75}>
          {rows.map(({ label, amount, pct }) => (
            <Stack key={label} spacing={0.3}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Stack direction="row" alignItems="center" gap={0.75}>
                  <Dot color={SPEND_TYPE_COLORS[label]} />
                  <Typography variant="caption" sx={NAME_SX}>{label}</Typography>
                </Stack>
                <Stack direction="row" alignItems="baseline" gap={0.5}>
                  <Typography variant="caption" sx={PCT_SX}>{shareLabel(pct)}</Typography>
                  <Typography variant="caption" sx={VALUE_SX}>{yen(amount)}</Typography>
                </Stack>
              </Stack>
              <Stack direction="row"><Bar pct={pct ?? 0} color={SPEND_TYPE_COLORS[label]} height={5} /></Stack>
            </Stack>
          ))}
        </Stack>
      </CardContent>
    </Card>
  )
}

// props（fixedList/varList など）の参照が変わらなければ再レンダーをスキップ。
// 親（Kakeibo / CreditCard）で配列を useMemo 化しているため memo が有効に働く。
export const CategoryChart = memo(CategoryChartBase)
export const CategoryBreakdown = memo(CategoryBreakdownBase)
export const SpendTypeChart = memo(SpendTypeChartBase)
