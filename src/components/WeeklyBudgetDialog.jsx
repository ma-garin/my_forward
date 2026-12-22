import { useState } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Stack, Typography } from '@mui/material'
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
  const weeks = livingWeeksFor(ym)
  const override = loadLivingOverride(ym)
  const amount = parseAmount(unit)

  const changeMonthly = (v) => {
    setMonthly(v)
    if (parseAmount(v) > 0 && weeks > 0) setUnit(String(Math.round(parseAmount(v) / weeks)))
  }
  // 保存できなかったら閉じない（入れた数字が消えるため）
  const finish = (saved) => { if (saved !== false) { onSaved?.(); onClose() } }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ pb: 1, fontSize: 15 }}>生活費の週予算</DialogTitle>
      <DialogContent sx={{ pt: '8px !important' }}>
        <Stack gap={2}>
          <AmountField value={unit} onChange={setUnit} label="週予算（円）" allowZero />
          <Divider><Typography variant="caption" color="text.secondary">月の予算から決める</Typography></Divider>
          <AmountField value={monthly} onChange={changeMonthly} label={`月の予算（${weeks}週で割ります）`} />
          <Typography variant="caption" color="text.secondary">
            {amount > 0
              ? `この月は ${weeks}週 × ¥${fmt(amount)} = ¥${fmt(weeks * amount)} になります`
              : '0 にすると、生活費の予算を支出に見込みません'}
          </Typography>
          {override != null && (
            <Stack alignItems="flex-start">
              <Typography variant="caption" color="text.secondary">
                この月だけ予算を ¥{fmt(override)} に変えています
              </Typography>
              <Button size="small" sx={{ minHeight: 40 }} onClick={() => finish(saveLivingOverride(ym, null))}>
                週予算の計算に戻す
              </Button>
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ minHeight: 40 }}>キャンセル</Button>
        <Button variant="contained" sx={{ minHeight: 40 }} onClick={() => finish(saveLivingUnit(amount))}>保存</Button>
      </DialogActions>
    </Dialog>
  )
}
