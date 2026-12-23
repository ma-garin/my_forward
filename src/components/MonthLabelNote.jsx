import { Box, Button, Typography } from '@mui/material'
import { dismissMonthLabelNote, monthLabelNoteYm } from '../utils/ccStorage'
import { addMonth, ymLabel } from '../utils/date'
import { savedBonuses } from '../utils/finance'
import { yen } from '../utils/expenseTotals'

const monthOf = (ym) => `${Number(ym.slice(5, 7))}月`

/**
 * 前の版から上げた端末にだけ出す、家計タブの見え方が変わったことの知らせ。
 * 閉じるまで残す（いつ家計タブを開くかは分からないため）。
 */
export default function MonthLabelNote({ onClosed }) {
  const ym = monthLabelNoteYm()
  if (!ym) return null
  // 前の版は、賞与の手取りを入れてあっても収入に足していなかった
  const bonuses = savedBonuses()
  return (
    <Box role="status" sx={{ mb: 1.5, px: 1.5, py: 1, borderRadius: 1, bgcolor: 'var(--tint-blue)' }}>
      <Typography sx={{ fontSize: 13 }}>
        月の表示を、カードの請求月に統一しました。以前のバージョンで「{monthOf(ym)}」に表示されていた手取りとその他収入は、「{monthOf(addMonth(ym, -1))}」に表示されます。
      </Typography>
      {bonuses.length > 0 && (
        <Typography sx={{ mt: 0.75, fontSize: 13 }}>
          入力済みの賞与（{bonuses.map((b) => `${ymLabel(b.ym)} ${yen(b.amount)}`).join('、')}）も収入に含めます。「その他収入」にも入力している場合は、給与タブでその月の賞与を削除してください。
        </Typography>
      )}
      <Button size="small" sx={{ minHeight: 40, fontSize: 12 }}
        onClick={() => { dismissMonthLabelNote(); onClosed?.() }}>
        閉じる
      </Button>
    </Box>
  )
}
