import { useReducer } from 'react'
import { Button, Card, CardContent, Stack, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import CardHeaderBar from './CardHeaderBar'
import { fmt } from '../utils/finance'
import { applyResidentTax, residentTaxPreview } from '../utils/residentTax'
import { toastUndo } from '../utils/toast'

const CAPTION_SX = { fontSize: 11, color: 'text.secondary' }
const signed = (n) => (n === 0 ? '±¥0' : `${n > 0 ? '+' : '−'}¥${fmt(Math.abs(n))}`)
const ymLabel = (ym) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月`

function Result({ data, onApply }) {
  const { from, juneYm, estimate, current, next, diff, actual, applied, canApply, year } = data
  return (
    <>
      <Typography sx={{ fontSize: 16, fontWeight: 700 }}>
        {ymLabel(from)}から月 ¥{fmt(next)}（{signed(diff)}）
      </Typography>
      <Typography sx={CAPTION_SX}>
        今は月 ¥{fmt(current)}・端数の入る6月だけ ¥{fmt(estimate.june)}
      </Typography>
      {actual && (
        <Typography sx={{ fontSize: 13, fontWeight: 600, mt: 0.5 }}>
          6月の実際 ¥{fmt(actual.amount)}（見込みとの差 {signed(actual.diff)}）
        </Typography>
      )}

      <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 1 }}>
        課税所得 ¥{fmt(estimate.taxableIncome)}・年額 ¥{fmt(estimate.annual)}
      </Typography>
      <Typography sx={CAPTION_SX}>
        所得割 ¥{fmt(estimate.incomeLevy)} − 調整控除 ¥{fmt(estimate.adjustment)} + 均等割など ¥{fmt(estimate.perCapita)}
      </Typography>

      {applied && (
        <Stack direction="row" alignItems="center" gap={0.5} sx={{ mt: 1, minHeight: 40, color: 'success.main' }}>
          <CheckIcon sx={{ fontSize: 18 }} />
          <Typography sx={{ fontSize: 13, fontWeight: 700 }}>反映済み</Typography>
        </Stack>
      )}
      {!applied && canApply && (
        <Button fullWidth variant="outlined" onClick={onApply} sx={{ mt: 1, minHeight: 44 }}>
          6月以降に反映
        </Button>
      )}
      {!applied && canApply && juneYm !== from && (
        <Typography sx={{ ...CAPTION_SX, mt: 0.5 }}>
          給与タブでは、6月に受け取る{ymLabel(juneYm)}分から書き込みます。
        </Typography>
      )}
      <Typography sx={{ ...CAPTION_SX, mt: 1 }}>
        {year}年の源泉徴収票からの概算です。ふるさと納税・住宅ローン控除は含みません（あれば、これより少なくなります）。賞与からは引かれません。
      </Typography>
    </>
  )
}

/**
 * 6 月からの住民税。源泉徴収票が入ってから翌年 6 月まで出す。
 *
 * @param {() => void} onApplied 給与の月を書き換えた・戻したときに呼ぶ（画面の読み直し）
 */
export default function ResidentTaxCard({ onApplied }) {
  const [, reload] = useReducer((n) => n + 1, 0)
  const data = residentTaxPreview()
  if (!data) return null

  const changed = () => { reload(); onApplied?.() }
  const apply = () => {
    // 保存できなかった知らせは ToastHost が出す
    const done = applyResidentTax(data)
    if (!done) return
    changed()
    toastUndo(`住民税を${ymLabel(data.juneYm)}分から反映しました（${done.count}ヶ月分を書き換え）`, () => {
      done.undo()
      changed()
    })
  }

  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar title="6月からの住民税" />
      <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
        {data.status === 'ready' ? <Result data={data} onApply={apply} /> : (
          <Typography variant="body2">
            {data.year}年の源泉徴収票から「所得控除の額の合計額」を読み取れなかったため、計算できません。票を取り込み直すと出ることがあります。
          </Typography>
        )}
      </CardContent>
    </Card>
  )
}
