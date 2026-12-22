import { useState, useRef, useEffect, useCallback, memo } from 'react'
import { Box, Typography, TextField, Button, InputAdornment, Drawer, Stack } from '@mui/material'
import BackspaceOutlinedIcon from '@mui/icons-material/BackspaceOutlined'
import { fmt } from '../utils/finance'
import { onQuickAdd } from '../utils/quickAdd'
import { fmtExpr, fmtInput, parseAmount, pendingOp, pressKey } from '../utils/amount'
import { SlideWithBack } from './backStep'

// ─── 電卓パッド ─────────────────────────────────────────────

// sx をモジュール定数として持つ（毎レンダーで新しいオブジェクトを作らない）。
const KEY_BASE = {
  minWidth: 0,
  border: 'none',
  borderRadius: 0,
  // 押しやすい高さ（約 50px）を残して、上の入力欄に場所を譲る。低い画面では 42px
  py: 1.3,
  '@media (max-height: 700px)': { py: 0.9 },
  px: 0,
  color: '#fff',
  fontFamily: 'inherit',
  fontSize: 20,
  fontWeight: 500,
  lineHeight: 1.4,
  cursor: 'pointer',
  userSelect: 'none',
  touchAction: 'manipulation',
  WebkitTapHighlightColor: 'transparent',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  '&:active': { filter: 'brightness(0.82)' },
  '@media (hover: hover)': { '&:hover': { filter: 'brightness(1.08)' } },
}
const key = (bgcolor, extra) => ({ ...KEY_BASE, bgcolor, ...extra })

