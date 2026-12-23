import { useState } from 'react'
import {
  Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, IconButton, Stack, TextField, Typography,
} from '@mui/material'
import DeleteIcon from '@mui/icons-material/Delete'
import { parseAmount } from '../utils/amount'
import AmountField from './AmountField'
import { fmt, newId, overtimeUnitPrice, overtimeUnitPriceFloor } from '../utils/finance'

/**
 * 給与タブと給与設定で共通の入力欄。
 * どれも「確定したら、その場で保存」にそろえてある。
 */

const DELETE_SX = { width: 40, height: 40, flexShrink: 0 }

/**
 * 金額の欄。電卓で確定したときだけ onCommit を呼ぶ。
 * 1 文字ごとに保存すると、消して打ち直す途中の 0 円が残ってしまう。
 */
export function SalaryAmountField({ label, value, onCommit, onDelete, note, action, placeholder }) {
  return (
    <Box sx={{ py: 0.75 }}>
      <Stack direction="row" alignItems="center" gap={0.5}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <AmountField label={label} value={String(value)} placeholder={placeholder} allowZero
            onChange={(raw) => onCommit(parseAmount(raw))} />
        </Box>
        {action}
        {onDelete && (
          <IconButton aria-label={`${label}を削除`} onClick={onDelete} sx={DELETE_SX}>
            <DeleteIcon fontSize="small" />
          </IconButton>
        )}
      </Stack>
      {note && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
          {note}
        </Typography>
      )}
    </Box>
  )
}

/** 項目名の欄。フォーカスが外れるか Enter で確定する。空のままなら元に戻す */
function LabelField({ value, onCommit }) {
  const [draft, setDraft] = useState(null)
  const commit = () => {
    const next = draft?.trim()
    if (next && next !== value) onCommit(next)
    setDraft(null)
  }
  return (
    <TextField size="small" label="項目名" fullWidth
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.target.blur() }} />
  )
}

/**
 * 自分で足した支給に税と雇用保険がかかるか。手当はほとんどかかるが、
 * 立替金の精算のようにかからないものもあるので選べるようにする。
 */
function TaxableCheck({ checked, onChange, itemLabel }) {
  return (
    <FormControlLabel
      control={(
        <Checkbox size="small" checked={checked} onChange={(e) => onChange(e.target.checked)}
          slotProps={{ input: { 'aria-label': `${itemLabel ? `${itemLabel}は` : ''}所得税・雇用保険の対象` } }} />
      )}
      label="所得税・雇用保険の対象"
      sx={{ minHeight: 40, mr: 0, '& .MuiFormControlLabel-label': { fontSize: 12 } }}
    />
  )
}

/**
 * 自分で足した支給・控除の 1 行（名前と金額をその場で直せる）。
 * withTax は支給の項目だけ（控除には税の対象かどうかが無い）
 */
export function SalaryItemRow({ item, withTax, onEdit, onDelete }) {
  return (
    <Box sx={{ py: 0.75 }}>
      <Stack direction="row" alignItems="center" gap={0.75}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <LabelField value={item.label} onCommit={(label) => onEdit({ label })} />
        </Box>
        <Box sx={{ width: 120, flexShrink: 0 }}>
          <AmountField label="金額" value={String(item.amount)} allowZero
            onChange={(raw) => onEdit({ amount: parseAmount(raw) })} />
        </Box>
        <IconButton aria-label={`${item.label}を削除`} onClick={onDelete} sx={DELETE_SX}>
          <DeleteIcon fontSize="small" />
        </IconButton>
      </Stack>
      {withTax && (
        <TaxableCheck itemLabel={item.label} checked={!!item.taxable} onChange={(taxable) => onEdit({ taxable })} />
      )}
    </Box>
  )
}

/** 支給・控除の項目を足すダイアログ */
export function AddSalaryItemDialog({ open, title, withTax, onClose, onAdd }) {
  const [label, setLabel] = useState('')
  const [amount, setAmount] = useState('')
  const [taxable, setTaxable] = useState(true)
  const valid = label.trim() !== '' && parseAmount(amount) > 0

  const close = () => { setLabel(''); setAmount(''); setTaxable(true); onClose() }
  const add = () => {
    // 保存できなかったときは閉じない（打った内容を失わせない）
    const item = { id: newId(), label: label.trim(), amount: parseAmount(amount) }
    if (onAdd(withTax ? { ...item, taxable } : item)) close()
  }

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="xs">
      <DialogTitle sx={{ pb: 1, fontSize: 15 }}>{title}</DialogTitle>
      <DialogContent sx={{ pt: '8px !important' }}>
        <Stack gap={2}>
          <TextField label="項目名" size="small" fullWidth autoFocus
            value={label} onChange={(e) => setLabel(e.target.value)} />
          <AmountField label="金額" value={amount} onChange={setAmount} />
          {withTax && (
            <Box>
              <TaxableCheck checked={taxable} onChange={setTaxable} />
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                立替金の精算など、課税対象外の項目はチェックを外します。
              </Typography>
            </Box>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>キャンセル</Button>
        <Button onClick={add} variant="contained" disabled={!valid}>追加</Button>
      </DialogActions>
    </Dialog>
  )
}

/**
 * 残業単価。空なら自動計算。
 * 端数の扱いは会社ごとに違うので、どちらで計算しているかと、明細と合わない
 * ときに何を入れればよいかを欄の下に書く。
 */
export function OvertimeUnitField({ fixed, value, onCommit }) {
  const custom = parseAmount(value)
  const floor = overtimeUnitPriceFloor(fixed)
  const rounded = overtimeUnitPrice(fixed)

  let note = '空欄の場合は、基本給・住宅手当・特命手当から計算します。'
  if (custom > 0) {
    note = `入力した単価 ¥${fmt(custom)} で計算しています`
      + (floor > 0 ? `（自動計算の場合は ¥${fmt(floor)}）。` : '。')
  } else if (floor > 0) {
    note = `自動計算の ¥${fmt(floor)} を使用しています`
      + '（基本給・住宅手当・特命手当の合計 ÷ 154.8 時間 × 1.25、円未満切り捨て）。'
      + (rounded !== floor ? `円未満を四捨五入する会社の場合は ¥${fmt(rounded)} です。` : '')
      + '明細の単価と異なる場合のみ入力してください。'
  }

  return (
    <SalaryAmountField label="残業単価（1時間）" value={value} note={note} placeholder="自動計算"
      onCommit={(n) => onCommit(n > 0 ? String(n) : '')}
      action={custom > 0 && (
        <Button onClick={() => onCommit('')} sx={{ minHeight: 40, fontSize: 12, flexShrink: 0 }}>
          自動計算に戻す
        </Button>
      )} />
  )
}
