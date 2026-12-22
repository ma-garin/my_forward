import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, IconButton, InputBase, MenuItem, Modal, Select, Stack, Typography } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import SettingsIcon from '@mui/icons-material/Settings'
import { CalcPad } from './AmountField'
import CardChips, { ToggleChip } from './CardChips'
import RemainingHint from './RemainingHint'
import { fmtExpr, parseAmount, pendingOp } from '../utils/amount'
import { SPEND_TYPES, SPEND_TYPE_COLORS, billingYmForCard } from '../utils/ccStorage'
import { toDateStr, todayStr } from '../utils/date'
import { defaultExpenseCategory, fmt } from '../utils/finance'
import { recentNames, recentPayees, suggestFromPayee } from '../utils/payeeMemory'
import { looksLikeTransfer } from '../utils/transfer'
import { trySave } from '../utils/trySave'
import { pushScreen } from '../utils/useAndroidBack'

// レンダーごとに作り直さない静的スタイル・定数
const IROW       = { display: 'flex', alignItems: 'center', px: 2, minHeight: 52, borderBottom: '1px solid var(--surface-muted)' }
const IROW_GAP   = { ...IROW, gap: 1 }
const ILABEL     = { fontSize: 13, color: 'text.secondary', width: 56, flexShrink: 0 }
const IVALUE     = { flex: 1, minWidth: 0, fontSize: 15 }
// 候補は 1 行に並べて横に送る。折り返すと入力のたびに下の欄が上下に動く
const ISUGG_BOX  = { px: 2, py: 0.75, display: 'flex', gap: 1, overflowX: 'auto', borderBottom: '1px solid var(--surface-muted)' }
const DATE_INPUT = {
  position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer',
  margin: 0, padding: 0, border: 0,
}
const SUGGESTIONS = 8

// 切り替えの隣の残り（360px 幅で約 150px）に、10 桁まで切れずに収まる大きさ
const amountSize = (n) => (n >= 1e8 ? 18 : n >= 1e6 ? 22 : 32)

const fmtD = (d) => { const [y, m, day] = d.split('-'); return `${y}/${m}/${day}` }

const daysAgo = (n) => {
  const d = new Date()
  return toDateStr(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n))
}

// 透明な日付欄を行に重ねてあるので、文字の上を押しても選択画面が開くようにする。
// showPicker が無い・使えない環境では、日付欄そのものの動きに任せる
const openPicker = (e) => {
  try {
    e.currentTarget.showPicker()
    e.preventDefault()
  } catch {
    // 日付欄の既定の動きに任せる
  }
}

const pick = (all, typed) => all
  .filter((x) => x !== typed && x.toLowerCase().includes(typed.toLowerCase()))
  .slice(0, SUGGESTIONS)

// 候補を押したときに入力欄の blur を起こさない。先に blur が走ると、打ちかけの
// 文字で思い出した別の支払先の内容が入ってしまう
const keepFocus = (e) => e.preventDefault()

/**
 * 支出を追加する全画面。
 *
 * 入力中の内容は AddExpenseForm が持ち、開いている間だけ存在する。開き直すと
 * 必ずまっさらから始まり、開いている間に親の値（カテゴリの一覧など）が
 * 変わっても、打った内容は消えない。
 *
 * Modal に載せるのは、下で開いているダイアログや設定より必ず手前に出し、
 * フォーカスもこちらで持つため。
 *
 * @param {(p: { cardId: string, item: object }) => (boolean|void)} props.onSave
 *   例外を投げるか false を返したら、閉じずに入力を残す
 */
export default function AddExpenseScreen({ open, prefill, ...props }) {
  // 開いている最中に共有シート等から別の内容が届いたら、その内容で作り直す
  const [shown, setShown] = useState({ prefill, no: 0 })
  if (shown.prefill !== prefill) setShown({ prefill, no: shown.no + 1 })

  if (!open) return null
  return <AddExpenseForm key={shown.no} prefill={prefill} {...props} />
}