const SX_NUM         = key('#546e7a')
const SX_ZERO        = key('#546e7a', { gridColumn: 'span 2' })
const SX_OP          = key('#37474f', { fontSize: 22 })
const SX_OP_ON       = key('#0288d1', { fontSize: 22 })
const SX_EQ          = key('#0288d1', { fontSize: 24, fontWeight: 700 })
const SX_CLEAR       = key('#78909c', { fontWeight: 700 })
const SX_BACK        = key('#37474f')
const SX_CONFIRM     = key('#c62828', { fontSize: 18, fontWeight: 700 })
const SX_CONFIRM_OFF = key('#455a64', { fontSize: 18, fontWeight: 700, cursor: 'default' })
const SX_GRID = { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1px', bgcolor: '#263238', overflow: 'hidden' }

const BACKSPACE_ICON = <BackspaceOutlinedIcon sx={{ fontSize: 22 }} />

/**
 * 電卓キー。
 * `instant` のキーは pointerdown で発火する（touchend → click を待たないので
 * 指を置いた瞬間に反応する）。ポインタイベント非対応環境では click に落ちる。
 * 確定系（確認）はシートを閉じるためゴーストクリックを避けて click のまま。
 * 押下値は `arg` として渡す（キーごとにクロージャを作らないので memo が効く）。
 */
const CalcKey = memo(function CalcKey({ sx, onPress, arg, disabled, instant = true, label, children }) {
  const firedRef = useRef(false)

  const handlePointerDown = useCallback((e) => {
    if (!instant || e.button > 0) return
    firedRef.current = true
    onPress(arg)
  }, [instant, onPress, arg])

  const handleClick = useCallback(() => {
    if (firedRef.current) { firedRef.current = false; return }
    onPress(arg)
  }, [onPress, arg])

  return (
    <Box component="button" type="button" disabled={disabled} aria-label={label}
      onPointerDown={handlePointerDown} onClick={handleClick} sx={sx}>
      {children}
    </Box>
  )
})

/**
 * 電卓パッド。
 * 入力値は `valueRef`（呼び出し側が持つ ref）から読む。value を prop で受けると
 * 1 タップごとに props が変わって memo が必ず外れ、パッド全体が再レンダーされる。
 *
 * 計算の途中も含めて値は呼び出し側の 1 つだけ（utils/amount.js）。パッドの中に
 * 別の数を持たないので、外のボタンで保存しても計算し終えた額になる。
 * 光らせる演算子 `activeOp` も値から求めて渡してもらう。
 *
 * 確定キーの文言は `confirmLabel` で変えられる。金額シートは値を確定して閉じる
 * だけなので「確認」、支出入力画面はそのまま保存するので「保存」を渡す。
 * `dim` は押せるまま沈めて見せる（押すと、保存できない理由を画面が出す）。
 */
export const CalcPad = memo(function CalcPad({ valueRef, onChange, onConfirm, activeOp = null, disabled = false, dim = disabled, confirmLabel = '確認' }) {
  const press = useCallback((k) => onChange(pressKey(valueRef.current, k)), [valueRef, onChange])

  const numKey = (label, sx = SX_NUM) => (
    <CalcKey key={label} sx={sx} onPress={press} arg={label}>{label}</CalcKey>
  )
  const opKey = (label) => (
    <CalcKey key={label} sx={activeOp === label ? SX_OP_ON : SX_OP} onPress={press} arg={label}>{label}</CalcKey>
  )

  return (
    <Box sx={SX_GRID}>
      {opKey('+')} {opKey('−')} {opKey('×')} {opKey('÷')}
      {numKey('7')} {numKey('8')} {numKey('9')}
      <CalcKey sx={SX_EQ} onPress={press} arg="=">=</CalcKey>
      {numKey('4')} {numKey('5')} {numKey('6')}
      <CalcKey sx={SX_CLEAR} onPress={press} arg="C">C</CalcKey>
      {numKey('1')} {numKey('2')} {numKey('3')}
      <CalcKey sx={SX_BACK} onPress={press} arg="back" label="1文字消す">{BACKSPACE_ICON}</CalcKey>
      {numKey('0', SX_ZERO)}
      {numKey('00')}
      <CalcKey sx={dim ? SX_CONFIRM_OFF : SX_CONFIRM} onPress={onConfirm} disabled={disabled} instant={false}>
        {confirmLabel}
      </CalcKey>
    </Box>
  )
})

// ─── 金額入力フィールド ─────────────────────────────────────

const SHEET_PAPER_SX = { borderRadius: '16px 16px 0 0', px: 2, pt: 1.5, pb: 'calc(24px + env(safe-area-inset-bottom))', maxWidth: 600, mx: 'auto' }
const SHEET_TIMEOUT = { enter: 220, exit: 180 }

const toDraft = (value, allowZero) => {
  const n = parseAmount(value)
  return allowZero ? String(n) : String(n || '')
}

/**
 * 金額の欄。押すと電卓のシートが開く。
 *
 * onChange には必ず計算し終えた数字だけの文字列を渡す（消したときは空文字）。
 * シートの外を押したときと戻るで閉じたときも、打ち直していればその額で確定する。
 * 捨てると、入れたつもりの金額が黙って元に戻ってしまう。消したまま・マイナスなど、
 * 欄に入れられない額のときだけ、元の額を残す。
 */
export default function AmountField({ value, onChange, large = false, dark = false, label, placeholder = '0', autoFocus = false, inputSx = {}, allowZero = false, error = false, helperText }) {
  // autoFocus … 開いてすぐ入力できるよう、最初からシートを出しておく
  const [open, setOpen] = useState(autoFocus)
  const [draft, setDraft] = useState(() => (autoFocus ? toDraft(value, allowZero) : ''))

  const handleOpen = () => {
    document.activeElement?.blur()
    setDraft(toDraft(value, allowZero))
    setOpen(true)
  }

  // CalcPad へは値を ref で渡す（prop で渡すと 1 タップごとに memo が外れる）。
  // onConfirm の参照も固定する（毎レンダーで作り直すとキーが再レンダーされる）。
  const draftRef = useRef(draft)
  const onChangeRef = useRef(onChange)
  useEffect(() => { draftRef.current = draft; onChangeRef.current = onChange })

  const commit = useCallback(() => {
    // 数が無ければ「消した」。0 と区別する（未入力と 0 円を分けて持つ欄がある）
    onChangeRef.current(fmtInput(draftRef.current).replace(/,/g, ''))
    setOpen(false)
  }, [])

  const amount = parseAmount(draft)
  const expr = fmtExpr(draft)

  const handleClose = (_, reason) => {
    const typed = draft !== '' && draft !== toDraft(value, allowZero)
    if (reason === 'backdropClick' && typed && (allowZero ? amount >= 0 : amount > 0)) commit()
    else setOpen(false)
  }

  // 電卓はダイアログより手前に出る。開いたまま「支出を追加」が外から開くと、
  // その上に残って隠してしまうので、シートの外を押したときと同じに閉じる
  const closeRef = useRef(handleClose)
  useEffect(() => { closeRef.current = handleClose })
  useEffect(() => (open ? onQuickAdd(() => closeRef.current(null, 'backdropClick')) : undefined), [open])

  const darkSx = dark ? {
    '& .MuiInputBase-root': { bgcolor: 'rgba(255,255,255,.1)', ...(large ? { height: 64 } : { height: 26 }) },
    '& fieldset': { borderColor: 'rgba(255,255,255,.25)' },
    '& .MuiInputBase-root:hover fieldset': { borderColor: 'rgba(255,255,255,.45)' },
    '& .MuiInputBase-input': { color: '#fff' },
  } : {}

  return (
    <Box>
      <TextField
        fullWidth
        label={label}
        size={large ? undefined : 'small'}
        placeholder={placeholder}
        value={fmtInput(value)}
        error={error}
        helperText={helperText}
        onClick={handleOpen}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          handleOpen()
        }}
        inputProps={{
          readOnly: true,
          'aria-haspopup': 'dialog',
          style: large
            ? { fontSize: 32, fontWeight: 700, textAlign: 'center', color: dark ? '#fff' : undefined }
            : { fontSize: 14, color: dark ? '#fff' : undefined, textAlign: 'right', cursor: 'pointer' },
        }}
        InputProps={{
          startAdornment: large
            ? <Typography variant="h6" color={dark ? 'rgba(255,255,255,.6)' : 'text.secondary'} sx={{ mr: 0.5 }}>¥</Typography>
            : <InputAdornment position="start">
                <Typography variant="caption" sx={{ color: dark ? 'rgba(255,255,255,.5)' : undefined }}>¥</Typography>
              </InputAdornment>,
        }}
        sx={{ ...(large ? { '& .MuiInputBase-root': { height: 64 } } : {}), ...darkSx, ...inputSx }}
      />

      <Drawer
        anchor="bottom"
        open={open}
        onClose={handleClose}
        disableScrollLock
        transitionDuration={SHEET_TIMEOUT}
        slots={{ transition: SlideWithBack }}
        slotProps={{ transition: { onBack: () => handleClose(null, 'backdropClick') } }}
        sx={{ zIndex: 1500 }}
        PaperProps={{ sx: SHEET_PAPER_SX, role: 'dialog', 'aria-label': label ? `${label}の入力` : '金額の入力' }}
      >
        <Box sx={{ width: 36, height: 4, bgcolor: 'var(--divider)', borderRadius: 2, mx: 'auto', mb: 0.5 }} />
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 0.5 }}>
          <Typography variant="caption" color="text.secondary">{label}</Typography>
          <Button size="small" onClick={commit} disabled={amount < 0}
            sx={{ fontSize: 13, fontWeight: 600, minWidth: 0, minHeight: 40, px: 1, color: 'primary.main', textTransform: 'none' }}>
            完了
          </Button>
        </Stack>
        <Box sx={{ bgcolor: 'var(--surface-header)', color: '#fff', borderRadius: '8px 8px 0 0', px: 2, py: 1, textAlign: 'right' }}>
          <Typography noWrap sx={{ color: 'rgba(255,255,255,.7)', fontSize: 13, minHeight: 20 }}>{expr}</Typography>
          <Typography noWrap sx={{ fontSize: 36, fontWeight: 700, fontVariantNumeric: 'tabular-nums', minHeight: 44, lineHeight: 1.25 }}>
            <Box component="span" sx={{ color: 'rgba(255,255,255,.6)', fontSize: 20, fontWeight: 400, mr: 0.5 }}>{amount < 0 ? '−¥' : '¥'}</Box>
            {fmt(Math.abs(amount))}
          </Typography>
        </Box>
        <CalcPad valueRef={draftRef} onChange={setDraft} onConfirm={commit} activeOp={pendingOp(draft)}
          disabled={allowZero ? amount < 0 : amount <= 0} />
      </Drawer>
    </Box>
  )
}
