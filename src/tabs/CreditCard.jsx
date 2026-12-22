import { useState, useCallback, useEffect, useMemo, useReducer } from 'react'
import {
  Box, Card, CardContent, Typography, Stack,
  IconButton, MenuItem, Fab, Collapse, InputBase, Menu,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import SettingsIcon from '@mui/icons-material/Settings'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import SwapVertIcon from '@mui/icons-material/SwapVert'
import SearchIcon from '@mui/icons-material/Search'
import CloseIcon from '@mui/icons-material/Close'
import { loadCategories, saveCategories, fmt, newId, signedAmount } from '../utils/finance'
import {
  CARDS, CARD_LIST, billingYmForCard, billingYmNow, loadVar, saveBilled, saveLimit, unscheduledFixed,
  upsertFixedItem, upsertVarItem,
} from '../utils/ccStorage'
import { addMonth, todayStr, ymStr, ymLabel } from '../utils/date'
import { readCardCycle } from '../utils/cardCycle'
import { isCardVisible, visibleCardList } from '../utils/cardVisibility'
import { cyclePeriodFor } from '../utils/cyclePeriod'
import { findDuplicate, duplicateMessage } from '../utils/duplicates'
import { yen } from '../utils/expenseTotals'
import { firstYmOf, isActiveForYm } from '../utils/fixedCost'
import { loadInbox } from '../utils/inbox'
import { hasPrefill, onQuickAdd, takePendingQuickAdd } from '../utils/quickAdd'
import { useReload } from '../utils/reload'
import { writeItem } from '../utils/storage'
import { dismissSubscription, restoreSubscription, subscriptionKey } from '../utils/subscriptions'
import { toast, toastUndo } from '../utils/toast'
import { trySave } from '../utils/trySave'
import { leaveScreen } from '../utils/useAndroidBack'
import { useInbox } from '../utils/useInbox'
import { useStickyState } from '../utils/useStickyState'
import AddExpenseScreen from '../components/AddExpenseScreen'
import BudgetBreakdown from '../components/BudgetBreakdown'
import CardChips from '../components/CardChips'
import CardSummaryCard from '../components/CardSummaryCard'
import CategoryDialog from '../components/CategoryDialog'
import { CategoryChart, CategoryBreakdown, SpendTypeChart } from '../components/CategoryViews'
import CollapsibleHeader, { HeaderAction } from '../components/CollapsibleHeader'
import ExpenseDialog from '../components/ExpenseDialog'
import FixedExpenseTable from '../components/FixedExpenseTable'
import IcGapCard from '../components/IcGapCard'
import InboxCard from '../components/InboxCard'
import MonthNav from '../components/MonthNav'
import StatementReconcile from '../components/StatementReconcile'
import SubscriptionCard from '../components/SubscriptionCard'
import YearlySummary from '../components/YearlySummary'
import { DailyBarChart, ExpenseGroupHeader, ExpenseRow, VarExpenseTable } from '../components/CCExpenseViews'
import { useExpenseEditor } from '../components/useExpenseEditor'

// 変動費リストの並び順。表示の好みだけで集計には影響しないので版数は上げない
const VAR_SORT_KEY     = 'cc_var_sort'
const VAR_SORT_KEY_OLD = 'cc_var_sort_desc' // 旧形式（'1'=新しい順）

const VAR_SORTS = [
  { value: 'date_asc',    label: '古い順',  Icon: ArrowUpwardIcon },
  { value: 'date_desc',   label: '新しい順', Icon: ArrowDownwardIcon },
  { value: 'amount_desc', label: '高い順',  Icon: SwapVertIcon },
  { value: 'amount_asc',  label: '安い順',  Icon: SwapVertIcon },
]

function loadVarSort() {
  const saved = localStorage.getItem(VAR_SORT_KEY)
  if (VAR_SORTS.some((s) => s.value === saved)) return saved
  // 日付の昇順/降順しかなかった頃の値を引き継ぐ
  return localStorage.getItem(VAR_SORT_KEY_OLD) === '1' ? 'date_desc' : 'date_asc'
}

// 支払先・項目名・カテゴリのどれかに含まれていれば残す
function matchesQuery(item, query) {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [item.payee, item.name, item.category].some((v) => (v ?? '').toLowerCase().includes(needle))
}

// 行の memo が外れないよう、参照を固定する
const UNSCHEDULED_NOTES = ['押して支払う月を入れてください']


export default function CreditCard() {
  // 設定で全部消すこともできる。カードがある前提の画面なので、入口で分ける
  if (CARD_LIST.length === 0) {
    return (
      <Box sx={{ px: 3, py: 8, textAlign: 'center' }}>
        <Typography fontWeight={600}>支払い元がありません</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          右上の設定 → カード設定 で追加すると、ここに記録できます
        </Typography>
      </Box>
    )
  }
  return <CreditCardTab />
}

function CreditCardTab() {
  // ── 見ているカードと月 ──────────────────────────────
  const [pickedCard, setPickedCard] = useStickyState('cc.card', () => visibleCardList()[0].id)
  // 覚えていたカードが設定で消えた・隠れたなら、並びの先頭に戻す
  const cardId = visibleCardList().some((c) => c.id === pickedCard) ? pickedCard : visibleCardList()[0].id
  const [ym, setYm] = useStickyState('cc.ym', () => billingYmNow(cardId))
  const card = CARDS[cardId]
  const currentYm = billingYmNow(cardId)
  const [year, month] = ym.split('-').map(Number)

  const show = useCallback((id, targetYm) => {
    setPickedCard(id)
    setYm(targetYm)
  }, [setPickedCard, setYm])

  // 前のカードの「今の請求月」を見ていたなら、切り替え先の今の請求月へ移る。
  // 自分で別の月へ動かしていたなら、その月のまま見比べられるようにする
  const switchCard = (id) => show(id, ym === currentYm ? billingYmNow(id) : ym)

  // ── 記録 ──────────────────────────────────────────
  // 画面の数字は全部 cycle から出す。保存したら refresh で読み直す（一覧だけを
  // 差し替えると、前月比や年間の合計が古いまま残る）
  const [rev, refresh] = useReload()
  const cycle = useMemo(() => ({
    ...readCardCycle(cardId, ym), unscheduled: unscheduledFixed(cardId), rev,
  }), [cardId, ym, rev])
  const { categories } = useMemo(() => ({ categories: loadCategories(), rev }), [rev])

  // ── 画面の状態 ─────────────────────────────────────
  const [fixedOpen, setFixedOpen] = useStickyState('cc.fixedOpen', false)
  const [varOpen,   setVarOpen]   = useStickyState('cc.varOpen', false)
  const [varSort,   setVarSort]   = useState(loadVarSort)
  const [sortMenuAt, setSortMenuAt] = useState(null)
  const [query,     setQuery]     = useState(null) // null = 検索欄を出していない
  const [adding,    setAdding]    = useState(null) // 見出しの＋: 'fixed' | 'var'
  const [catDlgOpen, setCatDlgOpen] = useState(false)
  const [screen,    setScreen]    = useState({ open: false, prefill: null })

  // アプリの外（ホーム画面のショートカット / 共有シート）からの要求で開く。
  // 起動直後は購読より先に要求が届くことがあるので、購読した直後にも取りに行く。
  // 要求を取り出すのは描き終えてから。同じ更新でこのタブが作り直されるときに、
  // 捨てられる側が取り出すと、共有した内容ごと消える
  const [asked, noteRequest] = useReducer((n) => n + 1, 0)
  useEffect(() => onQuickAdd(noteRequest), [])
  useEffect(() => {
    const timer = setTimeout(() => {
      const prefill = takePendingQuickAdd()
      // 中身の無い要求で、入力中の内容を消さない
      if (prefill) setScreen((s) => (s.open && !hasPrefill(prefill) ? s : { open: true, prefill }))
    }, 0)
    return () => clearTimeout(timer)
  }, [asked])

  // ── 保存したあとの知らせ ─────────────────────────────
  // 日付やカードによっては、今見ていない月に入る。黙っていると消えたように
  // 見えるので、どこに入ったかを言って、見に行けるようにする
  const notifySaved = useCallback((message, to, toYm, severity) => {
    if (to === cardId && toYm === ym) { toast(message, { severity }); return }
    const where = `${to === cardId ? '' : `${CARDS[to]?.shortName ?? to} の `}${ymLabel(toYm)}分に入れました`
    toast(severity === 'warning' ? `${where}。${message}` : where, {
      severity,
      action: {
        label: '見る',
        onClick: () => {
          // 続けて入力しているときは、入力画面が上に重なっているので閉じる
          leaveScreen('addExpenseOpen')
          show(to, toYm)
        },
      },
    })
  }, [cardId, ym, show])

  const notifyFixed = useCallback((message, item, to) => {
    if (isActiveForYm(item, ym)) { notifySaved(message, to, ym); return }
    const first = firstYmOf(item)
    if (first && first > ym) notifySaved(message, to, first)
    else toast(`${message}（${ymLabel(ym)}には支払いがありません）`)
  }, [ym, notifySaved])

  // ── 追加・編集・削除 ─────────────────────────────────
  // 保存できなければ false を返す（入力画面はこれを見て開いたままにする）。
  // 失敗の知らせは ToastHost が出すので、ここは成功の知らせを出さないだけでよい
  const addVar = useCallback(({ cardId: to = cardId, ...data }) => trySave(() => {
    const toYm = billingYmForCard(data.date, to, ym)
    const dup = findDuplicate(data, loadVar(to, toYm))
    upsertVarItem({ item: { id: newId(), ...data }, fromCard: to, fromYm: toYm })
    refresh()
    if (dup) notifySaved(duplicateMessage(dup), to, toYm, 'warning')
    else notifySaved('記録しました', to, toYm)
  }), [cardId, ym, notifySaved, refresh])

  const addFixed = (payload) => trySave(() => {
    // scope は編集のときだけ意味を持つ（保存する項目には入れない）
    const { cardId: to = cardId, scope: _scope, ...data } = payload
    const item = { id: newId(), ...data }
    upsertFixedItem({ item, fromCard: to, viewYm: ym })
    refresh()
    notifyFixed('固定費を追加しました', item, to)
  })

  const { edit, remove, editor } = useExpenseEditor({
    onChanged: refresh,
    onSaved: ({ type, item, cardId: to, ym: toYm, message }) => {
      refresh()
      if (type === 'fixed') notifyFixed(message, item, to)
      else notifySaved(message, to, toYm)
    },
  })
  // 行の memo が外れないよう、行へ渡すハンドラは参照を固定する
  const target = useCallback((type, item) => ({ ...item, _type: type, _cardId: cardId, _ym: ym }), [cardId, ym])
  const editFixed = useCallback((item) => edit(target('fixed', item)), [edit, target])
  const editVar   = useCallback((item) => edit(target('var', item)), [edit, target])
  const removeFixed = useCallback((_id, item) => remove(target('fixed', item)), [remove, target])
  const removeVar   = useCallback((_id, item) => remove(target('var', item)), [remove, target])

  const toggleBilled = useCallback((id) => {
    const ids = cycle.billedIds
    saveBilled(cardId, ym, ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])
    refresh()
  }, [cardId, ym, cycle, refresh])

  const changeLimit = (raw) => {
    const ok = saveLimit(cardId, raw)
    refresh()
    return ok
  }

  const changeCategories = (next) => {
    const ok = saveCategories(next)
    refresh()
    return ok
  }

  // ── 通知から作った下書き ──────────────────────────────
  // useInbox は自分が承認・無視したぶんしか知らない。タブが作り直される前の「無視」を
  // 元に戻したときも出るよう、読み直しのたびに保存されている受信箱を見る
  const { drafts: known, accept, dismiss } = useInbox()
  const { drafts } = useMemo(() => ({ drafts: loadInbox(), known, rev }), [known, rev])
  const acceptDraft = useCallback((id, overrides) => {
    const result = accept(id, overrides)
    refresh()
    return result
  }, [accept, refresh])

  // ── サブスクの提案 ───────────────────────────────────
  // 変動費として記録済みの月から固定費にすると、その月は 2 回数えてしまう。
  // 過去の月を見ていても、記録が続いている月の次から始める
  const adoptSubscription = (c) => {
    let startYm = addMonth(ym, 1)
    while (loadVar(cardId, startYm).some((x) => subscriptionKey(x) === c.key)) startYm = addMonth(startYm, 1)
    const ok = trySave(() => {
      upsertFixedItem({
        item: {
          id: newId(), name: c.name, payee: c.payee || undefined, amount: c.amount,
          category: c.category, day: c.day, recurrence: 'monthly', startYm,
        },
        fromCard: cardId, viewYm: startYm,
      })
    })
    if (!ok) return
    dismissSubscription(c.key)
    refresh()
    toast(`固定費にしました。${ymLabel(startYm)}分から入ります`)
  }
  const rejectSubscription = (c) => {
    dismissSubscription(c.key)
    refresh()
    toastUndo(`「${c.payee || c.name}」の提案をもう出しません`, () => { restoreSubscription(c.key); refresh() })
  }

  // ── 変動費の絞り込みと並び順 ───────────────────────────
  // 絞り込んでも上の使用額は月全体のまま（使用額が減ったように見えるため）
  const shownVarList = useMemo(
    () => (query ? cycle.varList.filter((x) => matchesQuery(x, query)) : cycle.varList),
    [cycle, query],
  )
  const varSortInfo = VAR_SORTS.find((s) => s.value === varSort)
  const VarSortIcon = varSortInfo.Icon

  // 検索欄は一覧の中にあるので、開くときは一覧も開く。畳むときは検索も
  // やめる（見えない絞り込みを残さない）
  const toggleSearch = () => {
    setVarOpen(true)
    setQuery((q) => (q === null ? '' : null))
  }
  const toggleVarOpen = () => {
    if (varOpen) setQuery(null)
    setVarOpen(!varOpen)
  }
  const pickSort = (value) => {
    writeItem(VAR_SORT_KEY, value, { bump: false, quiet: true })
    setVarSort(value)
    setSortMenuAt(null)
  }

  const varDiff = cycle.varTotal - cycle.prevVarTotal
  const limit = parseFloat(cycle.limit) || 0

  const closeScreen = useCallback(() => setScreen((s) => ({ ...s, open: false })), [])
  const openCategoryDialog = useCallback(() => setCatDlgOpen(true), [])
  const saveFromScreen = useCallback(({ cardId: to, item }) => addVar({ ...item, cardId: to }), [addVar])

  return (
    <Box sx={{ px: 2, pt: 2, pb: 10 }}>
      <MonthNav
        year={year} month={month}
        onStep={(delta) => setYm(addMonth(ym, delta))}
        onJump={(y, m) => setYm(ymStr(y, m))}
        currentYm={currentYm}
        caption={card.cutoffDay > 0 ? `${cyclePeriodFor(ym, card.cutoffDay).label} の利用分` : undefined}
      />

      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
        <CardChips value={cardId} onChange={switchCard} />
        <IconButton aria-label="カテゴリ設定" onClick={openCategoryDialog} sx={{ width: 40, height: 40, flexShrink: 0 }}>
          <SettingsIcon sx={{ fontSize: 20, color: 'text.secondary' }} />
        </IconButton>
      </Stack>

      {/* 選んでいるカードのぶんだけ出すと、他のカードの通知に気づけない */}
      {isCardVisible('cc.inbox') && (
        <InboxCard drafts={drafts} onAccept={acceptDraft} onDismiss={dismiss} categories={categories} />
      )}

      {isCardVisible('cc.summary') && (
        <CardSummaryCard card={card} ym={ym} cycle={cycle} onLimitChange={changeLimit} />
      )}

      {isCardVisible('cc.icGap') && <IcGapCard key={`ic-${cardId}`} cardId={cardId} onChanged={refresh} />}

      {!cycle.hasRecords && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, textAlign: 'center' }}>
          {card.shortName} の記録はまだありません。右下の＋から記録できます
        </Typography>
      )}

      {/* 締めが終わった月だけ、カード明細の請求額と突き合わせる。
          記録額は上のカードに出ている使用額と同じものを渡す */}
      {isCardVisible('cc.statement') && (
        <StatementReconcile key={`st-${cardId}-${ym}`} cardId={cardId} ym={ym} recorded={cycle.total} />
      )}

      {/* クレカの上限運用の表なので、請求サイクルの無い支払い元には出さない */}
      {!card.noBilling && isCardVisible('cc.budget') && (
        <BudgetBreakdown
          key={`bd-${cardId}-${ym}`} cardId={cardId} ym={ym} limit={limit}
          fixedTotal={cycle.fixedTotal} varTotal={cycle.varTotal} livingTotal={cycle.livingTotal}
          onLimitChange={(v) => changeLimit(v > 0 ? v : '')}
        />
      )}

      {isCardVisible('cc.subs') && (
        <SubscriptionCard candidates={cycle.subscriptions} onAdopt={adoptSubscription} onReject={rejectSubscription} />
      )}

      {isCardVisible('cc.fixed') && (
        <Card sx={{ mb: 1.5 }}>
          <CollapsibleHeader
            title="固定費"
            sub={`${cycle.fixedList.length}件${cycle.unscheduled.length > 0 ? `・月が未設定 ${cycle.unscheduled.length}件` : ''}`} right={`¥${fmt(cycle.fixedTotal)}`}
            open={fixedOpen} onToggle={() => setFixedOpen((v) => !v)}
            actions={<HeaderAction label="固定費を追加" onClick={() => setAdding('fixed')}><AddIcon /></HeaderAction>}
          />
          <Collapse in={fixedOpen}>
            <FixedExpenseTable
              fixedList={cycle.fixedList} onEdit={editFixed} onDelete={removeFixed}
              billedIds={cycle.billedIds} onToggleBilled={toggleBilled}
            />
            {/* 対象月や基準月が空で、どの月にも出てこないもの。ここに出さないと、
                直すことも消すこともできない */}
            {cycle.unscheduled.length > 0 && (
              <>
                <ExpenseGroupHeader label="月が未設定（合計に入っていません）"
                  total={cycle.unscheduled.reduce((s, x) => s + x.amount, 0)} />
                {cycle.unscheduled.map((item) => (
                  <ExpenseRow key={item.id} item={item} notes={UNSCHEDULED_NOTES} onEdit={editFixed} onDelete={removeFixed} />
                ))}
              </>
            )}
          </Collapse>
        </Card>
      )}

      {isCardVisible('cc.var') && (
        <Card sx={{ mb: 1.5 }}>
          <CollapsibleHeader
            title="変動費" sub={`${cycle.varList.length}件`} right={yen(cycle.varTotal)}
            rightSub={cycle.prevVarTotal > 0 && `先月比 ${varDiff >= 0 ? '+' : '−'}¥${fmt(Math.abs(varDiff))}`}
            rightSubColor={varDiff > 0 ? '#ef9a9a' : '#a5d6a7'}
            open={varOpen} onToggle={toggleVarOpen}
            actions={(
              <>
                <HeaderAction label={`並び順を変える（現在: ${varSortInfo.label}）`} onClick={(e) => setSortMenuAt(e.currentTarget)}>
                  <VarSortIcon />
                </HeaderAction>
                <HeaderAction label={query === null ? '絞り込む' : '絞り込みを閉じる'} onClick={toggleSearch}>
                  <SearchIcon />
                </HeaderAction>
                <HeaderAction label="変動費を追加" onClick={() => setAdding('var')}><AddIcon /></HeaderAction>
              </>
            )}
          />
          <Collapse in={varOpen}>
            <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
              {query !== null && (
                <Box sx={{ px: 2, minHeight: 48, borderBottom: '1px solid var(--surface-muted)', display: 'flex', alignItems: 'center', gap: 1 }}>
                  <SearchIcon sx={{ fontSize: 18, color: 'text.secondary', flexShrink: 0 }} />
                  <InputBase
                    fullWidth autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
                    placeholder="支払先・項目名・カテゴリ" inputProps={{ 'aria-label': '変動費を絞り込む' }}
                    sx={{ fontSize: 14 }}
                  />
                  {query && (
                    <>
                      <Typography sx={{ fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>
                        {shownVarList.length}件 {yen(shownVarList.reduce((s, x) => s + signedAmount(x), 0))}
                      </Typography>
                      <IconButton aria-label="絞り込みを消す" onClick={() => setQuery('')} sx={{ width: 40, height: 40, flexShrink: 0 }}>
                        <CloseIcon sx={{ fontSize: 18 }} />
                      </IconButton>
                    </>
                  )}
                </Box>
              )}
              {isCardVisible('cc.daily') && <DailyBarChart varList={shownVarList} />}
              <VarExpenseTable
                varList={shownVarList} sort={varSort}
                emptyText={query ? '該当する支出がありません' : undefined}
                onEdit={editVar} onDelete={removeVar}
              />
            </CardContent>
          </Collapse>
        </Card>
      )}

      {isCardVisible('cc.spendType') && <SpendTypeChart varList={cycle.varList} />}
      {isCardVisible('cc.categoryChart') && <CategoryChart fixedList={cycle.fixedList} varList={cycle.varList} />}
      {isCardVisible('cc.categoryBreakdown') && (
        <CategoryBreakdown
          fixedList={cycle.fixedList} varList={cycle.varList} cardId={cardId} ym={ym} onUpdate={refresh}
          prevFixedList={cycle.prevFixedList} prevVarList={cycle.prevVarList}
        />
      )}
      {isCardVisible('cc.yearly') && <YearlySummary year={year} cardId={cardId} version={rev} />}

      {/* 見出しの＋。日付は今日から始め、入れた日付の請求月に保存する。固定費は見ている月から
          始める（空のまま保存すると、締めの済んだ過去の月にまで足される） */}
      {adding && (
        <ExpenseDialog
          open isFixed={adding === 'fixed'} title={adding === 'fixed' ? '固定費を追加' : '変動費を追加'}
          initial={adding === 'fixed' ? { startYm: ym } : { date: todayStr() }}
          categories={categories} cardId={cardId} viewYm={ym}
          onClose={() => setAdding(null)} onSave={adding === 'fixed' ? addFixed : addVar}
        />
      )}
      {editor}
      <CategoryDialog
        open={catDlgOpen} onClose={() => setCatDlgOpen(false)}
        categories={categories} onChange={changeCategories}
      />

      <Fab
        color="primary" aria-label="支出を追加" onClick={() => setScreen({ open: true, prefill: null })}
        sx={{
          position: 'fixed', bottom: 'calc(88px + env(safe-area-inset-bottom))', right: 16, zIndex: 200,
          transition: 'transform .15s ease', '&:active': { transform: 'scale(0.9)' },
        }}
      >
        <AddIcon />
      </Fab>
      <AddExpenseScreen
        open={screen.open} prefill={screen.prefill} onClose={closeScreen} onSave={saveFromScreen}
        categories={categories} defaultDate={todayStr()} onEditCategories={openCategoryDialog} currentCardId={cardId}
      />

      <Menu open={!!sortMenuAt} anchorEl={sortMenuAt} onClose={() => setSortMenuAt(null)}>
        {VAR_SORTS.map((s) => (
          <MenuItem key={s.value} selected={s.value === varSort} onClick={() => pickSort(s.value)} sx={{ fontSize: 14 }}>
            {s.label}
          </MenuItem>
        ))}
      </Menu>
    </Box>
  )
}
