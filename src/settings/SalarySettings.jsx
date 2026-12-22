import { useState } from 'react'
import {
  Box, Button, Divider, FormControl, FormControlLabel, FormLabel,
  Radio, RadioGroup, Stack, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import { AddSalaryItemDialog, OvertimeUnitField, SalaryAmountField, SalaryItemRow } from '../components/SalaryFields'
import { primaryCutoffDay } from '../utils/ccStorage'
import { currentBillingYm, loadPayMonthOffset, savePayMonthOffset } from '../utils/finance'
import { useSalaryMonth } from '../utils/useSalaryMonth'

const PAY_FIELDS = [
  { key: 'shokunokyuu',   label: '基本給（職能給）', note: '残業単価と雇用保険の計算にも使います' },
  { key: 'jyuutakuteate', label: '住宅手当' },
  { key: 'tsuukinteate',  label: '通勤手当', note: '所得税はかかりません' },
  { key: 'shinyateate',   label: '深夜手当' },
  { key: 'tokumei',       label: '特命手当' },
]
const DEDUCTION_FIELDS = [
  { key: 'kenkouhoken',   label: '健康保険' },
  { key: 'kouseinenkin',  label: '厚生年金' },
  { key: 'jyuuminzei',    label: '住民税' },
  { key: 'kumiaifi',      label: '組合費',   note: '0 円なら給与タブに出しません' },
  { key: 'shokuhi',       label: '食事補助', note: '0 円なら給与タブに出しません' },
]

function Section({ title, children }) {
  return (
    <Box component="section" sx={{ mb: 2 }}>
      <Typography variant="body2" component="h3" color="text.secondary" fontWeight={700} sx={{ mb: 0.5 }}>
        {title}
      </Typography>
      {children}
      <Divider sx={{ mt: 2 }} />
    </Box>
  )
}

function PayMonthSetting() {
  const [offset, setOffset] = useState(loadPayMonthOffset)
  const change = (e) => {
    const next = Number(e.target.value)
    if (savePayMonthOffset(next)) setOffset(next)
  }
  return (
    <FormControl>
      <FormLabel id="pay-month-label" sx={{ fontSize: 13 }}>たとえば 12 月分の給与は</FormLabel>
      <RadioGroup aria-labelledby="pay-month-label" value={String(offset)} onChange={change}>
        <FormControlLabel value="0" control={<Radio />} label="その月（12 月）に受け取る" />
        <FormControlLabel value="1" control={<Radio />} label="翌月（1 月）に受け取る" />
      </RadioGroup>
      <Typography variant="caption" color="text.secondary">
        所得税の税額表（受け取る日の年で決まります）と、社会保険料の予告に使います。
      </Typography>
    </FormControl>
  )
}

export default function SalarySettings() {
  const [ym] = useState(() => currentBillingYm(primaryCutoffDay()))
  const { data, update, setFixed, addItem, editItem, removeItem } = useSalaryMonth(ym)
  const [adding, setAdding] = useState(null) // 'payItems' | 'dedItems' | null
  const [year, month] = ym.split('-').map(Number)

  const amountFields = (fields) => fields.map((f) => (
    <SalaryAmountField key={f.key} label={f.label} note={f.note}
      value={data.fixed[f.key]} onCommit={(n) => setFixed(f.key, n)} />
  ))

  const customItems = (listKey) => (
    <>
      {data[listKey].map((item) => (
        <SalaryItemRow key={item.id} item={item} withTax={listKey === 'payItems'}
          onEdit={(fields) => editItem(listKey, item.id, fields)}
          onDelete={() => removeItem(listKey, item.id)} />
      ))}
      <Button startIcon={<AddIcon />} onClick={() => setAdding(listKey)} sx={{ minHeight: 40, fontSize: 12 }}>
        {listKey === 'payItems' ? '支給の項目を追加' : '控除の項目を追加'}
      </Button>
    </>
  )

  return (
    <Box sx={{ p: 2 }}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {year}年{month}月の給与から使います。入れた内容はその場で保存され、先の月にも引き継がれます。
      </Typography>

      <Section title="給与の月と支給日"><PayMonthSetting /></Section>

      <Section title="毎月の支給">
        <Stack>{amountFields(PAY_FIELDS)}</Stack>
        {customItems('payItems')}
      </Section>

      <Section title="残業">
        <OvertimeUnitField fixed={data.fixed} value={data.customUnit}
          onCommit={(customUnit) => update(() => ({ customUnit }))} />
      </Section>

      <Section title="毎月の控除">
        <Stack>{amountFields(DEDUCTION_FIELDS)}</Stack>
        {customItems('dedItems')}
      </Section>

      <AddSalaryItemDialog
        open={adding !== null}
        withTax={adding === 'payItems'}
        title={adding === 'dedItems' ? '控除の項目を追加' : '支給の項目を追加'}
        onClose={() => setAdding(null)}
        onAdd={(item) => addItem(adding, item)}
      />
    </Box>
  )
}
