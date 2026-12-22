import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Box, Button, Chip, IconButton, InputBase, MenuItem, Select, Stack, Typography,
} from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import SettingsIcon from '@mui/icons-material/Settings'
import { CalcPad, parseAmount } from './AmountField'
import CardChips from './CardChips'
import { SPEND_TYPES, SPEND_TYPE_COLORS } from '../utils/ccStorage'
import { defaultExpenseCategory, fmt } from '../utils/finance'
import { suggestFromPayee } from '../utils/payeeMemory'
import { pushScreen } from '../utils/useAndroidBack'

function loadHistory(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

function addToHistory(key, value) {
  const text = value.trim()
  if (!text) return
  try {
    const next = [text, ...loadHistory(key).filter((x) => x !== text)].slice(0, 20)
    localStorage.setItem(key, JSON.stringify(next))
  } catch {
    // 履歴候補は補助機能なので、保存失敗時も入力処理は続行する
  }
}

// AddExpenseScreen で使う静的定数（レンダーごとに作り直さない）
const HIDDEN_DATE_STYLE = { position: 'fixed', opacity: 0, pointerEvents: 'none', width: 1, height: 1, top: '-100px' }

// レンダーごとに作り直さない静的スタイル・定数
const IROW       = { display: 'flex', alignItems: 'center', px: 2, minHeight: 52, borderBottom: '1px solid var(--surface-muted)' }
const IROW_TAP   = { ...IROW, cursor: 'pointer' }
const IROW_GAP   = { ...IROW, gap: 1 }
const ILABEL     = { fontSize: 13, color: '#757575', width: 56, flexShrink: 0 }
const IVALUE     = { flex: 1, fontSize: 15 }
const ISUGG_CHIP = { fontSize: 11, height: 22, bgcolor: '#f0f4f8', cursor: 'pointer' }
const ISUGG_BOX  = { px: 2, pb: 1, display: 'flex', flexWrap: 'wrap', gap: 0.5, bgcolor: 'var(--bg-paper)', borderBottom: '1px solid var(--surface-muted)' }

const fmtD = (d) => { const [y, m, day] = d.split('-'); return `${y}/${m}/${day}` }

export default function AddExpenseScreen({ open, prefill, onClose, onSave, categories, defaultDate, currentCardId, onEditCategories }) {
  const [amount,   setAmount]   = useState('')
  const [category, setCategory] = useState(() => defaultExpenseCategory(categories))
  const [date,     setDate]     = useState(defaultDate)
  const [payee,    setPayee]    = useState('')
  const [name,     setName]     = useState('')
  const [cardId,   setCardId]   = useState(currentCardId)
  const [spendType, setSpendType] = useState('消費')
  // 履歴は開くたび・保存するたびに読み直す。マウント時に 1 回だけ読むと、
  // 追加したばかりの支払先が次の入力の候補に出てこない（再読み込みまで出ない）。
  const [payeeHistory, setPayeeHistory] = useState(() => loadHistory('cc_payee_history'))
  const [nameHistory,  setNameHistory]  = useState(() => loadHistory('cc_name_history'))
  const refreshHistories = useCallback(() => {
    setPayeeHistory(loadHistory('cc_payee_history'))
    setNameHistory(loadHistory('cc_name_history'))
  }, [])
  // 連続入力: 保存しても閉じず、次の 1 件を続けて入れる
  const [keepOpen,   setKeepOpen]   = useState(false)
  // 返金（sign=1）。集計でマイナス扱いになる
  const [refund,     setRefund]     = useState(false)
  const [savedCount, setSavedCount] = useState(0)
  const dateRef = useRef(null)

  // 自分で選び直した項目は支払先による補完で上書きしない（選択を勝手に消さない）
  const catTouchedRef   = useRef(false)
  const spendTouchedRef = useRef(false)

  const payeeSugg = useMemo(() => payee
    ? payeeHistory.filter(x => x.toLowerCase().includes(payee.toLowerCase()) && x !== payee).slice(0, 5)
    : payeeHistory.slice(0, 5), [payee, payeeHistory])
  const nameSugg = useMemo(() => name
    ? nameHistory.filter(x => x.toLowerCase().includes(name.toLowerCase()) && x !== name).slice(0, 5)
    : nameHistory.slice(0, 5), [name, nameHistory])

  // 支払先を入れたら、前に同じ相手で登録した内容を埋める。
  // 消したカテゴリが残っていることがあるので、今あるカテゴリのときだけ反映する。
  const applyPayeeMeta = useCallback((value) => {
    const meta = suggestFromPayee(value)
    if (!meta) return
    if (!catTouchedRef.current && categories.includes(meta.category)) setCategory(meta.category)
    if (!spendTouchedRef.current && SPEND_TYPES.includes(meta.spendType)) setSpendType(meta.spendType)
    // 入力済みの項目名は上書きしない（思い出した内容で消さない）
    setName((prev) => prev.trim() ? prev : meta.name ?? '')
  }, [categories])

  useEffect(() => {
    if (open) {
      // ショートカット・共有シートから開いたときは分かっている範囲を埋めておく
      setAmount(prefill?.amount ?? ''); setPayee(prefill?.payee ?? ''); setName(prefill?.name ?? '')
      setRefund(false)
      setCategory(defaultExpenseCategory(categories))
      setSpendType('消費')
      setDate(defaultDate); setCardId(currentCardId)
      setSavedCount(0)
      refreshHistories()
      catTouchedRef.current = false
      spendTouchedRef.current = false
      pushScreen({ addExpenseOpen: true })
      const handlePop = () => onClose()
      window.addEventListener('popstate', handlePop)
      return () => window.removeEventListener('popstate', handlePop)
    }
  }, [open, prefill, defaultDate, currentCardId, categories, onClose, refreshHistories])

  const doClose = useCallback(() => {
    if (window.history.state?.addExpenseOpen) window.history.back()
    else onClose()
  }, [onClose])

  // 電卓の 1 タップごとに doSave の参照が変わると CalcPad 全体が再レンダーされる。
  // 最新の入力値は ref から読み、ハンドラの参照は固定する。
  // ref の更新はコミット後（キー押下より必ず前）に行う。
  const formRef = useRef({})
  useEffect(() => {
    formRef.current = { amount, payee, name, cardId, category, date, spendType, keepOpen, refund }
  })

  // CalcPad へは値を ref で渡す（prop で渡すと 1 タップごとに memo が外れる）。
  const amountRef = useRef(amount)
  useEffect(() => { amountRef.current = amount })

  const doSave = useCallback(() => {
    const f = formRef.current
    const a = parseAmount(f.amount)
    if (a <= 0) return
    if (f.payee.trim()) addToHistory('cc_payee_history', f.payee.trim())
    if (f.name.trim())  addToHistory('cc_name_history',  f.name.trim())
    onSave({ cardId: f.cardId, item: { name: f.name.trim() || f.category, payee: f.payee.trim(), amount: a, category: f.category, date: f.date, spendType: f.spendType, sign: f.refund ? 1 : undefined } })
    if (f.keepOpen) {
      // 1 件ぶんだけ空にする。日付・カード・分類は次の 1 件でもたいてい同じなので残す。
      // 返金は稀なので引き継がない（返金のあとの普通の支出まで返金で入る事故を防ぐ）
      setAmount(''); setPayee(''); setName(''); setRefund(false)
      catTouchedRef.current = false
      spendTouchedRef.current = false
      refreshHistories()
      setSavedCount((n) => n + 1)
      return
    }
    doClose()
  }, [onSave, doClose, refreshHistories])

  // 金額（電卓）以外のフォームは amount に依存しない。
  // メモ化して、キー入力ごとに Select / InputBase / 候補チップまで
  // 再レンダーされるのを防ぐ（体感の入力遅れの主因）。
  // 閉じている間は組み立てない（親の再レンダーごとに 90 行分の JSX を作り直さない）
  const formArea = useMemo(() => !open ? null : (
    // 余りの高さはフォームに持たせる。どこも伸びないと余白が最下部に落ちて
    // 電卓が宙に浮き、キーが親指の届く位置から外れる（実測で 128px 余っていた）
    <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', bgcolor: 'var(--bg-paper)', borderBottom: '1px solid var(--divider)' }}>

      {/* 日付 */}
      <Box sx={IROW_TAP} onClick={() => dateRef.current?.click()}>
        <Typography sx={ILABEL}>日付</Typography>
        <Typography sx={IVALUE}>{fmtD(date)}</Typography>
        <input ref={dateRef} type="date" value={date} onChange={e => setDate(e.target.value)}
          style={HIDDEN_DATE_STYLE} />
      </Box>

      {/* カード */}
      <Box sx={IROW}>
        <Typography sx={ILABEL}>カード</Typography>
        <CardChips value={cardId} onChange={setCardId} />
      </Box>

      {/* 分類 */}
      <Box sx={IROW}>
        <Typography sx={ILABEL}>分類</Typography>
        <Select
          value={categories.includes(category) ? category : (categories[0] ?? '')}
          onChange={e => { catTouchedRef.current = true; setCategory(e.target.value) }}
          variant="standard"
          disableUnderline
          sx={IVALUE}
        >
          {categories.map(cat => <MenuItem key={cat} value={cat}>{cat}</MenuItem>)}
        </Select>
        <IconButton size="small" aria-label="カテゴリ設定" onClick={onEditCategories} sx={{ p: 0.75 }}>
          <SettingsIcon sx={{ fontSize: 14, color: 'text.disabled' }} />
        </IconButton>
      </Box>

      {/* 消費分類 */}
      <Box sx={IROW_GAP}>
        <Typography sx={ILABEL}>消費分類</Typography>
        <Stack direction="row" gap={0.75}>
          {SPEND_TYPES.map(t => (
            <Box key={t} onClick={() => { spendTouchedRef.current = true; setSpendType(t) }} sx={{
              px: 1.25, py: 0.4, borderRadius: 2, cursor: 'pointer', fontSize: 13, userSelect: 'none',
              bgcolor: spendType === t ? SPEND_TYPE_COLORS[t] : 'var(--surface-line)',
              color: spendType === t ? '#fff' : '#757575',
              fontWeight: spendType === t ? 700 : 400,
            }}>{t}</Box>
          ))}
        </Stack>
      </Box>

      {/* 支払先 */}
      <Box sx={IROW}>
        <Typography sx={ILABEL}>支払先</Typography>
        <InputBase fullWidth placeholder="省略可" value={payee}
          onChange={e => setPayee(e.target.value)}
          onBlur={e => applyPayeeMeta(e.target.value)}
          sx={IVALUE} />
      </Box>
      {payeeSugg.length > 0 && (
        <Box sx={ISUGG_BOX}>
          {payeeSugg.map(s => (
            <Chip key={s} label={s} size="small"
              onPointerDown={() => { setPayee(s); applyPayeeMeta(s) }} sx={ISUGG_CHIP} />
          ))}
        </Box>
      )}

      {/* 項目名 */}
      <Box sx={IROW}>
        <Typography sx={ILABEL}>項目名</Typography>
        <InputBase fullWidth placeholder="省略可" value={name}
          onChange={e => setName(e.target.value)}
          sx={IVALUE} />
      </Box>
      {nameSugg.length > 0 && (
        <Box sx={ISUGG_BOX}>
          {nameSugg.map(s => (
            <Chip key={s} label={s} size="small" onPointerDown={() => setName(s)} sx={ISUGG_CHIP} />
          ))}
        </Box>
      )}
    </Box>
  ), [open, date, cardId, category, categories, spendType, payee, name,
      payeeSugg, nameSugg, onEditCategories, applyPayeeMeta])

  if (!open) return null

  return (
    // 電卓が下端に付くので、ホームバーの下に最下段のキーが潜らないよう余白を取る。
    // 高さに --kb-inset（キーボードで WebView が縮んだ分）を足し戻すと、
    // キーボードが出てもこの画面は元の高さのまま＝上に重なるだけになる。
    // 足さないと電卓もフォームも潰れる（useKeyboardInset.js）
    <Box sx={{ position: 'fixed', top: 0, left: 0, right: 0, height: 'calc(100% + var(--kb-inset, 0px))',
      zIndex: 1300, bgcolor: 'var(--surface-subtle)', display: 'flex', flexDirection: 'column',
      maxWidth: 600, mx: 'auto', pb: 'env(safe-area-inset-bottom)' }}>

      {/* ヘッダー（上はステータスバーに潜らないよう余白を取る） */}
      <Box sx={{ bgcolor: 'var(--surface-header)', color: '#fff', px: 1, display: 'flex', alignItems: 'center',
        minHeight: 56, flexShrink: 0, pt: 'env(safe-area-inset-top)' }}>
        <IconButton onClick={doClose} sx={{ color: '#fff' }}>
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="subtitle1" fontWeight={600} sx={{ flex: 1, textAlign: 'center' }}>支出を追加</Typography>
        <Button onClick={doSave} disabled={parseAmount(amount) <= 0}
          sx={{ color: '#fff', fontWeight: 700, opacity: parseAmount(amount) > 0 ? 1 : 0.5 }}>
          保存
        </Button>
      </Box>

      {/* フォーム（スクロール可）— amount に依存しないためメモ化済み */}
      {formArea}

      {/* 金額ディスプレイ（左は連続入力の切り替え。空いている場所なので行が増えない） */}
      <Box sx={{ bgcolor: '#263238', px: 2, py: 1, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0 }}>
          <Box component="button" type="button" aria-pressed={keepOpen}
            onClick={() => setKeepOpen(v => !v)}
            sx={{
              px: 1.25, py: 0.75, borderRadius: 2, cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap',
              fontFamily: 'inherit', border: '1px solid',
              borderColor: keepOpen ? '#4fc3f7' : 'rgba(255,255,255,.25)',
              bgcolor: keepOpen ? 'rgba(79,195,247,.18)' : 'transparent',
              color: keepOpen ? '#4fc3f7' : 'rgba(255,255,255,.6)',
              fontWeight: keepOpen ? 700 : 400,
            }}>
            連続入力
          </Box>
          <Box component="button" type="button" aria-pressed={refund}
            onClick={() => setRefund(v => !v)}
            sx={{
              px: 1.25, py: 0.75, borderRadius: 2, cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap',
              fontFamily: 'inherit', border: '1px solid',
              borderColor: refund ? '#ef9a9a' : 'rgba(255,255,255,.25)',
              bgcolor: refund ? 'rgba(239,154,154,.18)' : 'transparent',
              color: refund ? '#ef9a9a' : 'rgba(255,255,255,.6)',
              fontWeight: refund ? 700 : 400,
            }}>
            返金
          </Box>
          {savedCount > 0 && (
            <Typography sx={{ fontSize: 11, color: 'rgba(255,255,255,.5)', whiteSpace: 'nowrap' }}>
              {savedCount}件追加
            </Typography>
          )}
        </Stack>
        <Stack direction="row" alignItems="baseline" gap={0.5} sx={{ flexShrink: 0 }}>
          <Typography sx={{ color: refund ? '#ef9a9a' : 'rgba(255,255,255,.5)', fontSize: 18, mr: 0.5 }}>{refund ? '−¥' : '¥'}</Typography>
          <Typography sx={{ color: '#fff', fontSize: 34, fontWeight: 700, fontVariantNumeric: 'tabular-nums', minHeight: 40 }}>
            {parseAmount(amount) > 0 ? fmt(parseAmount(amount)) : '0'}
          </Typography>
        </Stack>
      </Box>

      {/* 電卓 */}
      <CalcPad valueRef={amountRef} onChange={setAmount} onConfirm={doSave}
        disabled={parseAmount(amount) <= 0} confirmLabel="保存" />
    </Box>
  )
}