function AddExpenseForm({ prefill, onClose, onSave, categories, defaultDate, currentCardId, onEditCategories }) {
  // 支払先まで分かって開いたときは、最初から前回の内容を思い出しておく
  const [recalled] = useState(() => suggestFromPayee(prefill?.payee))

  const [amount,   setAmount]   = useState(prefill?.amount ?? '')
  const [pickedCategory, setCategory] = useState(recalled?.category ?? '')
  const [date,     setDate]     = useState(defaultDate ?? '')
  const [payee,    setPayee]    = useState(prefill?.payee ?? '')
  const [name,     setName]     = useState(prefill?.name || recalled?.name || '')
  const [cardId,   setCardId]   = useState(currentCardId)
  const [spendType, setSpendType] = useState(SPEND_TYPES.includes(recalled?.spendType) ? recalled.spendType : SPEND_TYPES[0])
  // 連続入力: 保存しても閉じず、次の 1 件を続けて入れる
  const [keepOpen,   setKeepOpen]   = useState(false)
  // 返金（sign=1）。集計でマイナス扱いになる
  const [refund,     setRefund]     = useState(false)
  // 振替（チャージなど）。自分で選ぶまでは支払先・項目名から決める
  const [pickedTransfer, setPickedTransfer] = useState(null)
  const transfer = pickedTransfer ?? looksLikeTransfer(payee, name)
  const [savedCount, setSavedCount] = useState(0)
  // 保存を押したときに見つかった問題（'amount' | 'failed'）
  const [problem,    setProblem]    = useState(null)

  // 消されたカテゴリを選んだままにしない（画面の表示と保存する値を必ず揃える）
  const category = categories.includes(pickedCategory) ? pickedCategory : defaultExpenseCategory(categories)

  // 自分で選び直した項目は支払先による補完で上書きしない（選択を勝手に消さない）
  const touchedRef = useRef({ category: false, spendType: false, name: !!prefill?.name })

  // 候補は登録済みの支出から出す。保存のたびに読み直すので、いま入れた支払先も
  // 次の 1 件の候補に出る
  const [history, setHistory] = useState(() => ({ payees: recentPayees(), names: recentNames() }))
  const payeeSugg = useMemo(() => pick(history.payees, payee), [history, payee])
  const nameSugg  = useMemo(() => pick(history.names, name), [history, name])
  // 項目名の候補は、支払先の候補（押せば項目名まで埋まる）が無いときと、欄に触れたときだけ。
  // 2 段とも出しておくと、電卓の上に残る高さでは日付やカードが隠れる
  const [nameFocused, setNameFocused] = useState(false)
  const showNameSugg = nameSugg.length > 0 && (nameFocused || payeeSugg.length === 0)

  // 支払先を入れたら、前に同じ相手で登録した内容を埋める
  const applyPayeeMeta = useCallback((value) => {
    const meta = suggestFromPayee(value)
    if (!meta) return
    const touched = touchedRef.current
    if (!touched.category) setCategory(meta.category)
    if (!touched.spendType && SPEND_TYPES.includes(meta.spendType)) setSpendType(meta.spendType)
    // 自分で入れた項目名は上書きしない（思い出した内容で消さない）
    setName((prev) => (touched.name && prev.trim() ? prev : meta.name))
  }, [])

  // 戻るキーで閉じられるように履歴を 1 段積む。開いている間に 1 回だけ
  // （親の再レンダーのたびに積むと、閉じても前の画面に戻れない）
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })
  useEffect(() => {
    if (!window.history.state?.addExpenseOpen) pushScreen({ addExpenseOpen: true })
    // この画面の上に重ねた画面が閉じただけなら、まだ自分の段にいる
    const handlePop = () => { if (!window.history.state?.addExpenseOpen) onCloseRef.current() }
    window.addEventListener('popstate', handlePop)
    return () => window.removeEventListener('popstate', handlePop)
  }, [])

  const doClose = useCallback(() => {
    if (window.history.state?.addExpenseOpen) window.history.back()
    else onCloseRef.current()
  }, [])

  // 電卓の 1 タップごとに doSave の参照が変わると CalcPad 全体が再レンダーされる。
  // 最新の入力値は ref から読み、ハンドラの参照は固定する。
  // ref の更新はコミット後（キー押下より必ず前）に行う。
  const formRef = useRef({})
  const amountRef = useRef(amount)
  useEffect(() => {
    formRef.current = { amount, payee, name, cardId, category, date, spendType, keepOpen, refund, transfer, onSave }
    amountRef.current = amount
  })
  const dateRowRef = useRef(null)
  // 保存した回。続けて 2 回押されても 2 件入れない
  const savedRef = useRef({ done: false, at: 0 })

  const doSave = useCallback(() => {
    const f = formRef.current
    const saved = savedRef.current
    // 閉じる処理（履歴の back）は少し遅れて効くので、その間の 2 回目を捨てる
    if (saved.done) return
    const a = parseAmount(f.amount)
    if (a <= 0) {
      // 連続入力で保存した直後の 2 回目。欄はもう空なので、理由を出すと驚かせる
      if (f.amount === '' && Date.now() - saved.at < 600) return
      setProblem('amount')
      return
    }
    // 理由は日付・カードの欄の下にいつも出ている。見えるところまで戻す
    if (!f.date || !f.cardId) {
      dateRowRef.current?.scrollIntoView?.({ block: 'start' })
      return
    }
    const ok = trySave(() => f.onSave({
      cardId: f.cardId,
      item: {
        name: f.name.trim() || f.category, payee: f.payee.trim(), amount: a, category: f.category,
        date: f.date, spendType: f.spendType, sign: f.refund ? 1 : undefined,
        transfer: f.transfer || undefined,
      },
    }))
    if (!ok) { setProblem('failed'); return }

    setProblem(null)
    saved.at = Date.now()
    if (f.keepOpen) {
      // 1 件ぶんだけ空にする。日付・カード・分類は次の 1 件でもたいてい同じなので残す。
      // 返金は稀なので引き継がない（返金のあとの普通の支出まで返金で入る事故を防ぐ）
      setAmount(''); setPayee(''); setName(''); setRefund(false); setPickedTransfer(null)
      touchedRef.current = { category: false, spendType: false, name: false }
      setHistory({ payees: recentPayees(), names: recentNames() })
      setSavedCount((n) => n + 1)
      return
    }
    saved.done = true
    doClose()
  }, [doClose])

  // 金額（電卓）以外のフォームは amount に依存しない。
  // メモ化して、キー入力ごとに Select / InputBase / 候補チップまで
  // 再レンダーされるのを防ぐ（体感の入力遅れの主因）。
  const formArea = useMemo(() => (
    // 余りの高さはフォームに持たせる。どこも伸びないと余白が最下部に落ちて
    // 電卓が宙に浮き、キーが親指の届く位置から外れる（実測で 128px 余っていた）
    <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', bgcolor: 'var(--bg-paper)', borderBottom: '1px solid var(--divider)' }}>

      {/* 日付。行の文字に本物の日付欄を重ね、指でもキーボードでも読み上げでも触れるようにする */}
      <Box ref={dateRowRef} sx={IROW_GAP}>
        <Box sx={{ position: 'relative', flex: 1, minWidth: 0, minHeight: 52, display: 'flex', alignItems: 'center',
          '&:focus-within': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
          <Typography sx={{ ...ILABEL, mr: 1 }} aria-hidden>日付</Typography>
          <Typography sx={{ ...IVALUE, color: date ? 'text.primary' : 'error.main' }} aria-hidden>
            {date ? fmtD(date) : '日付を選んでください'}
          </Typography>
          <input type="date" aria-label="日付" aria-invalid={!date} value={date} style={DATE_INPUT}
            onClick={openPicker} onChange={(e) => setDate(e.target.value)} />
        </Box>
        <ToggleChip selected={date === daysAgo(1)} onClick={() => setDate(daysAgo(1))}>昨日</ToggleChip>
        <ToggleChip selected={date === todayStr()} onClick={() => setDate(todayStr())}>今日</ToggleChip>
      </Box>

      {/* 支払い元。見れば分かるので見出しは付けず、5 枚が 1 段に入る幅を取る */}
      <Box sx={{ ...IROW, flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', py: 1 }}>
        <CardChips value={cardId} onChange={setCardId} />
        {!cardId && (
          <Typography sx={{ fontSize: 12, color: 'error.main' }}>
            支払い元を選んでください（設定 → カード設定 で追加できます）
          </Typography>
        )}
      </Box>

      {/* 分類 */}
      <Box sx={IROW_GAP}>
        <Typography sx={ILABEL}>分類</Typography>
        <Select
          value={category}
          onChange={e => { touchedRef.current.category = true; setCategory(e.target.value) }}
          variant="standard"
          disableUnderline
          inputProps={{ 'aria-label': '分類' }}
          sx={IVALUE}
        >
          {(categories.length ? categories : [category]).map(cat => <MenuItem key={cat} value={cat}>{cat}</MenuItem>)}
        </Select>
        <IconButton aria-label="カテゴリ設定" onClick={onEditCategories} sx={{ width: 40, height: 40 }}>
          <SettingsIcon sx={{ fontSize: 18, color: 'text.secondary' }} />
        </IconButton>
      </Box>

      {/* 消費分類 */}
      <Box sx={IROW_GAP}>
        <Typography sx={ILABEL}>消費分類</Typography>
        <Stack direction="row" gap={1} role="group" aria-label="消費分類">
          {SPEND_TYPES.map(t => (
            <ToggleChip key={t} selected={spendType === t} color={SPEND_TYPE_COLORS[t]}
              onClick={() => { touchedRef.current.spendType = true; setSpendType(t) }}>{t}</ToggleChip>
          ))}
        </Stack>
      </Box>

      {/* 支払先 */}
      <Box sx={IROW_GAP}>
        <Typography sx={ILABEL}>支払先</Typography>
        <InputBase fullWidth placeholder="省略可" value={payee} inputProps={{ 'aria-label': '支払先' }}
          onChange={e => setPayee(e.target.value)}
          onBlur={e => applyPayeeMeta(e.target.value)}
          sx={IVALUE} />
      </Box>
      {payeeSugg.length > 0 && (
        <Box sx={ISUGG_BOX} role="group" aria-label="最近の支払先">
          {payeeSugg.map(s => (
            <ToggleChip key={s} onMouseDown={keepFocus} onClick={() => { setPayee(s); applyPayeeMeta(s) }}>{s}</ToggleChip>
          ))}
        </Box>
      )}

      {/* 項目名 */}
      <Box sx={IROW_GAP}>
        <Typography sx={ILABEL}>項目名</Typography>
        <InputBase fullWidth placeholder={`省略可（${category}になります）`} value={name} inputProps={{ 'aria-label': '項目名' }}
          onChange={e => { touchedRef.current.name = true; setName(e.target.value) }}
          onFocus={() => setNameFocused(true)} onBlur={() => setNameFocused(false)}
          sx={IVALUE} />
      </Box>
      {showNameSugg && (
        <Box sx={ISUGG_BOX} role="group" aria-label="最近の項目名">
          {nameSugg.map(s => (
            <ToggleChip key={s} onMouseDown={keepFocus}
              onClick={() => { touchedRef.current.name = true; setName(s) }}>{s}</ToggleChip>
          ))}
        </Box>
      )}
    </Box>
  ), [date, cardId, category, categories, spendType, payee, name, payeeSugg, nameSugg, showNameSugg, onEditCategories, applyPayeeMeta])

  const value = parseAmount(amount)
  const expr = fmtExpr(amount)
  const yenSign = refund || value < 0 ? '−¥' : '¥'

  return (
    // 電卓が下端に付くので、ホームバーの下に最下段のキーが潜らないよう余白を取る。
    // 高さに --kb-inset（キーボードで WebView が縮んだ分）を足し戻すと、
    // キーボードが出てもこの画面は元の高さのまま＝上に重なるだけになる。
    // 足さないと電卓もフォームも潰れる（useKeyboardInset.js）
    <Modal open hideBackdrop disableScrollLock onClose={doClose}>
    <Box role="dialog" aria-modal aria-label="支出を追加" tabIndex={-1} sx={{ position: 'fixed', top: 0, left: 0, right: 0, height: 'calc(100% + var(--kb-inset, 0px))',
      outline: 'none', bgcolor: 'var(--surface-subtle)', display: 'flex', flexDirection: 'column',
      maxWidth: 600, mx: 'auto', pb: 'env(safe-area-inset-bottom)' }}>

      {/* ヘッダー（上はステータスバーに潜らないよう余白を取る） */}
      <Box sx={{ bgcolor: 'var(--surface-header)', color: '#fff', px: 1, display: 'flex', alignItems: 'center',
        minHeight: 56, flexShrink: 0, pt: 'env(safe-area-inset-top)' }}>
        <IconButton onClick={doClose} aria-label="閉じる" sx={{ color: '#fff' }}>
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="subtitle1" fontWeight={600} sx={{ flex: 1, textAlign: 'center' }}>支出を追加</Typography>
        {/* 金額が無くても押せる。押せないだけだと、何が足りないのか分からない */}
        <Button onClick={doSave} sx={{ color: '#fff', fontWeight: 700, opacity: value > 0 ? 1 : 0.6 }}>
          保存
        </Button>
      </Box>

      {/* フォーム（スクロール可）— amount に依存しないためメモ化済み */}
      {formArea}

      {/* 金額ディスプレイ（左は連続入力の切り替え。空いている場所なので行が増えない） */}
      <Box sx={{ bgcolor: 'var(--surface-header)', color: '#fff', px: 2, py: 0.75, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <Stack direction="row" alignItems="center" gap={0.75} sx={{ flexShrink: 0, position: 'relative' }}>
          <HeaderToggle on={keepOpen} color="#4fc3f7" tint="rgba(79,195,247,.18)" onClick={() => setKeepOpen(v => !v)}>
            連続入力
          </HeaderToggle>
          <HeaderToggle on={refund} color="#ef9a9a" tint="rgba(239,154,154,.18)" onClick={() => setRefund(v => !v)}>
            返金
          </HeaderToggle>
          <HeaderToggle on={transfer} color="#a5d6a7" tint="rgba(165,214,167,.18)" onClick={() => setPickedTransfer(!transfer)}>
            振替
          </HeaderToggle>
        </Stack>
        <Box sx={{ minWidth: 0, textAlign: 'right' }}>
          <Typography noWrap sx={{ fontSize: 12, minHeight: 18, color: 'rgba(255,255,255,.75)' }}>
            {expr || (savedCount > 0 ? `${savedCount}件追加しました` : '')}
          </Typography>
          <Typography noWrap data-testid="amount-display"
            sx={{ fontSize: amountSize(Math.abs(value)), fontWeight: 700, fontVariantNumeric: 'tabular-nums', lineHeight: '40px' }}>
            <Box component="span" sx={{ color: refund ? '#ef9a9a' : 'rgba(255,255,255,.6)', fontSize: 18, fontWeight: 400, mr: 0.5 }}>{yenSign}</Box>
            {fmt(Math.abs(value))}
          </Typography>
        </Box>
      </Box>

      {/* 保存できない理由と、この後の残り */}
      <Box sx={{ px: 2, py: 0.5, flexShrink: 0, bgcolor: 'var(--bg-paper)', '&:empty': { display: 'none' } }}>
        {problem === 'amount' && value <= 0 && (
          <Typography role="alert" sx={{ fontSize: 12, color: 'error.main' }}>金額を入れると保存できます</Typography>
        )}
        {problem === 'failed' && (
          <Typography role="alert" sx={{ fontSize: 12, color: 'error.main' }}>保存できませんでした。入力した内容は残っています</Typography>
        )}
        {transfer && (
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>チャージ・移動（数えない）</Typography>
        )}
        {date && cardId && (
          <RemainingHint oneLine key={savedCount} cardId={cardId} ym={billingYmForCard(date, cardId)}
            category={category} amount={value} sign={refund ? 1 : undefined} transfer={transfer} date={date} />
        )}
      </Box>

      {/* 電卓 */}
      <CalcPad valueRef={amountRef} onChange={setAmount} onConfirm={doSave} activeOp={pendingOp(amount)}
        dim={value <= 0} confirmLabel="保存" />
    </Box>
    </Modal>
  )
}

// 暗い帯の上に置く切り替え
function HeaderToggle({ on, color, tint, onClick, children }) {
  return (
    <Box component="button" type="button" aria-pressed={on} onClick={onClick}
      sx={{
        px: 1, minHeight: 40, borderRadius: 2, cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap',
        fontFamily: 'inherit', border: '1px solid', borderColor: on ? color : 'rgba(255,255,255,.35)',
        bgcolor: on ? tint : 'transparent', color: on ? color : 'rgba(255,255,255,.75)', fontWeight: on ? 700 : 400,
      }}>
      {children}
    </Box>
  )
}
