import { Box, Button, Card, CardContent, Stack, Typography } from '@mui/material'
import { fmt } from '../utils/finance'

/**
 * サブスクの提案。毎月・同じ相手・同額の支払いが続いたら固定費にするよう勧める。
 * 検出は utils/subscriptions.js、固定費への登録は画面側（onAdopt）が行う。
 */
export default function SubscriptionCard({ candidates, onAdopt, onReject }) {
  if (candidates.length === 0) return null

  return (
    <Card sx={{ mb: 1.5, bgcolor: 'var(--tint-orange)' }}>
      <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Typography variant="caption" fontWeight={700}>毎月の支払いが見つかりました</Typography>
        {candidates.map((c) => (
          <Stack key={c.key} direction="row" alignItems="center" gap={0.5} sx={{ mt: 0.5 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography fontSize={13} fontWeight={600} noWrap>{c.payee || c.name} ¥{fmt(c.amount)}</Typography>
              <Typography variant="caption" color="text.secondary" noWrap component="p">
                {c.months}ヶ月連続 · {c.category}
              </Typography>
            </Box>
            <Button size="small" variant="contained" disableElevation onClick={() => onAdopt(c)}
              sx={{ minHeight: 40, fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 }}>
              固定費にする
            </Button>
            <Button size="small" color="inherit" onClick={() => onReject(c)}
              sx={{ minHeight: 40, minWidth: 0, fontSize: 12, color: 'text.secondary', flexShrink: 0 }}>
              非表示
            </Button>
          </Stack>
        ))}
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
          変動費として記録した月はそのまま残り、次の月から固定費に入ります
        </Typography>
      </CardContent>
    </Card>
  )
}
