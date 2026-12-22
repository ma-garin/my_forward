import { useMemo } from 'react'
import { Box, Typography } from '@mui/material'
import { ExpenseGroupHeader, ExpenseRow } from './CCExpenseViews'
import { fmt } from '../utils/finance'

// 固定費の繰り返し設定を補足行のテキストにまとめる
function recurrenceNotes(item) {
  const notes = []
  const rec = item.recurrence ?? 'monthly'
  if (rec === 'monthly' && item.startYm && !item.endYm) notes.push(`${item.startYm.replace('-', '/')}〜`)
  if (rec === 'interval') notes.push(`${item.intervalMonths}ヶ月ごと${item.baseYm ? `（基準 ${item.baseYm.replace('-', '/')}）` : ''}`)
  if (rec === 'once' && item.targetYm) notes.push(`${item.targetYm.replace('-', '/')}のみ`)
  if (item.endYm) notes.push(`${item.endYm.replace('-', '/')}で終了`)
  return notes
}

// 固定費リスト。変動費と同じ ExpenseRow / ExpenseGroupHeader を使い、
// 変動費が「日付」でグループ化するのに合わせて「支払日」でグループ化する。
export default function FixedExpenseTable({ fixedList, onEdit, onDelete, billedIds = [], onToggleBilled }) {
  // 並べ替え・累計・グループ化・補足行は fixedList が変わったときだけ計算する
  // （親の再レンダーごとにやり直さない）。行の props 参照も安定するので
  // ExpenseRow の memo が効く。
  const grouped = useMemo(() => {
    const sorted = [...fixedList].sort((a, b) => (a.day ?? 99) - (b.day ?? 99))
    const out = []
    let running = 0
    sorted.forEach(item => {
      running += item.amount
      // 固定費は消費分類を持たない。既存データに残っていても行には出さない。
      const { spendType: _drop, ...rest } = item
      const row  = { ...rest, sub: `累計 ¥${fmt(running)}`, notes: recurrenceNotes(item) }
      const key  = item.day == null ? '—' : String(item.day)
      const last = out[out.length - 1]
      if (last && last.key === key) { last.items.push(row); last.total += item.amount }
      else out.push({ key, items: [row], total: item.amount })
    })
    return out
  }, [fixedList])

  if (fixedList.length === 0) return (
    <Typography variant="caption" color="text.secondary" sx={{ px: 2, py: 1.5, display: 'block' }}>
      この月の固定費はありません。見出しの＋から追加できます
    </Typography>
  )

  return (
    <Box>
      {grouped.map(({ key, items, total }) => (
        <Box key={key}>
          <ExpenseGroupHeader label={key === '—' ? '支払日未設定' : `${key}日払い`} total={total} />
          {items.map(item => (
            <ExpenseRow
              key={item.id}
              item={item}
              sub={item.sub}
              notes={item.notes}
              billed={billedIds.includes(item.id)}
              onToggleBilled={onToggleBilled}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </Box>
      ))}
    </Box>
  )
}
