import { useCallback, useMemo, useState } from 'react'
import { Box, Button, Card, CardContent, IconButton, Stack, Typography } from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import CardHeaderBar from '../components/CardHeaderBar'
import { ExpenseGroupHeader, ExpenseRow } from '../components/CCExpenseViews'
import MonthNav from '../components/MonthNav'
import SearchScreen from '../components/SearchScreen'
import { useExpenseEditor } from '../components/useExpenseEditor'
import { isCardVisible } from '../utils/cardVisibility'
import { CARDS, CARD_LIST, CHART_COLORS, byDate, fixedForYm, loadVar } from '../utils/ccStorage'
import { addMonth, ymLabel, ymOfDate, ymStr } from '../utils/date'
import { shares, sumBy, yen } from '../utils/expenseTotals'
import { signedAmount } from '../utils/finance'
import { useReload } from '../utils/reload'
import { toast } from '../utils/toast'
import { leaveScreen } from '../utils/useAndroidBack'
import { useStickyState } from '../utils/useStickyState'

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

const lastDayOf = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

/** 固定費の支払日。31 日払いは、短い月では月末に置く */
const fixedDate = (ym, day) => {
  const d = parseInt(day, 10)
  return d >= 1 ? `${ym}-${String(Math.min(d, lastDayOf(ym))).padStart(2, '0')}` : ''
}

/** 日付の無い行は月の頭にまとめる。何が無いのかは見出しで分かるようにする */
function groupLabel({ date, _type }) {
  if (!date) return _type === 'fixed' ? '支払日未設定' : '日付未設定'
  const [y, m, d] = date.split('-').map(Number)
  return `${m}/${d}（${WEEKDAYS[new Date(y, m - 1, d).getDay()]}）`
}

/** この画面で何月に出る支出か。請求月ではなく、使った日の月 */
const shownYm = ({ date }, billingYm) => (date ? date.slice(0, 7) : billingYm)

/**
 * 暦の 1 か月に使ったものを、全部の支払い元から集める（日付の古い順）。
 * 変動費は請求月ごとに入っているので、締め日で前後にずれたぶんも見にいく。
 */
function loadRows(ym) {
  const rows = CARD_LIST.flatMap(({ id: _cardId, shortName }) => {
    const variable = [addMonth(ym, -1), ym, addMonth(ym, 1)].flatMap((_ym) =>
      loadVar(_cardId, _ym)
        .filter((x) => shownYm(x, _ym) === ym)
        .map((x) => ({ ...x, _type: 'var', _cardId, _ym, notes: [shortName] })))
    const fixed = fixedForYm(_cardId, ym)
      .map((x) => ({ ...x, date: fixedDate(ym, x.day), _type: 'fixed', _cardId, _ym: ym, notes: [shortName] }))
    return [...variable, ...fixed]
  })
  return rows.sort(byDate)
}

const sum = (rows) => rows.reduce((s, x) => s + signedAmount(x), 0)

/** 日付ごとにまとめ、行に月の頭からの累計を付ける */
function groupRows(rows) {
  const groups = new Map()
  let running = 0
  rows.forEach((row) => {
    const value = signedAmount(row)
    running += value
    const label = groupLabel(row)
    const group = groups.get(label) ?? { label, items: [], total: 0 }
    group.items.push({ ...row, sub: `累計 ${yen(running)}` })
    group.total += value
    groups.set(label, group)
  })
  return [...groups.values()]
}

function SummaryBars({ title, rows }) {
  return (
    <Box>
      <Typography variant="caption" fontWeight={700} color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
        {title}
      </Typography>
      <Stack spacing={0.75}>
        {shares(rows).map(({ label, amount, pct }, i) => {
          const color = CHART_COLORS[i % CHART_COLORS.length]
          return (
            <Box key={label}>
              <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0 }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
                  <Typography variant="caption" sx={{ fontSize: 12 }} noWrap>{label}</Typography>
                </Stack>
                <Stack direction="row" alignItems="baseline" gap={0.75} sx={{ flexShrink: 0 }}>
                  <Typography variant="caption" sx={{ fontSize: 11, color: 'text.secondary' }}>
                    {pct === null ? '返金超過' : `${pct}%`}
                  </Typography>
                  <Typography variant="caption" sx={{ fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: amount < 0 ? 'success.main' : 'inherit' }}>
                    {yen(amount)}
                  </Typography>
                </Stack>
              </Stack>
              <Box sx={{ height: 7, bgcolor: 'var(--surface-muted)', borderRadius: 4, overflow: 'hidden', mt: 0.25 }}>
                <Box sx={{ height: '100%', width: `${pct ?? 0}%`, bgcolor: color, borderRadius: 4 }} />
              </Box>
            </Box>
          )
        })}
      </Stack>
    </Box>
  )
}

const cardName = (x) => CARDS[x._cardId]?.name ?? x._cardId

