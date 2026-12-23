import { useState } from 'react'
import { Box, Card, CardContent, Collapse, Divider, Stack, Typography } from '@mui/material'
import AmountField from './AmountField'
import CardHeaderBar from './CardHeaderBar'
import { getDataVersion } from '../utils/ccStorage'
import { todayStr } from '../utils/date'
import { fmt } from '../utils/finance'
import { furusatoStatus, loadOtherDeductions, saveOtherDeductions } from '../utils/furusato'
import { useAfterPaint } from '../utils/useAfterPaint'
import { useStickyState } from '../utils/useStickyState'

const TITLE = 'ふるさと納税'
const CONTENT_SX = { px: 2, py: 1.5, '&:last-child': { pb: 2 } }
const CAPTION_SX = { fontSize: 11, lineHeight: 1.6, color: 'text.secondary' }

/** 数字の根拠。どの実績・見込みから出したかを 1 行にまとめる */
function basisText({ income, social, basis, source, simMonths }) {
  const from = basis === 'lastYear' ? '前年の実績で計算'
    : source === 'withholding' ? '源泉徴収票から計算'
      : simMonths >= 3 ? `目安（見込み月 ${simMonths}）` : '目安'
  return `${from}・年収 ¥${fmt(income)}・社会保険料 ¥${fmt(social)}`
}

/** 目安のもとが実績でないところと、少なめに出ている理由。当てはまるものだけ */
function cautions({ bonusEstimated, bonusSocialEstimated, emptyMonths, filledMonths, nearBoundary }) {
  return [
    filledMonths > 0 && `社会保険料を読み取れない月が ${filledMonths}ヶ月あり、給与タブの金額で計算しています`,
    bonusSocialEstimated && '社会保険料を読み取れない賞与は、支給額から推定しています',
    bonusEstimated && '賞与は手取りから推定',
    emptyMonths > 0 && `給与が未入力の月が ${emptyMonths}ヶ月あり、年収に含めていません`,
    nearBoundary && '税率の境界に近いため、低めに見積もっています',
  ].filter(Boolean)
}

function Figure({ label, value, strong }) {
  return (
    <Stack alignItems="center" sx={{ flex: strong ? 1.3 : 1, minWidth: 0 }}>
      <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{label}</Typography>
      <Typography noWrap sx={{
        maxWidth: '100%', fontSize: strong ? 18 : 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
      }}>
        ¥{fmt(value)}
      </Typography>
    </Stack>
  )
}

/**
 * 今年の上限の目安・寄付済み・残り。
 *
 * 年内に使い切らないと消えるので、10〜12 月は開いた状態で始め、残り日数を
 * 見出しにも出す。それまでの月は残りの額だけを見せて畳んでおく。
 */
export default function FurusatoCard() {
  const today = todayStr()
  const year = Number(today.slice(0, 4))
  const yearEnd = Number(today.slice(5, 7)) >= 10

  const [open, setOpen] = useStickyState('kk.furusatoOpen', yearEnd)
  const [other, setOther] = useState(loadOtherDeductions)
  // 12 ヶ月の給与と全カードの 1 年ぶんを読むので、最初の描画のあとに回す
  const data = useAfterPaint(() => furusatoStatus(year), [today, other, getDataVersion()])

  if (data && data.income <= 0) {
    return (
      <Card sx={{ mb: 1.5 }}>
        <CardHeaderBar title={TITLE} />
        <CardContent sx={CONTENT_SX}>
          <Typography variant="body2" color="text.secondary">給与タブに給与を入力すると、目安を計算できます</Typography>
        </CardContent>
      </Card>
    )
  }

  // 保存できなかったときは元の額のまま（知らせは ToastHost が出す）
  const changeOther = (value) => {
    if (saveOtherDeductions(Number(value) || 0)) setOther(loadOtherDeductions())
  }

  const deadline = data?.daysLeft > 0 ? `残り${data.daysLeft}日` : '今日まで'
  const summary = !data ? '集計中' : `残額 ¥${fmt(data.remaining)}${yearEnd ? `・${deadline}` : ''}`

  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar title={TITLE} open={open} onToggle={() => setOpen((v) => !v)} right={summary} />
      <Collapse in={open && !!data} unmountOnExit>
        {data && (
          <CardContent sx={CONTENT_SX}>
            <Stack direction="row" alignItems="flex-end" divider={<Divider orientation="vertical" flexItem />}>
              <Figure label="上限の目安" value={data.limit} />
              <Figure label="寄付済み" value={data.donated} />
              <Figure label="残額" value={data.remaining} strong />
            </Stack>
            <Typography sx={{ mt: 0.75, fontSize: 12, textAlign: 'center', color: 'text.secondary' }}>
              {data.over > 0 ? `上限超過 ¥${fmt(data.over)}（自己負担）` : `12/31 の支払いまで（${deadline}）`}
            </Typography>

            <Box sx={{ mt: 1 }}>
              <Typography sx={CAPTION_SX}>{basisText(data)}</Typography>
              {cautions(data).map((text) => <Typography key={text} sx={CAPTION_SX}>{text}</Typography>)}
              <Typography sx={CAPTION_SX}>
                寄付済みは、カテゴリ・支払先・項目名が「ふるさと納税」や「さとふる」などの今年の支出です
              </Typography>
            </Box>

            <Divider sx={{ my: 1.5 }} />
            <AmountField label="その他の控除（1年分）" value={other ? String(other) : ''} onChange={changeOther} allowZero
              inputSx={{ '& .MuiInputBase-root': { minHeight: 44 } }} />
            <Typography sx={{ ...CAPTION_SX, mt: 0.75 }}>
              扶養・iDeCo・生命保険料・医療費など、所得から控除される額の合計を入力すると、目安に反映します。住宅ローン控除は含めないでください。適用を受けている場合は、上限が下がることがあります。
            </Typography>
          </CardContent>
        )}
      </Collapse>
    </Card>
  )
}
