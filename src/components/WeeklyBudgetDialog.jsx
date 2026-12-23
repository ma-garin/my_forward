import { useState } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Stack, Typography } from '@mui/material'
import { parseAmount } from '../utils/amount'
import AmountField from './AmountField'
import { fmt } from '../utils/finance'
import { loadLivingOverride, loadLivingUnit, saveLivingOverride, saveLivingUnit } from '../utils/ccStorage'
import { livingWeeksFor } from '../utils/monthly'

/**
 * 週予算の編集。生活費カードと支出合計のどちらから開いても同じものを出す
 * （別々に書いていたので、0 円にできる画面とできない画面があった）。
 *
 * 開くときに載せて閉じたら外す（開くたびに保存済みの値から始める）。
 */
export default function WeeklyBudgetDialog({ ym, onClose, onSaved }) {
  const [unit, setUnit] = useState(() => String(loadLivingUnit()))
  const [monthly, setMonthly] = useState('')
  // 「この月だけの予算」をやめるか。保存するまでは変えない（押した時点で閉じると、
  // 打った週予算が捨てられる）
  const [dropsOverride, setDropsOverride] = useState(false)
  const weeks = livingWeeksFor(ym)
  const saved = loadLivingOverride(ym)
  const override = dropsOverride ? null : saved
  const amount = parseAmount(unit)

  const changeMonthly = (v) => {
    setMonthly(v)
    if (parseAmount(v) > 0 && weeks > 0) setUnit(String(Math.round(parseAmount(v) / weeks)))
  }
  const save = () => {
    // 保存できなかったら閉じない（入れた数字が消えるため）
    if (saveLivingUnit(amount) === false) return
    if (dropsOverride && saveLivingOverride(ym, null) === false) return
    onSaved?.()
    onClose()
  }
  // この月だけの予算があると、週予算を変えてもこの月は変わらない。変わると書かない
  const others = amount === 0 ? '生活費の予算を支出の見込みに含めません' : `週数 × ¥${fmt(amount)} になります`
  const effect = override != null
    ? `この月は、個別に設定した予算 ¥${fmt(override)} を維持します。ほかの月は ${others}`
    : amount === 0
      ? `0 にすると、${others}`
      : `この月は ${weeks}週 × ¥${fmt(amount)} = ¥${fmt(weeks * amount)} になります`

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ pb: 1, fontSize: 15 }}>生活費の週予算</DialogTitle>
      <DialogContent sx={{ pt: '8px !important' }}>
        <Stack gap={2}>
          {/* 開いたらすぐ打てる。この月だけの予算があるときは、週予算を変えてもこの月は
              変わらないので、電卓で隠さずに案内を先に見せる */}
          <AmountField value={unit} onChange={setUnit} label="週予算（円）" allowZero autoFocus={saved == null} />
          <Divider><Typography variant="caption" color="text.secondary">月の予算から設定</Typography></Divider>
          <AmountField value={monthly} onChange={changeMonthly} label={`月の予算（${weeks}週で均等に配分）`} />
          <Box>
            <Typography variant="caption" color="text.secondary" component="p">{effect}</Typography>
            {override != null && (
              <Button size="small" sx={{ minHeight: 40 }} onClick={() => setDropsOverride(true)}>
                この月も週予算で計算する
              </Button>
            )}
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ minHeight: 40 }}>キャンセル</Button>
        <Button variant="contained" sx={{ minHeight: 40 }} onClick={save}>保存</Button>
      </DialogActions>
    </Dialog>
  )
}
