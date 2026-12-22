import { useState, useCallback, useEffect, useMemo } from 'react'
import {
  Box, Card, CardContent, Typography, Stack, Chip, Divider,
  IconButton, Button, TextField, Dialog, DialogTitle, DialogContent,
  DialogActions, Select, MenuItem, FormControl, InputLabel,
  Fab, Snackbar, Alert, Collapse, InputBase, Menu,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import DeleteIcon from '@mui/icons-material/Delete'
import EditIcon from '@mui/icons-material/Edit'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import SettingsIcon from '@mui/icons-material/Settings'
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp'
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import SwapVertIcon from '@mui/icons-material/SwapVert'
import SearchIcon from '@mui/icons-material/Search'
import CloseIcon from '@mui/icons-material/Close'
import { loadCategories, saveCategories, fmt, ymStr, newId, isActiveForYm, addMonth, currentBillingYm, signedAmount } from '../utils/finance'
import {
  CARDS, CATEGORY_COLORS, SPEND_TYPES, SPEND_TYPE_COLORS,
  sumLiving,
  loadFixed, saveFixed, loadVar, saveVar,
  CARD_LIST, billingYmForCard, upsertFixedItem, upsertVarItem,
  loadLimit, saveLimit, loadBilled, saveBilled,
} from '../utils/ccStorage'
import AmountField from '../components/AmountField'
import AddExpenseScreen from '../components/AddExpenseScreen'
import CategoryDialog from '../components/CategoryDialog'
import FixedExpenseTable from '../components/FixedExpenseTable'
import YearlySummary from '../components/YearlySummary'
import ExpenseDialog from '../components/ExpenseDialog'
import CardChips from '../components/CardChips'
import { VarExpenseTable, DailyBarChart, ExpenseRow, ExpenseGroupHeader } from '../components/CCExpenseViews'
import { CategoryChart, CategoryBreakdown, SpendTypeChart } from '../components/CategoryViews'
import LivingExpenseCard from '../components/LivingExpenseCard'
import CombinedSummary from '../components/CombinedSummary'
import BudgetBreakdown from '../components/BudgetBreakdown'
import MonthNav from '../components/MonthNav'
import InboxCard from '../components/InboxCard'
import { forecastCycle } from '../utils/forecast'
import { useInbox } from '../utils/useInbox'
import { onQuickAdd, takePendingQuickAdd } from '../utils/quickAdd'
import { cycleDatesForYm, cycleLabel, cutoffLabel, paymentLabel } from '../utils/billingCycle'
import StatementReconcile from '../components/StatementReconcile'
import { isCardVisible, visibleCardList } from '../utils/cardVisibility'
import { findDuplicate, duplicateMessage } from '../utils/duplicates'
import { detectSubscriptions, dismissSubscription } from '../utils/subscriptions'

// 変動費リストの並び順。表示の好みだけで集計には影響しないため、
// bumpDataVersion は呼ばない（他タブを作り直す必要がない）。
const VAR_SORT_KEY     = 'cc_var_sort'
const VAR_SORT_KEY_OLD = 'cc_var_sort_desc' // 旧形式（'1'=新しい順）

const VAR_SORTS = [
  { value: 'date_asc',    label: '古い順' },
  { value: 'date_desc',   label: '新しい順' },
  { value: 'amount_desc', label: '高い順' },
  { value: 'amount_asc',  label: '安い順' },
]
const VAR_SORT_VALUES = VAR_SORTS.map((s) => s.value)

function loadVarSort() {
  try {
    const saved = localStorage.getItem(VAR_SORT_KEY)
    if (VAR_SORT_VALUES.includes(saved)) return saved
    // 日付の昇順/降順しかなかった頃の値を引き継ぐ
    return localStorage.getItem(VAR_SORT_KEY_OLD) === '1' ? 'date_desc' : 'date_asc'
  } catch {
    return 'date_asc'
  }
}

function saveVarSort(sort) {
  try {
    localStorage.setItem(VAR_SORT_KEY, sort)
  } catch {
    // 表示の好みなので、保存に失敗しても並べ替え自体は続行する
  }
}

// 支払先・項目名・カテゴリのどれかに含まれていれば残す
function matchesQuery(item, q) {
  if (!q) return true
  const needle = q.trim().toLowerCase()
  if (!needle) return true
  return [item.payee, item.name, item.category]
    .some((v) => (v ?? '').toLowerCase().includes(needle))
}

// ─── メインコンポーネント ─────────────────────────

// 既定の表示月。判定は finance.currentBillingYm が持っているので、ここでは
// 呼ぶだけにする（同じ「今どの請求月か」を 2 箇所で計算しない）。
// 締め日はカードごとに違う。JCB（15 日締め）の判定を全カードに使っていたため、
// 11/3 に VISA（月末締め）を開くと 10 月が出ていた
function defaultBillingMonth(cardId) {
  const [year, month] = currentBillingYm(CARDS[cardId]?.cutoffDay ?? 0).split('-').map(Number)
  return { year, month }
}

export default function CreditCard() {
  const [cardId,  setCardId]  = useState(() => visibleCardList()[0]?.id ?? 'jcb')
  const [year,    setYear]    = useState(() => defaultBillingMonth(cardId).year)
  const [month,   setMonth]   = useState(() => defaultBillingMonth(cardId).month)

  const card = CARDS[cardId]
  const ym   = ymStr(year, month)

  const [fixedList,    setFixedList]    = useState(() => loadFixed(cardId))
  const [varList,      setVarList]      = useState(() => loadVar(cardId, ym))
  const [billedIds,    setBilledIds]    = useState(() => loadBilled(cardId, ym))
  const [deleteDlg,    setDeleteDlg]    = useState(null) // { type:'fixed'|'var', id, name }
  const [categories,   setCategories]   = useState(loadCategories)

  // カード利用通知から作った下書き。承認すると変動費に入るので、
  // 画面の一覧も読み直す
  const { drafts: inboxDrafts, accept: acceptInbox, dismiss: dismissDraft } = useInbox()
  const acceptDraft = useCallback((id, overrides) => {
    const res = acceptInbox(id, overrides)
    if (res && res.cardId === cardId && res.ym === ym) setVarList(loadVar(cardId, ym))
  }, [acceptInbox, cardId, ym])
  const [dlg,          setDlg]          = useState(null)
  const [catDlgOpen,   setCatDlgOpen]   = useState(false)
  const [limitInputs,  setLimitInputs]  = useState(() => Object.fromEntries(CARD_LIST.map((c) => [c.id, loadLimit(c.id)])))
  const [snack,        setSnack]        = useState({ open: false, severity: 'success', message: '' })
  const [fixedOpen,    setFixedOpen]    = useState(false)
  const [varOpen,      setVarOpen]      = useState(false)
  const [varSort,      setVarSort]      = useState(loadVarSort)
  const [sortMenuAt,   setSortMenuAt]   = useState(null)
  const [searchOpen,   setSearchOpen]   = useState(false)
  const [query,        setQuery]        = useState('')

  // 見出しの折りたたみと同じ場所に置くので、開閉に伝播させない
  const openSortMenu = useCallback((e) => {
    e.stopPropagation()
    setSortMenuAt(e.currentTarget)
  }, [])
  const pickSort = useCallback((value) => {
    saveVarSort(value)
    setVarSort(value)
    setSortMenuAt(null)
  }, [])
  const toggleSearch = useCallback((e) => {
    e.stopPropagation()
    setSearchOpen((prev) => {
      if (prev) setQuery('') // 閉じたら絞り込みも解除する
      return !prev
    })
  }, [])
  const [addOpen,      setAddOpen]      = useState(false)
  // ショートカット・共有シートから開くときの下書き。FAB から開くときは null
  const [addPrefill,   setAddPrefill]   = useState(null)

  // アプリの外（ホーム画面のショートカット / 共有シート）からの要求で開く。
  // 起動直後は購読より先に要求が届くことがあるので、購読した直後にも取りに行く。
  useEffect(() => {
    const openFromRequest = () => {
      const p = takePendingQuickAdd()
      if (!p) return
      setAddPrefill(p)
      setAddOpen(true)
    }
    const off = onQuickAdd(openFromRequest)
    openFromRequest()
    return off
  }, [])

  const notify = (severity, message) => setSnack({ open: true, severity, message })

  const todayStr = new Date().toISOString().slice(0, 10)

  // 前のカードの「今の請求月」を見ていたなら、切り替え先の今の請求月へ移る。
  // 自分で別の月へ動かしていたなら、その月のまま見比べられるようにする
  const switchCard = (id) => {
    const prev = defaultBillingMonth(cardId)
    const next = ymStr(prev.year, prev.month) === ym ? defaultBillingMonth(id) : { year, month }
    const nextYm = ymStr(next.year, next.month)
    setCardId(id)
    setYear(next.year)
    setMonth(next.month)
    setFixedList(loadFixed(id))
    setVarList(loadVar(id, nextYm))
    setBilledIds(loadBilled(id, nextYm))
  }

  const goToMonth = useCallback((y, m) => {
    const newYm = ymStr(y, m)
    setYear(y)
    setMonth(m)
    setVarList(loadVar(cardId, newYm))
    setBilledIds(loadBilled(cardId, newYm))
  }, [cardId])

  const changeMonth = useCallback((delta) => {
    let y = year, m = month + delta
    if (m > 12) { y++; m = 1 }
    if (m < 1)  { y--; m = 12 }
    goToMonth(y, m)
  }, [year, month, goToMonth])

  const toggleBilled = useCallback((itemId) => {
    const next = billedIds.includes(itemId)
      ? billedIds.filter(id => id !== itemId)
      : [...billedIds, itemId]
    setBilledIds(next)
    saveBilled(cardId, ym, next)
  }, [billedIds, cardId, ym])

  // 固定費・変動費 CRUD
  // 保存先の移し替え（カード変更・請求月の再計算）は ccStorage の
  // upsertFixedItem / upsertVarItem に集約し、ここでは画面の state 更新と通知だけを持つ。
  const cardName = (id) => CARDS[id]?.shortName ?? id

  const saveFixedItem = (item, target) => {
    const next = upsertFixedItem({ item, fromCard: cardId, toCard: target })
    if (target === cardId) setFixedList(next)
    else setFixedList(prev => prev.filter(x => x.id !== item.id))
  }

  const addFixed = ({ cardId: target = cardId, ...data }) => {
    try {
      saveFixedItem({ id: newId(), ...data }, target)
      notify('success', target === cardId ? '固定費を保存しました' : `固定費を ${cardName(target)} に保存しました`)
    } catch { notify('error', '固定費の保存に失敗しました') }
  }

  const editFixed = ({ cardId: target = cardId, ...data }) => {
    try {
      const current = fixedList.find(x => x.id === dlg.initial.id)
      saveFixedItem({ ...current, ...data }, target)
      notify('success', target === cardId ? '固定費を更新しました' : `固定費を ${cardName(target)} に移動しました`)
    } catch { notify('error', '固定費の更新に失敗しました') }
  }

  const deleteFixed = useCallback((id) => {
    const item = fixedList.find(x => x.id === id)
    setDeleteDlg({ type: 'fixed', id, name: item?.name ?? '固定費' })
  }, [fixedList])

  const confirmDeleteFixed = useCallback((id) => {
    try { const next = fixedList.filter((x) => x.id !== id); setFixedList(next); saveFixed(cardId, next); notify('success', '固定費を削除しました') }
    catch { notify('error', '固定費の削除に失敗しました') }
  }, [fixedList, cardId])

  const saveVarItem = (item, target) => {
    const { ym: toYm, list } = upsertVarItem({ item, fromCard: cardId, fromYm: ym, toCard: target })
    if (target === cardId && toYm === ym) setVarList(list)
    else setVarList(prev => prev.filter(x => x.id !== item.id))
    return toYm
  }

  const addVar = ({ cardId: target = cardId, ...data }) => {
    try {
      const checkYm = billingYmForCard(data.date, target, ym)
      const dup = findDuplicate(data, loadVar(target, checkYm))
      const toYm = saveVarItem({ id: newId(), ...data }, target)
      if (dup) notify('warning', duplicateMessage(dup))
      else notify('success', target === cardId
        ? '変動費を保存しました'
        : `変動費を ${cardName(target)} の ${toYm.replace('-', '年')}月分に保存しました`)
    } catch { notify('error', '変動費の保存に失敗しました') }
  }

  const editVar = ({ cardId: target = cardId, ...data }) => {
    try {
      const current = varList.find(x => x.id === dlg.initial.id)
      const toYm = saveVarItem({ ...current, ...data }, target)
      notify('success', target === cardId
        ? '変動費を更新しました'
        : `変動費を ${cardName(target)} の ${toYm.replace('-', '年')}月分に移動しました`)
    } catch { notify('error', '変動費の更新に失敗しました') }
  }

  const openFixedEdit = useCallback((it) => setDlg({ type: 'fixed', initial: it }), [])
  const openVarEdit   = useCallback((it) => setDlg({ type: 'var',   initial: it }), [])
  const closeAddExpense   = useCallback(() => setAddOpen(false), [])
  const openCategoryDialog = useCallback(() => setCatDlgOpen(true), [])

  // 支出入力画面からの保存（重複警告つき）。判定は utils/duplicates.js に一本化
  const handleAddSave = useCallback(({ cardId: targetCard, item }) => {
    try {
      const targetYm = billingYmForCard(item.date, targetCard, ym)
      const dup = findDuplicate(item, loadVar(targetCard, targetYm))
      if (dup) notify('warning', duplicateMessage(dup))
      const { list } = upsertVarItem({ item: { id: newId(), ...item }, fromCard: targetCard, fromYm: targetYm })
      if (targetCard === cardId && targetYm === ym) setVarList(list)
      if (!dup) notify('success', `支出を${targetYm.replace('-', '年')}月分として記録しました`)
    } catch { notify('error', '保存に失敗しました') }
  }, [cardId, ym])

  const deleteVar = useCallback((id) => {
    const item = varList.find(x => x.id === id)
    setDeleteDlg({ type: 'var', id, name: item?.name ?? '変動費' })
  }, [varList])

  const confirmDeleteVar = useCallback((id) => {
    try { const next = varList.filter((x) => x.id !== id); setVarList(next); saveVar(cardId, ym, next); notify('success', '変動費を削除しました') }
    catch { notify('error', '変動費の削除に失敗しました') }
  }, [varList, cardId, ym])

  const handleCategoryChange = (next) => {
    try { setCategories(next); saveCategories(next); notify('success', 'カテゴリを保存しました') }
    catch { notify('error', 'カテゴリの保存に失敗しました') }
  }


  // 折りたたみヘッダーのスタイル（固定費/変動費で共有）
  const hdrSx = { bgcolor: 'var(--surface-header)', px: 2, py: 0.75, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', userSelect: 'none' }
  const hdrIconColor = '#fff'
  const hdrTitleSx   = { color: 'rgba(255,255,255,.9)', fontWeight: 600, letterSpacing: 0.5 }
  const hdrAmtSx     = { color: 'rgba(255,255,255,.8)', fontWeight: 600 }
  const hdrChipSx    = { height: 16, fontSize: 9, bgcolor: 'rgba(255,255,255,.2)', color: '#fff' }
  const hdrAddColor  = '#fff'
  // 見出しは詰まりやすい。タイトルだけは縮めず折り返さない
  const hdrTitleNoWrapSx = { ...hdrTitleSx, whiteSpace: 'nowrap', flexShrink: 0 }
  // 隣の年月チップはただのラベルなので、押せることが分かるよう枠線を付ける
  const hdrSortChipSx = { height: 20, fontSize: 9, color: '#fff', bgcolor: 'transparent', border: '1px solid rgba(255,255,255,.45)',
    '& .MuiChip-icon': { fontSize: 11, ml: '5px', mr: '-3px', color: '#fff' } }

  const varSortLabel = VAR_SORTS.find((s) => s.value === varSort)?.label ?? '古い順'

  // サブスクらしい変動費（毎月・同じ相手・同額）。断った直後に消えるよう版数を持つ
  const [subsTick, setSubsTick] = useState(0)
  const subsCandidates = useMemo(
    () => detectSubscriptions(cardId, ym),
    // varList / fixedList / subsTick は localStorage 側の材料が変わった合図
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cardId, ym, varList, fixedList, subsTick],
  )

  // 提案を受けて固定費にする。今月ぶんは変動費に残っているので、翌月から有効にする
  // （今月から有効にすると当月が二重計上になる）
  const adoptSubscription = (c) => {
    addFixed({
      cardId, name: c.name, payee: c.payee || undefined, amount: c.amount,
      category: c.category, day: c.day, recurrence: 'monthly', startYm: addMonth(ym, 1),
    })
    dismissSubscription(c.key)
    setSubsTick((t) => t + 1)
  }

  const rejectSubscription = (c) => {
    dismissSubscription(c.key)
    setSubsTick((t) => t + 1)
  }

  const { filteredFixed, fixedTotal, varTotal, grandTotal } = useMemo(() => {
    const filteredFixed = fixedList.filter((x) => isActiveForYm(x, ym))
    const fixedTotal = filteredFixed.reduce((s, x) => s + x.amount, 0)
    const varTotal   = varList.reduce((s, x) => s + signedAmount(x), 0)
    return { filteredFixed, fixedTotal, varTotal, grandTotal: fixedTotal + varTotal }
  }, [fixedList, varList, ym])

  // 絞り込み結果。日別グラフとリストの両方に渡すので、絞り込むと下の表示が揃う。
  // カード上部の合計は月全体のままにする（絞り込みで使用額が変わると誤解を生む）。
  const { shownVarList, hitTotal } = useMemo(() => {
    const shownVarList = query ? varList.filter((x) => matchesQuery(x, query)) : varList
    return {
      shownVarList,
      hitTotal: shownVarList.reduce((s, x) => s + signedAmount(x), 0),
    }
  }, [varList, query])

  // カテゴリ別集計の先月比用（同一カードの前月分）
  const prevYm = ymStr(month === 1 ? year - 1 : year, month === 1 ? 12 : month - 1)
  const { prevFilteredFixed, prevVarListForCat } = useMemo(() => ({
    prevFilteredFixed: fixedList.filter((x) => isActiveForYm(x, prevYm)),
    prevVarListForCat: loadVar(cardId, prevYm),
  }), [fixedList, cardId, prevYm])

  // カテゴリ別集計の編集後にストレージから再読み込み
  const refreshLists = () => {
    setFixedList(loadFixed(cardId))
    setVarList(loadVar(cardId, ym))
  }

  return (
    <Box sx={{ px: 2, pt: 2, pb: 10 }}>

      {/* 月ナビゲーション */}
      <MonthNav year={year} month={month} onStep={changeMonth} onJump={goToMonth} />

      {/* カード選択 */}
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
        <CardChips value={cardId} onChange={switchCard} size="medium" />
        <IconButton size="small" aria-label="カテゴリ設定" onClick={() => setCatDlgOpen(true)}>
          <SettingsIcon sx={{ fontSize: 18, color: 'text.disabled' }} />
        </IconButton>
      </Stack>

      {/* 個別カードサマリー */}
      {isCardVisible('cc.summary') && (() => {
        const limitInput = limitInputs[cardId]
        const limit = parseFloat(limitInput) || 0
        const pct   = limit > 0 ? Math.min(grandTotal / limit * 100, 100) : 0
        const over  = limit > 0 && grandTotal > limit
        const barColor = pct >= 90 ? '#ef9a9a' : pct >= 70 ? '#ffe082' : 'rgba(255,255,255,.55)'
        const livingTotal = sumLiving(varList)
        const otherVarTotal = varTotal - livingTotal
        // 締め日にいくらになりそうか（今のサイクルのときだけ出る）。
        // 根拠は直近 3 サイクルの変動費。今月のペースでは延ばさない
        const pastVarTotals = [1, 2, 3]
          .map(k => loadVar(cardId, addMonth(ym, -k)))
          .filter(list => list.length > 0)
          .map(list => list.reduce((s, x) => s + signedAmount(x), 0))
        const fc = forecastCycle({ card, ym, varTotal, fixedTotal, pastVarTotals, limit })

        return (
          <Card sx={{ mb: 2, bgcolor: card.color, color: '#fff' }}>
            <CardContent sx={{ px: 3, py: 2, '&:last-child': { pb: 2 } }}>
              <Typography variant="caption" sx={{ opacity: .65, letterSpacing: .5 }}>{card.name}</Typography>

              {/* 使用額 / 上限 / 残り の3列 */}
              {limit > 0 ? (
                <Stack direction="row" justifyContent="space-between" alignItems="flex-end" sx={{ mt: 0.5 }}>
                  <Stack>
                    <Typography variant="caption" sx={{ opacity: .55, fontSize: 10 }}>使用額</Typography>
                    <Typography variant="h4" sx={{ fontWeight: 700, letterSpacing: -.5, color: over ? '#ef9a9a' : '#fff' }}>
                      ¥{fmt(grandTotal)}
                    </Typography>
                  </Stack>
                  <Stack alignItems="center">
                    <Typography variant="caption" sx={{ opacity: .55, fontSize: 10 }}>上限</Typography>
                    <Typography variant="subtitle1" sx={{ fontWeight: 600, opacity: .75 }}>
                      ¥{fmt(limit)}
                    </Typography>
                  </Stack>
                  <Stack alignItems="flex-end">
                    <Typography variant="caption" sx={{ opacity: .55, fontSize: 10 }}>残り</Typography>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700, color: over ? '#ef9a9a' : '#a5d6a7' }}>
                      {over ? `−¥${fmt(grandTotal - limit)}` : `¥${fmt(limit - grandTotal)}`}
                    </Typography>
                  </Stack>
                </Stack>
              ) : (
                <Typography variant="h4" sx={{ fontWeight: 700, letterSpacing: -.5, mt: 0.5 }}>
                  ¥{fmt(grandTotal)}
                </Typography>
              )}

              {/* プログレスバー */}
              {limit > 0 && (
                <Box sx={{ mt: 1, mb: 0.5 }}>
                  <Box sx={{ height: 6, bgcolor: 'rgba(255,255,255,.2)', borderRadius: 3, overflow: 'hidden' }}>
                    <Box sx={{ height: '100%', width: `${pct}%`, bgcolor: barColor, borderRadius: 3,
                      transition: 'width .4s ease' }} />
                  </Box>
                  <Typography variant="caption" sx={{ opacity: .6, fontSize: 11, mt: 0.5, display: 'block' }}>{pct.toFixed(0)}% 使用</Typography>
                </Box>
              )}

              {/* 着地の見込み。残り予算だけだと、月初に使いすぎているのか
                  ならして使えているのかが分からない */}
              {fc && (
                <Box sx={{ mt: limit > 0 ? 0 : 1, mb: 0.5, py: 0.75, px: 1,
                  borderRadius: 1, bgcolor: 'rgba(255,255,255,.08)' }}>
                  <Stack direction="row" alignItems="baseline" justifyContent="space-between" gap={1}>
                    <Typography variant="caption" sx={{ opacity: .75 }}>
                      締め日の見込み
                    </Typography>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700,
                      color: fc.overBy > 0 ? '#ef9a9a' : 'inherit' }}>
                      ¥{fmt(fc.forecast)}
                    </Typography>
                  </Stack>
                  {/* 根拠を常に見せる */}
                  <Typography variant="caption" sx={{ opacity: .6, fontSize: 10, display: 'block' }}>
                    {fc.typicalVar == null
                      ? `固定 ¥${fmt(fixedTotal)} + 今までの変動費 ¥${fmt(varTotal)}（過去の記録が無いので延ばさない）`
                      : varTotal >= fc.typicalVar
                        ? `固定 ¥${fmt(fixedTotal)} + 変動費 ¥${fmt(varTotal)}（過去3ヶ月の中央値 ¥${fmt(fc.typicalVar)} を既に超過）`
                        : `固定 ¥${fmt(fixedTotal)} + 変動費は過去3ヶ月並み ¥${fmt(fc.typicalVar)}（今は ¥${fmt(varTotal)}）`}
                  </Typography>
                  {/* こちらはペースではなく残り予算 ÷ 残り日数。別の計算なので行を分ける */}
                  {limit > 0 && (
                    <Typography variant="caption" sx={{ opacity: .6, fontSize: 10, display: 'block',
                      color: fc.overBy > 0 ? '#ef9a9a' : 'inherit' }}>
                      {fc.overBy > 0
                        ? `上限を ¥${fmt(fc.overBy)} 超えます・残り${fc.remainingDays}日は 1日 ¥${fmt(fc.safePerDay)} まで`
                        : `残り${fc.remainingDays}日は 1日 ¥${fmt(fc.safePerDay)} まで`}
                    </Typography>
                  )}
                </Box>
              )}

              {/* 内訳フッター */}
              <Stack direction="row" spacing={2} sx={{ mt: limit > 0 ? 0 : 1 }}>
                <Typography variant="caption" sx={{ opacity: .75 }}>固定 ¥{fmt(fixedTotal)}</Typography>
                <Typography variant="caption" sx={{ opacity: .75 }}>生活費 ¥{fmt(livingTotal)}</Typography>
                <Typography variant="caption" sx={{ opacity: .75 }}>その他 ¥{fmt(otherVarTotal)}</Typography>
              </Stack>
              {/* 現金など請求サイクルを持たないものに締め日・支払日は無い */}
              {!card.noBilling && <Stack sx={{ mt: 0.5 }}>
                <Typography variant="caption" sx={{ opacity: .55 }}>
                  {cutoffLabel(card)} {paymentLabel(card)}
                </Typography>
                {(() => {
                  const { cutoffDate, payDate } = cycleDatesForYm(card, ym)
                  return (
                    <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
                      <Typography variant="caption" sx={{ opacity: .75 }}>
                        {cycleLabel('締め日', cutoffDate)}
                      </Typography>
                      <Typography variant="caption" sx={{ opacity: .75 }}>
                        {cycleLabel('支払日', payDate)}
                      </Typography>
                    </Stack>
                  )
                })()}
              </Stack>}
              {/* 上限入力 */}
              <Box sx={{ mt: 1.5 }}>
                <Typography variant="caption" sx={{ opacity: .55, fontSize: 10 }}>月間上限</Typography>
                <AmountField
                  dark
                  allowZero
                  value={limitInput}
                  onChange={(raw) => { setLimitInputs(prev => ({ ...prev, [cardId]: raw })); saveLimit(cardId, raw) }}
                  placeholder="設定なし"
                  inputSx={{ mt: 0.5, '& .MuiInputBase-root': { height: 30 } }}
                />
              </Box>
            </CardContent>
          </Card>
        )
      })()}

      {/* 締めが終わった月だけ、カード明細の請求額と突き合わせる。
          記録額は上のカードに出ている使用額と同じものを渡す */}
      {isCardVisible('cc.statement') && (
        <StatementReconcile
          key={`${cardId}-${ym}`}
          cardId={cardId} ym={ym} recorded={grandTotal}
        />
      )}

      {/* 予算内訳カード。クレカの上限運用の画面なので、請求サイクルの無い
          現金には出さない（生活費の週予算がその役目を持っている） */}
      {!card.noBilling && isCardVisible('cc.budget') && (
        <BudgetBreakdown
          cardId={cardId} ym={ym}
          limit={parseFloat(limitInputs[cardId]) || 0}
          fixedTotal={fixedTotal} varTotal={varTotal} varList={varList}
          onLimitChange={(v) => { setLimitInputs(prev => ({ ...prev, [cardId]: v })); saveLimit(cardId, v) }}
        />
      )}

      {/* カード利用通知から作った未確定の支出。押したものだけ登録する */}
      {isCardVisible('cc.inbox') && (
        <InboxCard
          drafts={inboxDrafts.filter((d) => d.cardId === cardId)}
          onAccept={acceptDraft} onDismiss={dismissDraft} categories={categories}
        />
      )}

      {/* サブスクの提案（毎月・同じ相手・同額が続いたら固定費化を勧める） */}
      {isCardVisible('cc.subs') && subsCandidates.length > 0 && (
        <Card sx={{ mb: 1.5, bgcolor: '#fffde7', border: '1px solid #fff59d' }}>
          <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
            <Typography variant="caption" fontWeight={700} sx={{ color: '#795548' }}>
              毎月の支払いが見つかりました
            </Typography>
            {subsCandidates.map((c) => (
              <Stack key={c.key} direction="row" alignItems="center" gap={1} sx={{ mt: 0.75 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography fontSize={13} fontWeight={600} noWrap>
                    {c.payee || c.name} ¥{fmt(c.amount)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {c.months}ヶ月連続 · {c.category}
                  </Typography>
                </Box>
                <Button size="small" variant="outlined" onClick={() => adoptSubscription(c)}
                  sx={{ fontSize: 11, whiteSpace: 'nowrap', flexShrink: 0 }}>
                  固定費にする
                </Button>
                <Button size="small" color="inherit" onClick={() => rejectSubscription(c)}
                  sx={{ fontSize: 11, color: 'text.disabled', minWidth: 0, flexShrink: 0 }}>
                  非表示
                </Button>
              </Stack>
            ))}
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, fontSize: 10 }}>
              固定費にすると翌月分から反映されます（今月分は変動費のまま）
            </Typography>
          </CardContent>
        </Card>
      )}

      {/* 固定費テーブル */}
      {isCardVisible('cc.fixed') && (
      <Card sx={{ mb: 1.5 }}>
        <Box
          onClick={() => setFixedOpen((v) => !v)}
          sx={hdrSx}
        >
          <Stack direction="row" alignItems="center" gap={1}>
            <ExpandMoreIcon sx={{ fontSize: 16, color: hdrIconColor, transform: fixedOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform .2s' }} />
            <Typography variant="caption" sx={hdrTitleSx}>固定費</Typography>
            <Chip label="毎月" size="small" sx={hdrChipSx} />
          </Stack>
          <Stack direction="row" alignItems="center" gap={1}>
            <Typography variant="caption" sx={hdrAmtSx}>¥{fmt(fixedTotal)}</Typography>
            <IconButton size="small" aria-label="固定費を追加" onClick={(e) => { e.stopPropagation(); setDlg({ type: 'fixed' }) }} sx={{ p: 0.75, color: hdrAddColor }}>
              <AddIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Stack>
        </Box>
        <Collapse in={fixedOpen}>
          <CardContent sx={{ px: 0, py: 0, '&:last-child': { pb: 0 } }}>
            <FixedExpenseTable
              fixedList={filteredFixed}
              onEdit={openFixedEdit}
              onDelete={deleteFixed}
              billedIds={billedIds}
              onToggleBilled={toggleBilled}
            />
          </CardContent>
        </Collapse>
      </Card>
      )}

      {/* 変動費 */}
      {isCardVisible('cc.var') && (
      <Card sx={{ mb: 1.5 }}>
        {(() => {
          // 前月変動費は上部でメモ化済みの prevVarListForCat（同一 prevYm）を再利用
          const prevVarTotal = prevVarListForCat.reduce((s, x) => s + signedAmount(x), 0)
          const varDiff = varTotal - prevVarTotal
          return (
        <Box
          onClick={() => setVarOpen((v) => !v)}
          sx={hdrSx}
        >
          <Stack direction="row" alignItems="center" gap={1}>
            <ExpandMoreIcon sx={{ fontSize: 16, color: hdrIconColor, transform: varOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform .2s' }} />
            <Typography variant="caption" sx={hdrTitleNoWrapSx}>変動費</Typography>
            {/* 年月は画面上部の月ナビと同じなので、絞り込み・並び順を置くこの行では出さない
                （並べると「変動費」が縦に折り返すほど詰まる） */}
            <Chip
              size="small"
              onClick={openSortMenu}
              aria-label={`並び順を変える（現在: ${varSortLabel}）`}
              icon={varSort === 'date_asc' ? <ArrowUpwardIcon />
                : varSort === 'date_desc' ? <ArrowDownwardIcon />
                : <SwapVertIcon />}
              label={varSortLabel}
              sx={hdrSortChipSx}
            />
          </Stack>
          <Stack direction="row" alignItems="center" gap={0.5} sx={{ flexShrink: 0 }}>
            <Stack alignItems="flex-end">
              <Typography variant="caption" sx={hdrAmtSx}>¥{fmt(varTotal)}</Typography>
              {prevVarTotal > 0 && (
                <Typography variant="caption" sx={{ fontSize: 9, whiteSpace: 'nowrap', color: varDiff > 0 ? '#ef9a9a' : '#a5d6a7' }}>
                  先月比 {varDiff >= 0 ? '+' : '−'}¥{fmt(Math.abs(varDiff))}
                </Typography>
              )}
            </Stack>
            <IconButton size="small" aria-label={searchOpen ? '絞り込みを閉じる' : '絞り込む'}
              onClick={toggleSearch}
              sx={{ p: 0.75, color: searchOpen ? '#fff' : hdrIconColor }}>
              <SearchIcon sx={{ fontSize: 18 }} />
            </IconButton>
            <IconButton size="small" aria-label="変動費を追加" onClick={(e) => { e.stopPropagation(); setDlg({ type: 'var' }) }} sx={{ p: 0.75, color: hdrAddColor }}>
              <AddIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Stack>
        </Box>
          )
        })()}
        <Collapse in={varOpen}>
          <CardContent sx={{ px: 0, py: 0, '&:last-child': { pb: 0 } }}>
            {searchOpen && (
              <Box sx={{ px: 2, py: 1, borderBottom: '1px solid var(--surface-muted)', display: 'flex', alignItems: 'center', gap: 1 }}>
                <SearchIcon sx={{ fontSize: 18, color: 'text.disabled', flexShrink: 0 }} />
                <InputBase
                  fullWidth autoFocus value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="支払先・項目名・カテゴリ"
                  sx={{ fontSize: 14 }}
                />
                {query && (
                  <>
                    <Typography sx={{ fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>
                      {shownVarList.length}件 ¥{fmt(hitTotal)}
                    </Typography>
                    <IconButton size="small" aria-label="絞り込みを消す" onClick={() => setQuery('')} sx={{ p: 0.5 }}>
                      <CloseIcon sx={{ fontSize: 16, color: 'text.disabled' }} />
                    </IconButton>
                  </>
                )}
              </Box>
            )}
            {isCardVisible('cc.daily') && <DailyBarChart varList={shownVarList} />}
            <VarExpenseTable
              varList={shownVarList}
              sort={varSort}
              emptyText={query ? '該当する支出がありません' : undefined}
              onEdit={openVarEdit}
              onDelete={deleteVar}
            />
          </CardContent>
        </Collapse>
      </Card>
      )}

      {/* 消費分類（当カード） */}
      {isCardVisible('cc.spendType') && <SpendTypeChart varList={varList} />}

      {/* カテゴリ別グラフ（当カード） */}
      {isCardVisible('cc.categoryChart') && <CategoryChart fixedList={filteredFixed} varList={varList} />}

      {/* カテゴリ別集計（当カード） */}
      {isCardVisible('cc.categoryBreakdown') && (
        <CategoryBreakdown
          fixedList={filteredFixed}
          varList={varList}
          cardId={cardId}
          ym={ym}
          onUpdate={refreshLists}
          prevFixedList={prevFilteredFixed}
          prevVarList={prevVarListForCat}
        />
      )}

      {/* 年間サマリー */}
      {isCardVisible('cc.yearly') && <YearlySummary year={year} cardId={cardId} />}

      {/* ダイアログ */}
      {dlg?.type === 'fixed' && (
        <ExpenseDialog open onClose={() => setDlg(null)}
          onSave={dlg.initial ? editFixed : addFixed} onDuplicate={addFixed}
          initial={dlg.initial} categories={categories} cardId={cardId} isFixed
          title={dlg.initial ? '固定費を編集' : '固定費を追加'} />
      )}
      {dlg?.type === 'var' && (
        <ExpenseDialog open onClose={() => setDlg(null)}
          onSave={dlg.initial ? editVar : addVar} onDuplicate={addVar}
          initial={dlg.initial ?? { date: todayStr }} categories={categories} cardId={cardId} isFixed={false}
          title={dlg.initial ? '変動費を編集' : '変動費を追加'} />
      )}
      <CategoryDialog
        open={catDlgOpen} onClose={() => setCatDlgOpen(false)}
        categories={categories} onChange={handleCategoryChange} />

      {/* FAB: 支出入力 */}
      <Fab
        color="primary"
        onClick={() => { setAddPrefill(null); setAddOpen(true) }}
        sx={{
          position: 'fixed', bottom: 'calc(88px + env(safe-area-inset-bottom))', right: 16, zIndex: 200,
          transition: 'transform .15s ease',
          '&:active': { transform: 'scale(0.9)' },
        }}
      >
        <AddIcon />
      </Fab>

      <AddExpenseScreen
        open={addOpen}
        prefill={addPrefill}
        onClose={closeAddExpense}
        onSave={handleAddSave}
        categories={categories}
        defaultDate={todayStr}
        onEditCategories={openCategoryDialog}
        currentCardId={cardId}
      />

      {/* 削除確認ダイアログ */}
      <Dialog open={!!deleteDlg} onClose={() => setDeleteDlg(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 15, pb: 1 }}>削除の確認</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            「{deleteDlg?.name}」を削除しますか？この操作は元に戻せません。
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteDlg(null)} color="inherit" size="small">キャンセル</Button>
          <Button
            onClick={() => {
              if (deleteDlg.type === 'fixed') confirmDeleteFixed(deleteDlg.id)
              else confirmDeleteVar(deleteDlg.id)
              setDeleteDlg(null)
            }}
            color="error" variant="contained" size="small">削除</Button>
        </DialogActions>
      </Dialog>

      {/* 変動費の並び順 */}
      <Menu open={!!sortMenuAt} anchorEl={sortMenuAt} onClose={() => setSortMenuAt(null)}>
        {VAR_SORTS.map((s) => (
          <MenuItem key={s.value} selected={s.value === varSort} onClick={() => pickSort(s.value)}
            sx={{ fontSize: 14 }}>
            {s.label}
          </MenuItem>
        ))}
      </Menu>

      {/* 保存通知 */}
      <Snackbar
        open={snack.open}
        autoHideDuration={2500}
        onClose={() => setSnack((s) => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        sx={{ bottom: { xs: 80 } }}
      >
        <Alert
          onClose={() => setSnack((s) => ({ ...s, open: false }))}
          severity={snack.severity}
          variant="filled"
          sx={{ width: '100%' }}
        >
          {snack.message}
        </Alert>
      </Snackbar>

    </Box>
  )
}
