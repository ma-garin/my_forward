import { useId, useRef, useState } from 'react'
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, FormLabel, MenuItem, Radio, RadioGroup, Stack, TextField, Typography,
} from '@mui/material'
import { CARDS, SPEND_TYPES, SPEND_TYPE_COLORS, billingYmForCard } from '../utils/ccStorage'
import { ymOfDate } from '../utils/date'
import { currentBillingYm, defaultExpenseCategory, fmt } from '../utils/finance'
import { parseAmount } from '../utils/amount'
import { suggestFromPayee } from '../utils/payeeMemory'
import { trySave } from '../utils/trySave'
import AmountField from './AmountField'
import CardChips, { ToggleChip } from './CardChips'
import RemainingHint from './RemainingHint'

const SHRINK = { shrink: true }
const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1))
const BUTTON_SX = { minHeight: 40 }

const isYm = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s)

/** 「3月」。今年でなければ年も付ける */
const monthLabel = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return y === Number(ymOfDate().slice(0, 4)) ? `${m}月` : `${y}年${m}月`
}

// 固定費の繰り返しの入力に足りないもの。基準月や対象月が空のまま保存すると、
// どの月にも出てこない（＝画面から直すことも消すこともできない）項目になる
function recurrenceErrors({ recurrence, startYm, intervalMonths, baseYm, targetYm, endYm }) {
  if (recurrence === 'once') {
    return isYm(targetYm) ? {} : { targetYm: '支払う月を選んでください' }
  }
  const errors = {}
  if (recurrence === 'interval') {
    if (!/^[1-9]\d*$/.test(String(intervalMonths).trim())) errors.intervalMonths = '1 以上の数を入れてください'
    if (!isYm(baseYm)) errors.baseYm = '支払う月を 1 つ選んでください'
  } else if (startYm && !isYm(startYm)) {
    errors.startYm = '年と月を選んでください'
  }
  const first = recurrence === 'interval' ? baseYm : startYm
  if (endYm && !isYm(endYm)) errors.endYm = '年と月を選んでください'
  else if (endYm && first && endYm < first) {
    errors.endYm = `${recurrence === 'interval' ? '基準月' : '開始年月'}（${first.replace('-', '/')}）より前にはできません`
  }
  return errors
}

// 選んだ繰り返しに要る欄だけを残す。前の種類の欄は消す
function recurrenceFields({ recurrence, startYm, intervalMonths, baseYm, targetYm, endYm }) {
  const none = { startYm: undefined, intervalMonths: undefined, baseYm: undefined, targetYm: undefined, endYm: undefined }
  if (recurrence === 'once') return { ...none, recurrence, targetYm }
  if (recurrence === 'interval') {
    return { ...none, recurrence, intervalMonths: parseInt(intervalMonths, 10), baseYm, endYm: endYm || undefined }
  }
  return { ...none, recurrence: 'monthly', startYm: startYm || undefined, endYm: endYm || undefined }
}

// 金額を変えて初めて出る欄なので、画面の外に出たままだと気づかない
const revealOnMount = (el) => { el?.scrollIntoView({ block: 'nearest' }) }

function Labeled({ label, children }) {
  return (
    <Stack direction="row" alignItems="center" gap={1} role="group" aria-label={label}>
      <Typography variant="caption" aria-hidden sx={{ color: 'text.secondary', fontSize: 12, width: 52, flexShrink: 0 }}>{label}</Typography>
      {children}
    </Stack>
  )
}

/**
 * 固定費・変動費の追加と編集。画面ごとに別のフォームを持つと入力方法が
 * 食い違うので、どの画面からもこれを使う。
 *
 * @param {object} props
 * @param {(payload: object) => (boolean|void)} props.onSave 例外を投げるか false を返したら閉じない。
 *   payload は `cardId` と項目の中身。保存済みの固定費を直したときは、金額をどの月から
 *   変えるか `scope: 'from' | 'all'` も入る
 * @param {(payload: object) => (boolean|void)} [props.onDuplicate] 今の内容を新しい 1 件として保存する
 * @param {() => void} [props.onDelete]
 * @param {object} [props.initial] 保存済みの項目・通知の下書き・新規の初期値
 * @param {string} [props.viewYm] 見ている請求月。固定費の金額はこの月の額
 */
export default function ExpenseDialog(props) {
  // 開いている間だけ中身を作る。開き直すと必ず initial から始まる
  return props.open ? <ExpenseForm {...props} /> : null
}

