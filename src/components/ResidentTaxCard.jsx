import { useReducer } from 'react'
import { Box, Button, Card, CardContent, Stack, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import AmountField from './AmountField'
import CardHeaderBar from './CardHeaderBar'
import { getDataVersion } from '../utils/ccStorage'
import { ymLabel } from '../utils/date'
import { parseAmount } from '../utils/amount'
import { fmt } from '../utils/finance'
import { donationCredit } from '../utils/furusato'
import {
  applyResidentTax, loadPerCapitaExtra, residentTaxPreview, savePerCapitaExtra,
} from '../utils/residentTax'
import { RESIDENT_TAX_EXEMPT_INCOME } from '../utils/taxTables'
import { toastUndo } from '../utils/toast'
import { useAfterPaint } from '../utils/useAfterPaint'

const CAPTION_SX = { fontSize: 11, color: 'text.secondary' }
const signed = (n) => (n === 0 ? '±¥0' : `${n > 0 ? '+' : '−'}¥${fmt(Math.abs(n))}`)

/** 所得が少なく、住民税がかからない人の結論と理由 */
function ExemptSummary({ from, estimate, current }) {
  return (
    <>
      <Typography sx={{ fontSize: 16, fontWeight: 700 }}>
        {ymLabel(from)}からの住民税はかからない見込み
      </Typography>
      {current > 0 && <Typography sx={CAPTION_SX}>今は月 ¥{fmt(current)}</Typography>}
      <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 1 }}>
        給与所得 ¥{fmt(estimate.salaryIncome)} が ¥{fmt(RESIDENT_TAX_EXEMPT_INCOME)} 以下のため
      </Typography>
      <Typography sx={CAPTION_SX}>
        自治体によっては線がもう少し低く、均等割だけかかることがあります。
      </Typography>
    </>
  )
}

function TaxSummary({ from, estimate, current, next, diff }) {
  return (
    <>
      <Typography sx={{ fontSize: 16, fontWeight: 700 }}>
        {ymLabel(from)}から月 ¥{fmt(next)}（{signed(diff)}）
      </Typography>
      <Typography sx={CAPTION_SX}>
        今は月 ¥{fmt(current)}・端数の入る6月だけ ¥{fmt(estimate.june)}
      </Typography>
      <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 1 }}>
        課税所得 ¥{fmt(estimate.taxableIncome)}・年額 ¥{fmt(estimate.annual)}
      </Typography>
      <Typography sx={CAPTION_SX}>
        所得割 ¥{fmt(estimate.incomeLevy)} − 調整控除 ¥{fmt(estimate.adjustment)} + 均等割など ¥{fmt(estimate.perCapita)}
      </Typography>
    </>
  )
}

/** 寄付で減る分。申告のしかたで変わるので、見込みには入れずに別に出す */
function DonationNote({ year, estimate }) {
  const levy = estimate.incomeLevy - estimate.adjustment
  // 全カードの 1 年ぶんを読むので、最初の描画のあとに回す
  const data = useAfterPaint(() => donationCredit(year, levy), [year, levy, getDataVersion()])
  if (!data?.credit) return null
  const { donated, limit, credit } = data
  // 月々は 100 円単位で引かれる。それより少なければ年額だけにする
  const monthly = Math.floor(credit / 12 / 100) * 100
  return (
    <Box sx={{ mt: 1 }}>
      <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
        ふるさと納税の寄付分 年 −¥{fmt(credit)}{monthly > 0 && `（月およそ −¥${fmt(monthly)}）`}
      </Typography>
      <Typography sx={CAPTION_SX}>
        {year}年の寄付 ¥{fmt(donated)}{donated > limit && `（上限の目安 ¥${fmt(limit)} まで）`}から出した額で、上の見込みには入れていません。確定申告をすると、一部は所得税で戻ります。
      </Typography>
    </Box>
  )
}

/** 均等割の上乗せ。ある自治体に住む人だけが入れる */
function PerCapitaExtraField({ onSaved }) {
  const extra = loadPerCapitaExtra()
  return (
    <Box sx={{ mt: 1.5 }}>
      <AmountField label="自治体の上乗せ額（年額）" value={extra ? String(extra) : ''} allowZero
        onChange={(raw) => { if (savePerCapitaExtra(parseAmount(raw))) onSaved() }}
        inputSx={{ '& .MuiInputBase-root': { minHeight: 44 } }} />
      <Typography sx={{ ...CAPTION_SX, mt: 0.5 }}>
        均等割に県や市の上乗せ（水源や緑を守るための税など）があれば入れます。無ければ空のままにします。
      </Typography>
    </Box>
  )
}

function Result({ data, onApply, onExtraSaved }) {
  const { from, juneYm, estimate, actual, applied, canApply, year } = data
  const { exempt } = estimate
  return (
    <>
      {exempt ? <ExemptSummary {...data} /> : <><TaxSummary {...data} /><DonationNote year={year} estimate={estimate} /></>}
      {actual && (
        <Typography sx={{ fontSize: 13, fontWeight: 600, mt: 0.5 }}>
          6月の実際 ¥{fmt(actual.amount)}（見込みとの差 {signed(actual.diff)}）
        </Typography>
      )}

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
      {!exempt && <PerCapitaExtraField onSaved={onExtraSaved} />}
      <Typography sx={{ ...CAPTION_SX, mt: 1 }}>
        {year}年の源泉徴収票からの概算です。
        {!exempt && 'ふるさと納税・住宅ローン控除は含みません（あれば、これより少なくなります）。賞与からは引かれません。'}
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
        {data.status === 'ready' ? <Result data={data} onApply={apply} onExtraSaved={reload} /> : (
          <Typography variant="body2">
            {data.year}年の源泉徴収票から「所得控除の額の合計額」を読み取れなかったため、計算できません。票を取り込み直すと出ることがあります。
          </Typography>
        )}
      </CardContent>
    </Card>
  )
}
