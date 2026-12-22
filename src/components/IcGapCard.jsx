import { useMemo, useState } from 'react'
import {
  Box, Button, ButtonBase, Card, CardContent, Dialog, DialogActions, DialogContent, DialogTitle,
  Stack, Typography,
} from '@mui/material'
import EditIcon from '@mui/icons-material/Edit'
import { parseAmount } from '../utils/amount'
import AmountField from './AmountField'
import CardHeaderBar from './CardHeaderBar'
import { CARDS, CHART_COLORS, getDataVersion } from '../utils/ccStorage'
import { fmt } from '../utils/finance'
import { clearIcBalance, icGap, registerUnrecorded, saveIcBalance, unrecordedLabel } from '../utils/icGap'
import { toastUndo } from '../utils/toast'
import { isChargeTarget } from '../utils/transfer'

// 並べて見分ける 2 本の棒。明暗どちらの地でも読める色を使う
const SERIES = [
  { key: 'charged',  label: 'チャージ', color: CHART_COLORS[6] },
  { key: 'recorded', label: '記録',     color: CHART_COLORS[2] },
]
const BAR_AREA = 56

const NUM_SX = { fontSize: 15, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }
const CAPTION_SX = { fontSize: 11, color: 'text.secondary' }
const ymLabel = (ym) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月`
const dayLabel = (iso) => {
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function Figure({ label, children }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0, minHeight: 44 }}>
      <Typography sx={CAPTION_SX}>{label}</Typography>
      <Typography noWrap sx={NUM_SX}>{children}</Typography>
    </Box>
  )
}

/** 直近 6 ヶ月の 2 本棒。棒の下に額を添える（押しても額が出ない棒は比べられない） */
function MonthBars({ months }) {
  const max = Math.max(...months.flatMap((m) => [m.charged, m.recorded]))
  if (max <= 0) return null
  return (
    <Box sx={{ mt: 2, display: 'grid', gridTemplateColumns: '56px repeat(6, minmax(0, 1fr))', rowGap: 0.25 }}>
      <Box />
      {months.map((m) => (
        <Box key={m.ym} aria-hidden
          sx={{ height: BAR_AREA, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: '2px', borderBottom: 1, borderColor: 'divider' }}>
          {SERIES.map((s) => (
            <Box key={s.key} sx={{
              width: 10, height: `${(Math.max(m[s.key], 0) / max) * 100}%`,
              bgcolor: s.color, borderRadius: '3px 3px 0 0',
            }} />
          ))}
        </Box>
      ))}
      <Box />
      {months.map((m) => (
        <Typography key={m.ym} sx={{ fontSize: 11, textAlign: 'center', color: 'text.secondary' }}>
          {Number(m.ym.slice(5))}月
        </Typography>
      ))}
      {SERIES.map((s) => [
        <Stack key={s.key} direction="row" alignItems="center" gap={0.5}>
          <Box sx={{ width: 8, height: 8, borderRadius: '2px', flexShrink: 0, bgcolor: s.color }} />
          <Typography sx={{ fontSize: 10, color: 'text.secondary', whiteSpace: 'nowrap' }}>{s.label}</Typography>
        </Stack>,
        ...months.map((m) => (
          <Typography key={`${s.key}-${m.ym}`}
            sx={{ fontSize: 10, textAlign: 'center', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
            {m[s.key] ? fmt(m[s.key]) : '–'}
          </Typography>
        )),
      ])}
    </Box>
  )
}

function BalanceDialog({ cardId, current, onClose }) {
  const [value, setValue] = useState(current === null ? '' : String(current))
  const save = () => { if (saveIcBalance(cardId, parseAmount(value))) onClose() }
  const clear = () => { clearIcBalance(cardId); onClose() }
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontSize: 16 }}>{CARDS[cardId]?.shortName} の今の残高</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          アプリで今見えている残高を入れてください。
        </Typography>
        <AmountField label="残高" value={value} onChange={setValue} allowZero />
      </DialogContent>
      <DialogActions>
        {current !== null && (
          <Button color="inherit" onClick={clear} sx={{ mr: 'auto', minHeight: 40 }}>残高を消す</Button>
        )}
        <Button color="inherit" onClick={onClose} sx={{ minHeight: 40 }}>キャンセル</Button>
        <Button variant="contained" disableElevation disabled={value === ''} onClick={save} sx={{ minHeight: 40 }}>
          保存
        </Button>
      </DialogActions>
    </Dialog>
  )
}

/** 差の読み方と、次にすることを 1 つだけ出す */
function Result({ data, onEditBalance, onRegister, category }) {
  const { charged, recorded, balance, balanceAt, gap, stale } = data
  if (gap <= 0) {
    return (
      <Box sx={{ mt: 1.5 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 700, color: 'success.main' }}>記録が揃っています</Typography>
        {gap < 0 && (
          <Typography sx={CAPTION_SX}>
            記録と残高のほうが ¥{fmt(-gap)} 多くなっています。現金などでチャージした分は、ここには入りません。
          </Typography>
        )}
      </Box>
    )
  }
  // 残高が分からないうちは、差のうちいくらが使った分なのか決められない
  const known = balance !== null && !stale
  const formula = `¥${fmt(charged)} − ¥${fmt(recorded)}${balance === null ? '' : ` − ¥${fmt(balance)}`}`
  return (
    <Box sx={{ mt: 1.5 }}>
      <Typography sx={{ fontSize: 16, fontWeight: 700 }}>{known ? '未記録' : '差'} ¥{fmt(gap)}</Typography>
      <Typography sx={CAPTION_SX}>
        {formula}
        {balance === null && '。今の残高を入れると、記録していない額が分かります。'}
        {stale && `。残高は ${dayLabel(balanceAt)} の値で、そのあとにチャージがあります。今の残高に直してください。`}
      </Typography>
      <Button fullWidth variant="contained" disableElevation sx={{ mt: 1, minHeight: 44 }}
        onClick={known ? onRegister : onEditBalance}>
        {known ? `¥${fmt(gap)} を${category}として登録` : '今の残高を入力'}
      </Button>
    </Box>
  )
}

/**
 * チャージと記録の差。
 *
 * 交通系 IC や電子マネーは、チャージは通知で残るのに使った分は手入力なので、
 * 抜けても気づけない。チャージの記録が 1 件も無いうちは比べるものが無いので出さない。
 *
 * @param {() => void} onChanged 変動費を増やした・戻したときに呼ぶ（一覧の読み直し）
 */
export default function IcGapCard({ cardId, onChanged }) {
  // 全期間の記録を読むので、データが変わったときだけ計算し直す
  const [version, setVersion] = useState(getDataVersion)
  const latest = getDataVersion()
  if (latest !== version) setVersion(latest)

  const data = useMemo(
    () => (version >= 0 && isChargeTarget(cardId) ? icGap(cardId) : null),
    [cardId, version],
  )
  const [editingBalance, setEditingBalance] = useState(false)

  if (!data || data.charged <= 0) return null

  const { category } = unrecordedLabel(cardId)
  const refresh = () => { setVersion(getDataVersion()); onChanged?.() }

  // 保存できなかった知らせは ToastHost が出す。画面は変えない
  const quietly = (fn) => { try { return fn() } catch { return null } }

  const register = () => {
    const done = quietly(() => registerUnrecorded(cardId, data.gap))
    if (!done) return
    refresh()
    toastUndo(`¥${fmt(data.gap)} を${category}として登録しました`, () => {
      quietly(done.undo)
      refresh()
    })
  }

  const closeBalance = () => { setEditingBalance(false); setVersion(getDataVersion()) }

  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar
        title="チャージと記録の差"
        right={
          <Typography sx={{ color: 'rgba(255,255,255,.75)', fontSize: 11, whiteSpace: 'nowrap' }}>
            {ymLabel(data.since)}からの合計
          </Typography>
        }
      />
      <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 2 } }}>
        <Stack direction="row" gap={1}>
          <Figure label="チャージ">¥{fmt(data.charged)}</Figure>
          <Figure label="記録">¥{fmt(data.recorded)}</Figure>
          <ButtonBase onClick={() => setEditingBalance(true)} aria-label="残高を入力"
            sx={{ flex: 1, minWidth: 0, minHeight: 44, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start', borderRadius: 1 }}>
            <Stack component="span" direction="row" alignItems="center" gap={0.5} sx={CAPTION_SX}>
              残高{data.balanceAt && `（${dayLabel(data.balanceAt)}）`}
              <EditIcon sx={{ fontSize: 12 }} />
            </Stack>
            <Typography component="span" noWrap sx={{ ...NUM_SX, maxWidth: '100%' }}>
              {data.balance === null ? '未入力' : `¥${fmt(data.balance)}`}
            </Typography>
          </ButtonBase>
        </Stack>
        <Result data={data} category={category}
          onEditBalance={() => setEditingBalance(true)} onRegister={register} />
        <MonthBars months={data.months} />
      </CardContent>
      {editingBalance && (
        <BalanceDialog cardId={cardId} current={data.balance} onClose={closeBalance} />
      )}
    </Card>
  )
}
