import { useId } from 'react'
import { Box, FormControlLabel, FormLabel, Radio, RadioGroup } from '@mui/material'
import { ymLabel, ymOfDate } from '../utils/date'

/** 「3月」。今年でなければ年も付ける */
const monthLabel = (ym) =>
  (ym.slice(0, 4) === ymOfDate().slice(0, 4) ? `${Number(ym.slice(5))}月` : ymLabel(ym))

/** 固定費を直したとき。from: 見ている月から / all: 過去の月も */
const editScopes = (ym) => [
  ['from', `${monthLabel(ym)}から変更（過去の月は変更しない）`],
  ['all', '過去の月もすべて変更'],
]

/** 固定費を新しく足すとき */
const addScopes = (ym) => [
  ['all', '過去の月にも反映'],
  ['from', `${ymLabel(ym)}から反映`],
]

// 直して初めて出る欄なので、画面の外に出たままだと気づかない
const revealOnMount = (el) => { el?.scrollIntoView?.({ block: 'nearest' }) }

/**
 * 固定費の変更を、どの月から効かせるかの選択。固定費は 1 件の定義を全部の月で
 * 使うので、カードの固定費でも家賃などの内訳でも、同じ聞き方をする。
 *
 * @param {string} ym 見ている請求月
 * @param {boolean} [adding] 直すのではなく、新しく足すときの選択肢にする
 */
export default function ScopeChoice({ question, ym, adding = false, value, onChange }) {
  const id = useId()
  return (
    <Box ref={revealOnMount} sx={{ bgcolor: 'var(--surface-subtle)', borderRadius: 1, px: 1.5, py: 1 }}>
      <FormLabel id={id} sx={{ fontSize: 12 }}>{question}</FormLabel>
      <RadioGroup aria-labelledby={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {(adding ? addScopes : editScopes)(ym).map(([v, text]) => (
          <FormControlLabel key={v} value={v} control={<Radio size="small" />} label={text}
            slotProps={{ typography: { fontSize: 12 } }} sx={{ minHeight: 40, mr: 0 }} />
        ))}
      </RadioGroup>
    </Box>
  )
}
