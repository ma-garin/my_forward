import { Box, Card, CardContent, Divider, Stack, Typography } from '@mui/material'
import CardHeaderBar from './CardHeaderBar'
import { balanceDate } from '../utils/accounts'
import { fmtCycleDate } from '../utils/billingCycle'
import { fmt } from '../utils/finance'
import { paymentCoverage } from '../utils/payability'

const NUM_SX = { fontVariantNumeric: 'tabular-nums', textAlign: 'right', whiteSpace: 'nowrap' }
const CAPTION_SX = { fontSize: 11, color: 'text.secondary' }
const GRID_SX = {
  display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto auto',
  columnGap: 1.5, rowGap: 0.75, alignItems: 'baseline', mt: 0.75,
}

const yen = (n) => (n < 0 ? `−¥${fmt(-n)}` : `¥${fmt(n)}`)

/** 残高が古いときだけ、いつの値かを添える */
function staleNote(updatedAt) {
  const date = balanceDate(updatedAt)
  if (!date) return '残高がいつの値か分かりません'
  return date.stale ? `残高は ${date.label} の値` : null
}

function AccountRows({ group }) {
  const { accountId, name, balance, updatedAt, rows, short } = group
  const note = staleNote(updatedAt)
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="baseline" gap={1}>
        <Typography noWrap sx={{ fontSize: 13, fontWeight: 700, minWidth: 0 }}>{name}</Typography>
        <Typography sx={{ ...NUM_SX, fontSize: 13 }}>¥{fmt(balance)}</Typography>
      </Stack>
      {note && <Typography sx={CAPTION_SX}>{note}</Typography>}

      <Box sx={GRID_SX}>
        <Box sx={{ gridColumn: '1 / 3' }} />
        <Typography sx={{ ...CAPTION_SX, textAlign: 'right' }}>引き落とし額</Typography>
        <Typography sx={{ ...CAPTION_SX, textAlign: 'right' }}>引き落とし後</Typography>
        {rows.map(({ card, ym, payDate, amount, after }) => (
          <Box key={`${card.id}-${ym}`} data-testid="payment-row" sx={{ display: 'contents' }}>
            <Typography sx={{ ...NUM_SX, fontSize: 13 }}>{fmtCycleDate(payDate)}</Typography>
            <Typography noWrap sx={{ fontSize: 13 }}>{card.shortName}</Typography>
            <Typography sx={{ ...NUM_SX, fontSize: 13 }}>¥{fmt(amount)}</Typography>
            <Typography sx={{ ...NUM_SX, fontSize: 13, fontWeight: 700, color: after < 0 ? 'error.main' : 'text.primary' }}>
              {yen(after)}
            </Typography>
          </Box>
        ))}
      </Box>

      {short > 0 && (
        <Typography sx={{ ...NUM_SX, mt: 0.75, fontSize: 14, fontWeight: 700, color: 'error.main' }}>
          不足 ¥{fmt(short)}
        </Typography>
      )}
      {accountId === null && (
        <Typography sx={{ ...CAPTION_SX, mt: 0.5 }}>
          カード設定で引き落とし口座を指定すると、口座ごとに見られます
        </Typography>
      )}
    </Box>
  )
}

/**
 * 引き落とし予定。締めた請求が、口座の残高で足りるかを見せる。
 * 口座が無い・引き落とす請求が無いときは出さない。
 */
export default function PayabilityCard() {
  const groups = paymentCoverage()
  if (groups.length === 0) return null
  const short = groups.reduce((s, g) => s + g.short, 0)

  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar
        title="引き落とし予定"
        right={short > 0 && (
          <Typography variant="caption" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>不足 ¥{fmt(short)}</Typography>
        )}
      />
      <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Stack divider={<Divider />} gap={1.5}>
          {groups.map((g) => <AccountRows key={g.accountId ?? 'all'} group={g} />)}
        </Stack>
        <Typography sx={{ ...CAPTION_SX, mt: 1 }}>締め日を過ぎて額が決まった請求だけを出しています</Typography>
      </CardContent>
    </Card>
  )
}