/**
 * 支出一覧。全部の支払い元の固定費と変動費を、使った日の順に並べる。
 *
 * 月は暦の月（クレカ・家計タブは請求月）。同じ「12月」でも中身が違うので、
 * 月の下にどの期間かを必ず出す。
 */
export default function Cashflow() {
  const [ym, setYm] = useStickyState('cf.ym', () => ymOfDate())
  // 行は state に写さない。写すと、月を移ってから「元に戻す」を押したときに、
  // 見出しは今の月のまま、消した月の中身が並ぶ
  const [rev, refresh] = useReload()
  const { rows, groups } = useMemo(() => {
    const loaded = loadRows(ym)
    return { rows: loaded, groups: groupRows(loaded), rev }
  }, [ym, rev])
  const [searchOpen, setSearchOpen] = useState(false)
  const [year, month] = ym.split('-').map(Number)

  const { edit, remove, editor } = useExpenseEditor({
    onChanged: refresh,
    onSaved: ({ item, ym: billingYm, type, message }) => {
      refresh()
      const movedTo = type === 'var' ? shownYm(item, billingYm) : ym
      if (movedTo === ym) { toast(message); return }
      const show = () => {
        setYm(movedTo)
        // 検索を開いていると、下の一覧が動いても見えない
        leaveScreen('searchOpen')
      }
      toast(`${ymLabel(movedTo)}の一覧に入れました`, { action: { label: '見る', onClick: show } })
    },
  })
  const removeRow = useCallback((_id, target) => remove(target), [remove])

  const closeSearch = useCallback(() => setSearchOpen(false), [])

  const total  = sum(rows)
  const split  = shares([
    { label: '固定費', amount: sum(rows.filter((x) => x._type === 'fixed')) },
    { label: '変動費', amount: sum(rows.filter((x) => x._type === 'var')) },
  ])

  return (
    <Box sx={{ p: 2 }}>
      <Stack direction="row" alignItems="flex-start">
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <MonthNav
            year={year} month={month} currentYm={ymOfDate()}
            caption={`${month}/1〜${month}/${lastDayOf(ym)} に使ったもの`}
            onStep={(n) => setYm(addMonth(ym, n))}
            onJump={(y, m) => setYm(ymStr(y, m))}
          />
        </Box>
        {/* 検索は月に紐づかない（全期間を横断する）ので月ナビの外に置く */}
        <IconButton aria-label="支出を検索" onClick={() => setSearchOpen(true)} sx={{ width: 40, height: 40 }}>
          <SearchIcon />
        </IconButton>
      </Stack>

      {isCardVisible('cf.total') && (
        <Box sx={{ bgcolor: 'var(--surface-header)', color: '#fff', borderRadius: 2, px: 2, py: 1.25, mb: 1.5 }}>
          <Typography variant="caption" sx={{ opacity: 0.8 }}>月合計（返金は差し引き・振替は含めません）</Typography>
          <Typography variant="h6" fontWeight={700}>{yen(total)}</Typography>
          <Typography variant="caption" sx={{ display: 'block', mt: 0.35, opacity: 0.85 }}>
            {split.map((r) => `${r.label} ${yen(r.amount)}${r.pct === null ? '' : `（${r.pct}%）`}`).join(' / ')}
          </Typography>
        </Box>
      )}

      {rows.length === 0 && (
        <Stack alignItems="center" spacing={1} sx={{ py: 3, textAlign: 'center' }}>
          <Typography variant="body2" color="text.secondary">
            {month}月に使った記録はまだありません。支出はクレカタブの「＋」から追加できます
          </Typography>
          <Button onClick={() => setYm(addMonth(ym, -1))} sx={{ minHeight: 40 }}>前の月を見る</Button>
        </Stack>
      )}

      {rows.length > 0 && isCardVisible('cf.list') && (
        <Card>
          <CardHeaderBar title={`支出明細（${rows.length}件）`} />
          {groups.map(({ label, items, total: groupTotal }) => (
            <Box key={label}>
              <ExpenseGroupHeader label={label} total={groupTotal} />
              {items.map((item) => (
                <ExpenseRow key={`${item._type}-${item._cardId}-${item.id}`}
                  item={item} sub={item.sub} notes={item.notes} onEdit={edit} onDelete={removeRow} />
              ))}
            </Box>
          ))}
        </Card>
      )}

      {rows.length > 0 && isCardVisible('cf.summary') && (
        <Card sx={{ mt: 1.5 }}>
          <CardHeaderBar title="集計" />
          <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
            <Stack spacing={2}>
              <SummaryBars title="カテゴリ別" rows={sumBy(rows, (x) => x.category)} />
              <SummaryBars title="支払い元別" rows={sumBy(rows, cardName)} />
            </Stack>
          </CardContent>
        </Card>
      )}

      {editor}
      {searchOpen && <SearchScreen onClose={closeSearch} onChanged={refresh} />}
    </Box>
  )
}
