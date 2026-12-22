import { useReducer, useState } from 'react'
import { Card, CardContent, Typography, Stack, Divider, Button,
         Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material'
import EditIcon from '@mui/icons-material/Edit'
import { fmt } from '../utils/finance'
import { monthlyBalance } from '../utils/monthly'
import { loadOtherIncome, saveOtherIncome } from '../utils/ccStorage'
import CardHeaderBar from './CardHeaderBar'
import AmountField from './AmountField'

const NUM_SX = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }

/** 入った・出た の合計行 */
function TotalRow({ label, value }) {
  return (
    <Stack direction="row" alignItems="baseline" justifyContent="space-between">
      <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{label}</Typography>
      <Typography sx={{ fontSize: 17, fontWeight: 700, ...NUM_SX }}>{value}</Typography>
    </Stack>
  )
}

/** 合計の内訳。note は計算の根拠 */
function DetailRow({ label, value, note }) {
  return (
    <Stack sx={{ pl: 1.5, py: 0.25 }}>
      <Stack direction="row" justifyContent="space-between" gap={1}>
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{label}</Typography>
        <Typography sx={{ fontSize: 12, color: 'text.secondary', ...NUM_SX }}>{value}</Typography>
      </Stack>
      {note && <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{note}</Typography>}
    </Stack>
  )
}

/**
 * 収支サマリー。「入った → 出た → 残った」の順に並べ、残った額をいちばん大きく出す。
 *
 * 収入・支出の足し方は monthlyBalance 1 つ。ここで足し直すと支出合計や
 * 年次の振り返りと違う数字が同じ画面に並ぶ（実際にそうなっていた）。
 */
export default function IncomeSummaryCard({ ym, isCurrentMonth = false, onChanged }) {
  // 数字は描くたびに保存先から読む。state に写すと、下の支出合計で手取りを
  // 直してもここだけ古い数字が残る
  const [, redraw] = useReducer((n) => n + 1, 0)
  const [draft, setDraft] = useState(null)   // その他収入の入力。null なら閉じている

  const b = monthlyBalance(ym)
  const other = loadOtherIncome(ym)
  const hasIncome = b.income > 0

  const save = () => {
    if (saveOtherIncome(draft, ym) === false) return
    setDraft(null)
    redraw()
    onChanged?.()
  }

  return (
    <>
      <Card sx={{ mb: 1.5 }}>
        <CardHeaderBar title="収支サマリー" />
        <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
          <TotalRow label="入った" value={hasIncome ? `¥${fmt(b.income)}` : '未入力'} />
          {b.salary > 0 && (
            <DetailRow label={`手取り（${b.isActual ? '実績' : '見込み'}）`} value={`¥${fmt(b.salary)}`} />
          )}
          {b.bonus > 0 && <DetailRow label="賞与（手取り）" value={`¥${fmt(b.bonus)}`} />}
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ pl: 1.5 }}>
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>その他収入</Typography>
            <Button
              onClick={() => setDraft(other)} endIcon={<EditIcon sx={{ fontSize: '14px !important' }} />}
              aria-label={other === '' ? 'その他収入を追加' : `その他収入を編集（¥${fmt(b.other)}）`}
              sx={{ minHeight: 40, minWidth: 40, px: 1, mr: 0, fontSize: 12, textDecoration: 'underline', ...NUM_SX }}
            >
              {other === '' ? '追加' : `¥${fmt(b.other)}`}
            </Button>
          </Stack>

          <Divider sx={{ my: 1 }} />

          <TotalRow label="出た" value={`¥${fmt(b.expense)}`} />
          <DetailRow label="カード・現金" value={`¥${fmt(b.cards)}`} />
          {b.fixed > 0 && <DetailRow label="カードを通さない固定費" value={`¥${fmt(b.fixed)}`} />}
          {b.livingBudget > 0 && !b.closed && (
            <DetailRow
              label="生活費の残り" value={`¥${fmt(b.living)}`}
              note={`予算 ${fmt(b.livingBudget)} − 使用 ${fmt(b.livingSpent)}（使用ぶんはカード・現金に入っています）`}
            />
          )}

          <Divider sx={{ my: 1 }} />

          {hasIncome ? (
            <>
              <Stack direction="row" alignItems="baseline" justifyContent="space-between">
                <Typography sx={{ fontSize: 14, fontWeight: 700 }}>残った</Typography>
                <Typography data-testid="balance" sx={{
                  fontSize: 28, lineHeight: 1.2, fontWeight: 700, ...NUM_SX,
                  color: b.balance < 0 ? 'error.main' : 'success.main',
                }}>
                  {b.balance < 0 ? '−' : ''}¥{fmt(Math.abs(b.balance))}
                </Typography>
              </Stack>
              <Typography sx={{ fontSize: 11, color: 'text.secondary', textAlign: 'right' }}>
                収入の {b.savingRate < 0 ? `−${-b.savingRate}` : b.savingRate}%（貯蓄率）{isCurrentMonth && '・月の途中の見込み'}
              </Typography>
            </>
          ) : (
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
              給与タブか、下の「支出合計」で手取りを入れると、残った額が出ます
            </Typography>
          )}
        </CardContent>
      </Card>

      <Dialog open={draft !== null} onClose={() => setDraft(null)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ pb: 1, fontSize: 15 }}>その他収入</DialogTitle>
        <DialogContent sx={{ pt: '8px !important' }}>
          <AmountField value={draft ?? ''} onChange={setDraft} label="金額（円）" allowZero />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDraft(null)} sx={{ minHeight: 40 }}>キャンセル</Button>
          <Button onClick={save} variant="contained" sx={{ minHeight: 40 }}>保存</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
