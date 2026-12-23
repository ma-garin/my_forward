import { Box, Card, CardContent, Chip, Stack, Typography } from '@mui/material'
import CardHeaderBar from './CardHeaderBar'
import { fmt } from '../utils/finance'
import { regularRevision } from '../utils/shaho'

const CAPTION_SX = { fontSize: 11, color: 'text.secondary' }
const CHIP_SX = {
  actual: { bgcolor: 'var(--tint-mint)', color: 'success.main' },
  sim: { bgcolor: 'var(--surface-muted)', color: 'text.secondary' },
}
const monthOf = (ym) => Number(ym.slice(5))
const changeLabel = (diff) => (diff > 0 ? '増' : '減')

/** 1 行目の結論 */
function headline({ monthlyDiff, healthDiff, current }) {
  // 健康保険の差が出せないときは、厚生年金だけの話だと分かるように言う
  const partial = healthDiff === null
  if (monthlyDiff !== 0) {
    return `${partial ? '厚生年金は' : ''}月 ¥${fmt(Math.abs(monthlyDiff))} ${changeLabel(monthlyDiff)}の見込み`
  }
  if (current.edge) return `厚生年金は${current.edge === 'upper' ? '上限' : '下限'}のため変更ありません`
  return '据え置きの見込み'
}

/** 保険料のもとになる標準報酬月額。上限・下限の人は厚生年金の側だけが分かる */
function standardLabel({ current, next }) {
  const name = `${current.edge ? '厚生年金の' : ''}標準報酬月額`
  const to = current.edge ? next.pensionStandard : next.standard
  return to === current.standard
    ? `${name} ¥${fmt(to)}（変更なし）`
    : `${name} ¥${fmt(current.standard)} → ¥${fmt(to)}`
}

/** 残業でどう変わるか。6 月の額が決まる前だけ */
function holdLabel({ holdCondition, current, next }) {
  if (!holdCondition) return null
  const { juneLimit, maxOvertimeHours, overtimeYm, reachable } = holdCondition
  const overtime = `${monthOf(overtimeYm)}月の残業`
  const held = next.grade === current.grade
  if (!reachable) return `${overtime}がない場合も、等級は上がる見込みです`
  if (maxOvertimeHours === null) return `6月支給の給与が ¥${fmt(juneLimit)} 未満の場合は据え置き`
  return held
    ? `${overtime}が ${maxOvertimeHours} 時間を超えると等級が上がります`
    : `${overtime}が ${maxOvertimeHours} 時間以内の場合は据え置き`
}

/** 健康保険の差を出せない理由 */
function partialReason({ current, healthDiff }) {
  if (healthDiff !== null) return null
  return current.edge
    ? '健康保険の等級は厚生年金の控除額から判定できないため、健康保険の増減は含めていません。'
    : '健康保険の控除額を入力すると、健康保険の増減も計算します。'
}

const FILLED_LABEL = { health: '健康保険', pension: '厚生年金' }

/** 明細があるのに読めなかった控除は、実績ではないと分かるようにする */
function filledNote({ filled }) {
  if (filled.length === 0) return null
  return `${filled.map((key) => FILLED_LABEL[key]).join('・')}の控除額を明細から読み取れないため、給与タブの金額で計算しています。`
}

function Months({ months }) {
  return (
    <Stack direction="row" gap={1} sx={{ mt: 1.5 }}>
      {months.map((m) => (
        <Box key={m.ym} sx={{ flex: 1, minWidth: 0 }}>
          <Stack direction="row" alignItems="center" gap={0.5}>
            <Typography sx={CAPTION_SX}>{monthOf(m.payYm)}月</Typography>
            <Chip size="small" label={m.source === 'actual' ? '実績' : '見込み'}
              sx={{ height: 18, fontSize: 11, '& .MuiChip-label': { px: 0.75 }, ...CHIP_SX[m.source] }} />
          </Stack>
          <Typography noWrap sx={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
            ¥{fmt(m.totalPay)}
          </Typography>
        </Box>
      ))}
    </Stack>
  )
}

function Result({ data }) {
  const { monthlyDiff, average, months } = data
  const hold = holdLabel(data)
  const reason = partialReason(data)
  return (
    <>
      <Typography sx={{ fontSize: 16, fontWeight: 700 }}>{headline(data)}</Typography>
      <Typography sx={CAPTION_SX}>
        9月分から（10月支給の給与から）
        {monthlyDiff !== 0 && `・年額 ¥${fmt(Math.abs(monthlyDiff) * 12)} ${changeLabel(monthlyDiff)}`}
      </Typography>

      <Months months={months} />
      <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.75 }}>
        支給の平均 ¥{fmt(average)}
        <br />
        {standardLabel(data)}
      </Typography>

      {hold && (
        <Typography sx={{ mt: 1, px: 1.25, py: 1, borderRadius: 1, bgcolor: 'var(--surface-subtle)', fontSize: 13, fontWeight: 600 }}>
          {hold}
        </Typography>
      )}
      <Typography sx={{ ...CAPTION_SX, mt: 1 }}>
        {filledNote(data)}{reason}概算です。昇給などによる途中の見直し（随時改定）・賞与・育休は含みません。
      </Typography>
    </>
  )
}

const MISSING = {
  needsPension: '厚生年金の控除額を入力すると、等級を計算できます',
  needsPay: '給与設定で基本給を入力すると、4〜6月の支給から計算できます',
}

/** 9 月からの社会保険料。4〜9 月だけ出す */
export default function ShahoCard() {
  // 見ている月の残業や控除を直すと変わるので、給与タブと一緒に毎回計算する
  const data = regularRevision()
  if (!data) return null
  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar title="9月からの社会保険料" />
      <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
        {data.status === 'ready'
          ? <Result data={data} />
          : <Typography variant="body2">{MISSING[data.status]}</Typography>}
      </CardContent>
    </Card>
  )
}
