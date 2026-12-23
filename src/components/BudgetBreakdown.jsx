import { useState } from 'react'
import { Box, Button, Card, Chip, Divider, IconButton, Stack, Typography } from '@mui/material'
import EditIcon from '@mui/icons-material/Edit'
import AmountField from './AmountField'
import { fmt } from '../utils/finance'
import { parseAmount } from '../utils/amount'
import { yen } from '../utils/expenseTotals'
import { livingBudgetFor, livingWeeksFor } from '../utils/monthly'
import {
  BORDER_LIGHT, loadLivingOverride, loadLivingUnit, primaryCard, saveLivingOverride,
} from '../utils/ccStorage'

const HEAD_SX = { flex: 1, fontSize: 11, fontWeight: 700, color: 'text.secondary', textAlign: 'right' }
const VALUE_SX = { flex: 1, fontSize: 13, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
const FIELD_SX = { '& .MuiInputBase-root': { height: 40 } }

function Row({ sign, label, badge, plan, actual, subtotal }) {
  const valueSx = { ...VALUE_SX, fontWeight: subtotal ? 700 : 500 }
  return (
    <Stack direction="row" alignItems="center" columnGap={1}
      sx={{
        py: 0.65, px: subtotal ? 1 : 0, my: subtotal ? 0.25 : 0,
        bgcolor: subtotal ? 'var(--surface-line)' : 'transparent',
        borderRadius: subtotal ? 1 : 0,
        borderBottom: subtotal ? 'none' : BORDER_LIGHT,
      }}>
      <Stack direction="row" alignItems="center" gap={0.5} sx={{ flex: 1.6, minWidth: 0 }}>
        {sign && <Typography sx={{ fontSize: 13, color: 'text.secondary', minWidth: 14 }}>{sign}</Typography>}
        <Typography noWrap sx={{ fontSize: 13, fontWeight: subtotal ? 600 : 400, color: subtotal ? 'text.primary' : 'text.secondary' }}>
          {label}
        </Typography>
        {badge && (
          <Chip label={badge} size="small"
            sx={{ height: 18, fontSize: 11, bgcolor: 'var(--tint-blue)', color: 'var(--on-tint-blue)' }} />
        )}
      </Stack>
      <Typography sx={valueSx}>{yen(plan)}</Typography>
      {actual !== undefined && <Typography sx={valueSx}>{yen(actual)}</Typography>}
    </Stack>
  )
}

function Balance({ label, value }) {
  const color = value >= 0 ? 'success.main' : 'error.main'
  return (
    <Box sx={{ flex: 1, minWidth: 0, bgcolor: value >= 0 ? 'var(--tint-green)' : 'var(--tint-red)', borderRadius: 1.5, px: 1, py: 0.75 }}>
      <Typography sx={{ fontSize: 11, fontWeight: 600, color }}>{label}</Typography>
      <Typography sx={{ fontSize: 15, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums' }}>{yen(value)}</Typography>
    </Box>
  )
}

function EditFields({ limit, living, livingAuto, onSave, onCancel }) {
  const [limitVal, setLimitVal] = useState(String(limit))
  const [livingVal, setLivingVal] = useState(living == null ? '' : String(living))

  return (
    <Stack spacing={1.5} sx={{ mb: 1.5 }}>
      <Box>
        <AmountField label="月間上限" value={limitVal} onChange={setLimitVal} allowZero placeholder="設定なし" inputSx={FIELD_SX} />
        <Typography sx={{ mt: 0.5, fontSize: 11, color: 'text.secondary' }}>¥0 を指定すると上限なしになります</Typography>
      </Box>
      {livingAuto !== null && (
        <Stack direction="row" gap={1} alignItems="center">
          <Box sx={{ flex: 1 }}>
            <AmountField label="生活費の予算" value={livingVal} onChange={setLivingVal} allowZero
              placeholder={`自動 ${fmt(livingAuto)}`} inputSx={FIELD_SX} />
          </Box>
          {livingVal !== '' && (
            <Button onClick={() => setLivingVal('')} color="inherit" sx={{ minHeight: 40, fontSize: 12, flexShrink: 0 }}>自動に戻す</Button>
          )}
        </Stack>
      )}
      <Stack direction="row" gap={1} justifyContent="flex-end">
        <Button onClick={onCancel} color="inherit" sx={{ minHeight: 40 }}>キャンセル</Button>
        <Button variant="contained" disableElevation sx={{ minHeight: 40 }}
          onClick={() => onSave(parseAmount(limitVal), livingVal === '' ? null : parseAmount(livingVal))}>
          保存
        </Button>
      </Stack>
    </Stack>
  )
}

/**
 * 上限からの引き算（上限 − 固定費 − 生活費 − その他 = 残額）。
 *
 * 生活費の予算は家計全体で 1 つなので、家計の月の区切りに使うカード
 * （primaryCard）でだけ「予定」と「実績」に分けて出す。以前は 'jcb' を
 * 直書きしていて、別のカードを主に使うと生活費が出てこなかった。
 *
 * カード・月が変わったら読み直したいので、呼び出し側が key を付ける。
 *
 * @param {(limit: number) => boolean|void} onLimitChange 0 なら上限なし。false なら保存できていない
 */
export default function BudgetBreakdown({ cardId, ym, limit, fixedTotal, varTotal, livingTotal, onLimitChange }) {
  const [editing, setEditing] = useState(false)
  const [override, setOverride] = useState(() => loadLivingOverride(ym))

  if (!(limit > 0)) return null

  const isPrimary = primaryCard()?.id === cardId
  const weeks = livingWeeksFor(ym)
  const unit = loadLivingUnit()
  const livingAuto = weeks * unit
  const livingPlan = livingBudgetFor(ym)

  const afterFixed = limit - fixedTotal
  const otherVar = varTotal - livingTotal

  const save = (nextLimit, nextLiving) => {
    if (isPrimary && nextLiving !== override) {
      if (saveLivingOverride(ym, nextLiving) === false) return
      setOverride(nextLiving)
    }
    if (nextLimit !== limit && onLimitChange(nextLimit) === false) return
    setEditing(false)
  }

  return (
    <Card sx={{ mb: 1.5, px: 2, pt: 0.5, pb: 1.5 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ minHeight: 40 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary' }}>予算内訳</Typography>
        {!editing && (
          <IconButton aria-label="上限と生活費の予算を編集" onClick={() => setEditing(true)} sx={{ width: 40, height: 40 }}>
            <EditIcon sx={{ fontSize: 18, color: 'text.secondary' }} />
          </IconButton>
        )}
      </Stack>

      {editing && (
        <EditFields limit={limit} living={override} livingAuto={isPrimary ? livingAuto : null}
          onSave={save} onCancel={() => setEditing(false)} />
      )}

      {isPrimary && (
        <Stack direction="row" columnGap={1} sx={{ pb: 0.4, borderBottom: '2px solid var(--divider)', mb: 0.25 }}>
          <Box sx={{ flex: 1.6 }} />
          <Typography sx={HEAD_SX}>予定</Typography>
          <Typography sx={HEAD_SX}>実績</Typography>
        </Stack>
      )}

      <Row label="月間上限" plan={limit} actual={isPrimary ? limit : undefined} />
      <Row sign="−" label="固定費" plan={fixedTotal} actual={isPrimary ? fixedTotal : undefined} />
      {isPrimary ? (
        <>
          <Row label="固定費差引後" plan={afterFixed} actual={afterFixed} subtotal />
          <Row sign="−" label="生活費" badge={override != null ? '手動' : undefined} plan={livingPlan} actual={livingTotal} />
          <Row label="生活費差引後" plan={afterFixed - livingPlan} actual={afterFixed - livingTotal} subtotal />
          <Row sign="−" label="その他変動費" plan={otherVar} actual={otherVar} />
          {override == null && unit > 0 && (
            <Typography sx={{ mt: 0.5, fontSize: 11, color: 'text.secondary' }}>
              生活費の予算は 週 ¥{fmt(unit)} × {weeks}週
            </Typography>
          )}
        </>
      ) : (
        <Row sign="−" label="変動費" plan={varTotal} />
      )}

      <Divider sx={{ mt: 0.5, mb: 0.75 }} />
      <Stack direction="row" gap={1}>
        {isPrimary ? (
          <>
            <Balance label="残額（予定）" value={afterFixed - livingPlan - otherVar} />
            <Balance label="残額（実績）" value={afterFixed - varTotal} />
          </>
        ) : (
          <Balance label="残額" value={afterFixed - varTotal} />
        )}
      </Stack>
    </Card>
  )
}