function ExpenseForm({ onClose, onSave, onDuplicate, onDelete, initial, title, categories, cardId, isFixed = false, viewYm: givenYm }) {
  const id = useId()
  // もう記録に入っているものを直しているか。通知の下書き（source を持つ）は、id が
  // あってもまだ支出に入っていない
  const saved = !!initial?.id && !initial.source
  const viewYm = givenYm ?? currentBillingYm(CARDS[cardId]?.cutoffDay ?? 0)

  // 通知から来た下書きは支払先しか持たない。前に同じ相手で登録した内容を
  // 思い出して埋めておく（編集のときは保存済みの内容が正なので見にいかない）。
  // 開いたときの 1 回だけ。レンダーごとに引くと過去ぶんの走査が毎回走る
  const [recalled] = useState(() => (saved ? null : suggestFromPayee(initial?.payee)))

  const [card,      setCard]      = useState(cardId)
  const [name,      setName]      = useState(initial?.name || recalled?.name || '')
  const [payee,     setPayee]     = useState(initial?.payee ?? '')
  const [amount,    setAmount]    = useState(String(initial?.amount ?? ''))
  const [category,  setCategory]  = useState(initial?.category
    ?? (categories.includes(recalled?.category) ? recalled.category : defaultExpenseCategory(categories)))
  const [date,      setDate]      = useState(initial?.date ?? '')
  const [day,       setDay]       = useState(String(initial?.day ?? ''))
  const [spendType, setSpendType] = useState(initial?.spendType
    ?? (SPEND_TYPES.includes(recalled?.spendType) ? recalled.spendType : SPEND_TYPES[0]))
  const [rec, setRec] = useState({
    recurrence:     initial?.recurrence     ?? 'monthly',
    startYm:        initial?.startYm        ?? '',
    intervalMonths: initial?.intervalMonths ?? 2,
    baseYm:         initial?.baseYm         ?? '',
    targetYm:       initial?.targetYm       ?? '',
    endYm:          initial?.endYm          ?? '',
  })
  const patchRec = (key) => (e) => setRec((r) => ({ ...r, [key]: e.target.value }))
  // 返金（sign=1）。マイナス扱いで集計される。変動費のみ
  const [refund,    setRefund]    = useState(initial?.sign === 1)
  // 振替。チャージなど、家計の外にお金が出ていない行。合計から外す
  const [transfer,  setTransfer]  = useState(initial?.transfer === true)
  // 固定費の金額をどの月から変えるか
  const [scope,     setScope]     = useState('from')

  const [tried,  setTried]  = useState(false)
  const [failed, setFailed] = useState(false)
  const contentRef = useRef(null)
  // 自分で選んだ分類は、支払先からの補完で上書きしない。通知の下書きに付いてくる
  // 分類は、過去の記録から思い出したものでなければ（recalled: false）ただの初期値
  const [preset] = useState(() => !!initial?.category && initial.recalled !== false)
  const touchedRef = useRef({ category: preset, spendType: preset })
  // 保存できたあとの 2 回目（二重タップ）を捨てる
  const doneRef = useRef(false)

  const value = parseAmount(amount)
  const errors = {
    ...(card ? {} : { card: '支払い元を選んでください（設定 → カード設定 で追加できます）' }),
    ...(!isFixed && !date ? { date: '日付を選んでください' } : {}),
    ...(isFixed ? recurrenceErrors(rec) : {}),
    ...(value > 0 ? {} : { amount: '1 円以上の金額を入れてください' }),
  }
  // 開いた直後から赤くしない。保存を押したときに、足りない欄の下に理由を出す
  const shown = tried ? errors : {}
  const field = (key, hint) => ({ error: !!shown[key], helperText: shown[key] ?? hint })

  // 前の月が無い（特定月のみ・この月より後に始まった）なら、選ぶ意味が無い
  const firstYm = rec.recurrence === 'interval' ? rec.baseYm : rec.startYm
  const asksScope = isFixed && saved && value > 0 && value !== initial.amount
    && rec.recurrence !== 'once' && !(firstYm && firstYm >= viewYm)

  // 一覧から消した分類の記録でも、いま入っている分類をそのまま見せる。
  // 別の分類を表示すると、見えているものと保存されるものが食い違う
  const categoryOptions = categories.includes(category) ? categories : [category, ...categories]

  const buildPayload = () => ({
    cardId: card,
    name: name.trim() || category, payee: payee.trim(), amount: value, category,
    // 固定費は消費分類を持たない（既存データに残っていても保存時に落とす）
    ...(isFixed
      ? { spendType: undefined, day: parseInt(day, 10) || undefined, ...recurrenceFields(rec) }
      : { spendType, date, sign: refund ? 1 : undefined, transfer: transfer || undefined }),
  })

  const submit = (send) => {
    if (doneRef.current) return
    setFailed(false)
    if (Object.keys(errors).length > 0) {
      setTried(true)
      // 足りない欄が画面の外にあると、押しても何も起きないように見える
      requestAnimationFrame(() => {
        contentRef.current?.querySelector('[aria-invalid="true"]')?.scrollIntoView({ block: 'center' })
      })
      return
    }
    if (!trySave(send)) { setFailed(true); return }
    doneRef.current = true
    onClose()
  }

  const handleSave = () => submit(() => onSave({
    ...buildPayload(),
    ...(isFixed && saved ? { scope: asksScope ? scope : 'from' } : {}),
  }))

  const recallFromPayee = (text) => {
    if (saved) return
    const meta = suggestFromPayee(text)
    if (!meta) return
    if (!touchedRef.current.category && categories.includes(meta.category)) setCategory(meta.category)
    if (!touchedRef.current.spendType && SPEND_TYPES.includes(meta.spendType)) setSpendType(meta.spendType)
    setName((prev) => (prev.trim() ? prev : meta.name))
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby={`${id}-title`}>
      <DialogTitle id={`${id}-title`} sx={{ pb: 0.5, fontSize: 16 }}>{title}</DialogTitle>
      <DialogContent ref={contentRef}>
        <Stack spacing={1.5} sx={{ mt: 0.5 }}>
          {/* 支払い方法（カード）。編集時も別カードへ付け替えられる。 */}
          <Box>
            <Labeled label="カード"><CardChips value={card} onChange={setCard} /></Labeled>
            {shown.card && <Typography role="alert" sx={{ fontSize: 12, color: 'error.main', mt: 0.5 }}>{shown.card}</Typography>}
          </Box>
          {!isFixed && (
            <TextField id={`${id}-date`} label="日付" type="date" size="small" fullWidth InputLabelProps={SHRINK}
              value={date} onChange={(e) => setDate(e.target.value)} {...field('date')} />
          )}
          {isFixed && (
            <>
              <TextField id={`${id}-rec`} select label="繰り返し" size="small" fullWidth
                value={rec.recurrence} onChange={patchRec('recurrence')}>
                <MenuItem value="monthly">毎月</MenuItem>
                <MenuItem value="interval">N ヶ月ごと</MenuItem>
                <MenuItem value="once">特定月のみ</MenuItem>
              </TextField>
              <TextField id={`${id}-day`} select label="支払日" size="small" fullWidth
                InputLabelProps={SHRINK} SelectProps={{ displayEmpty: true, MenuProps: { PaperProps: { sx: { maxHeight: 320 } } } }}
                value={DAYS.includes(day) ? day : ''} onChange={(e) => setDay(e.target.value)}>
                <MenuItem value="">決めない</MenuItem>
                {DAYS.map((d) => <MenuItem key={d} value={d}>{d}日</MenuItem>)}
              </TextField>
              {rec.recurrence === 'monthly' && (
                <TextField id={`${id}-start`} label="開始年月" type="month" size="small" fullWidth InputLabelProps={SHRINK}
                  value={rec.startYm} onChange={patchRec('startYm')} {...field('startYm', '空なら、前の月にもすべて入ります')} />
              )}
              {rec.recurrence === 'interval' && (
                <Stack direction="row" spacing={1.5}>
                  <TextField id={`${id}-interval`} label="間隔（ヶ月）" type="number" size="small" sx={{ flex: 1, minWidth: 0 }}
                    inputProps={{ min: 1, inputMode: 'numeric' }}
                    value={rec.intervalMonths} onChange={patchRec('intervalMonths')}
                    {...field('intervalMonths', '例: 3 → 3ヶ月ごと')} />
                  <TextField id={`${id}-base`} label="基準月" type="month" size="small" sx={{ flex: 1, minWidth: 0 }} InputLabelProps={SHRINK}
                    value={rec.baseYm} onChange={patchRec('baseYm')} {...field('baseYm', '最初に支払う月')} />
                </Stack>
              )}
              {rec.recurrence === 'once' ? (
                <TextField id={`${id}-target`} label="対象月" type="month" size="small" fullWidth InputLabelProps={SHRINK}
                  value={rec.targetYm} onChange={patchRec('targetYm')} {...field('targetYm', 'この月だけに入ります')} />
              ) : (
                <TextField id={`${id}-end`} label="終了月" type="month" size="small" fullWidth InputLabelProps={SHRINK}
                  value={rec.endYm} onChange={patchRec('endYm')}
                  {...field('endYm', '解約したら最後に払う月を選びます。過去の月は残ります')} />
              )}
            </>
          )}
          <Stack direction="row" spacing={1.5}>
            <TextField id={`${id}-category`} select label="カテゴリ" size="small" sx={{ flex: 1, minWidth: 0 }}
              value={category} onChange={(e) => { touchedRef.current.category = true; setCategory(e.target.value) }}>
              {categoryOptions.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
            </TextField>
            <TextField id={`${id}-payee`} label="支払先" size="small" sx={{ flex: 1, minWidth: 0 }} placeholder="例: Google"
              value={payee} onChange={(e) => setPayee(e.target.value)} onBlur={(e) => recallFromPayee(e.target.value)} />
          </Stack>
          <TextField id={`${id}-name`} label="項目名" size="small" fullWidth InputLabelProps={SHRINK}
            placeholder={`省略可（${category}になります）`}
            value={name} onChange={(e) => setName(e.target.value)} />
          <Box>
            <AmountField label="金額" value={amount} onChange={setAmount} {...field('amount')} />
            {!isFixed && date && card && (
              <Box sx={{ mt: 0.5 }}>
                <RemainingHint cardId={card} ym={billingYmForCard(date, card, viewYm)} category={category} date={date}
                  amount={value} sign={refund ? 1 : undefined} transfer={transfer}
                  original={saved ? { ...initial, cardId, ym: givenYm ?? billingYmForCard(initial.date, cardId, viewYm) } : undefined} />
              </Box>
            )}
          </Box>
          {asksScope && (
            <Box ref={revealOnMount} sx={{ bgcolor: 'var(--surface-subtle)', borderRadius: 1, px: 1.5, py: 1 }}>
              <FormLabel id={`${id}-scope`} sx={{ fontSize: 12 }}>
                ¥{fmt(initial.amount)} → ¥{fmt(value)} をいつから変えますか
              </FormLabel>
              <RadioGroup aria-labelledby={`${id}-scope`} value={scope} onChange={(e) => setScope(e.target.value)}>
                {[['from', `${monthLabel(viewYm)}から変更（過去はそのまま）`], ['all', '過去の月もすべて直す']].map(([v, text]) => (
                  <FormControlLabel key={v} value={v} control={<Radio size="small" />} label={text}
                    slotProps={{ typography: { fontSize: 12 } }} sx={{ minHeight: 40, mr: 0 }} />
                ))}
              </RadioGroup>
            </Box>
          )}
          {/* 消費分類は変動費のみ。固定費は分類の対象外とする。 */}
          {!isFixed && (
            <>
              <Labeled label="消費分類">
                <Stack direction="row" gap={1}>
                  {SPEND_TYPES.map((t) => (
                    <ToggleChip key={t} selected={spendType === t} color={SPEND_TYPE_COLORS[t]}
                      onClick={() => { touchedRef.current.spendType = true; setSpendType(t) }}>{t}</ToggleChip>
                  ))}
                </Stack>
              </Labeled>
              <Labeled label="返金">
                <ToggleChip selected={refund} color="#c62828" onClick={() => setRefund((v) => !v)}>返金として記録（マイナス）</ToggleChip>
              </Labeled>
              {/* チャージは家計の外にお金が出ていない。支出として数えると、
                  チャージ元と使った先で 2 回数えることになる */}
              <Labeled label="振替">
                <ToggleChip selected={transfer} onClick={() => setTransfer((v) => !v)}>チャージ・移動（数えない）</ToggleChip>
              </Labeled>
            </>
          )}
          {failed && (
            <Typography role="alert" sx={{ fontSize: 12, color: 'error.main' }}>
              保存できませんでした。入力した内容は残っています
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
        <Box sx={{ mr: 'auto', display: 'flex' }}>
          {onDelete && (
            <Button color="error" size="small" sx={BUTTON_SX} onClick={() => { onClose(); onDelete() }}>削除</Button>
          )}
          {/* 複製＝今の入力内容を新しい 1 件として保存する。毎週同じ買い物の再入力を省く */}
          {saved && onDuplicate && (
            <Button size="small" sx={BUTTON_SX} onClick={() => submit(() => onDuplicate(buildPayload()))}>複製して追加</Button>
          )}
        </Box>
        {/* 狭い画面で折り返すときも、この 2 つは並べたままにする */}
        <Stack direction="row" gap={1} sx={{ ml: 'auto !important' }}>
          <Button onClick={onClose} color="inherit" size="small" sx={BUTTON_SX}>キャンセル</Button>
          <Button onClick={handleSave} variant="contained" size="small" sx={BUTTON_SX}>保存</Button>
        </Stack>
      </DialogActions>
    </Dialog>
  )
}
