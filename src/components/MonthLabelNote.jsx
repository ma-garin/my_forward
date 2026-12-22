import { Box, Button, Typography } from '@mui/material'
import { dismissMonthLabelNote, monthLabelNoteNeeded } from '../utils/ccStorage'
import { addMonth, todayStr, ymLabel } from '../utils/date'
import { savedBonuses } from '../utils/finance'
import { yen } from '../utils/expenseTotals'

const monthOf = (ym) => `${Number(ym.slice(5, 7))}月`

/**
 * 前の版から上げた端末にだけ出す、家計タブの見え方が変わったことの知らせ。
 * 閉じるまで残す（いつ家計タブを開くかは分からないため）。
 */
export default function MonthLabelNote({ onClosed }) {
  if (!monthLabelNoteNeeded()) return null
  const now = todayStr().slice(0, 7)
  // 前の版は、賞与の手取りを入れてあっても収入に足していなかった
  const bonuses = savedBonuses()
  return (
    <Box role="status" sx={{ mb: 1.5, px: 1.5, py: 1, borderRadius: 1, bgcolor: 'var(--tint-blue)' }}>
      <Typography sx={{ fontSize: 13 }}>
        月の見出しを、カードの請求月に合わせました。前の版で「{monthOf(now)}」に出ていた手取りや支出は、「{monthOf(addMonth(now, -1))}」に出ます。
      </Typography>
      {bonuses.length > 0 && (
        <Typography sx={{ mt: 0.75, fontSize: 13 }}>
          入れてあった賞与（{bonuses.map((b) => `${ymLabel(b.ym)} ${yen(b.amount)}`).join('、')}）も収入に数えます。「その他収入」にも入れていたら、給与タブでその月の賞与を消してください。
        </Typography>
      )}
      <Button size="small" sx={{ minHeight: 40, fontSize: 12 }}
        onClick={() => { dismissMonthLabelNote(); onClosed?.() }}>
        閉じる
      </Button>
    </Box>
  )
}
