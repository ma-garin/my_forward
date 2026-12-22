import { useState, useEffect, useRef } from 'react'
import {
  Box, Button, Card, CardContent, Chip, Divider, IconButton, Stack,
  ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material'
import EditIcon from '@mui/icons-material/Edit'
import CheckIcon from '@mui/icons-material/Check'
import AddIcon from '@mui/icons-material/Add'
import RemoveIcon from '@mui/icons-material/Remove'
import CardHeaderBar from '../components/CardHeaderBar'
import MonthNav from '../components/MonthNav'
import ResidentTaxCard from '../components/ResidentTaxCard'
import ShahoCard from '../components/ShahoCard'
import {
  AddSalaryItemDialog, OvertimeUnitField, SalaryAmountField, SalaryItemRow,
} from '../components/SalaryFields'
import { isCardVisible } from '../utils/cardVisibility'
import { primaryCutoffDay } from '../utils/ccStorage'
import { addMonth, ymStr, ymLabel } from '../utils/date'
import {
  currentBillingYm, fmt, getBonusCycleInfo, getSalaryBonusTakeHome, isBonusMonth,
  loadBonusCycleSettings, loadPayMonthOffset, loadSalaryMonth, payYmFor,
  salaryBreakdown, saveBonusCycleSettings, saveSalaryMonth,
} from '../utils/finance'
import { NEW_WITHHOLDING_YM } from '../utils/taxTables'
import { useSalaryMonth } from '../utils/useSalaryMonth'
import { useStickyState } from '../utils/useStickyState'

const monthOf = (ym) => Number(ym.slice(5, 7))

/** 残業時間（小数の時間）を時と分に分ける */
function splitHours(overtime) {
  const hours = Math.floor(overtime)
  return { hours, minutes: Math.min(59, Math.max(0, Math.round((overtime - hours) * 60))) }
}

// ─── 行の部品 ────────────────────────────────────────────────

function SectionCard({ title, children }) {
  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar title={title} />
      <CardContent sx={{ px: 2, py: 1, '&:last-child': { pb: 1.5 } }}>
        {children}
      </CardContent>
    </Card>
  )
}

// 区切り線は行の側でなくここで引く。0 円で出さない行の分まで線が残らない。
// 編集中は欄の枠があるので引かない（欄の名前に線が重なる）
const ROWS_SX = {
  '& > * + *': { borderTop: '1px solid var(--divider)' },
}

const TAG_SX = {
  固定: { bgcolor: 'var(--surface-muted)', color: 'text.secondary' },
  自動: { bgcolor: 'var(--tint-mint)', color: 'success.main' },
  手動: { bgcolor: 'var(--tint-blue)', color: 'var(--on-tint-blue)' },
}

/** 見るだけの 1 行。tag は金額の決まり方（固定 / 自動 / 手動） */
function AmountRow({ label, tag, value, note }) {
  return (
    <Box sx={{ py: 0.75 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
        <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0 }}>
          <Typography variant="body2" color="text.secondary" noWrap>{label}</Typography>
          {tag && <Chip label={tag} size="small" sx={{ height: 18, fontSize: 11, flexShrink: 0, ...TAG_SX[tag] }} />}
        </Stack>
        <Typography variant="body2" fontWeight={500} sx={{ flexShrink: 0 }}>¥{fmt(value)}</Typography>
      </Stack>
      {note && <Typography variant="caption" color="text.secondary">{note}</Typography>}
    </Box>
  )
}

/** 毎月決まった額の行。optional は 0 円なら編集中だけ出す */
function FixedRow({ label, fieldKey, optional, editMode, salary }) {
  const value = salary.data.fixed[fieldKey]
  if (!editMode) return value > 0 || !optional ? <AmountRow label={label} tag="固定" value={value} /> : null
  return (
    <SalaryAmountField label={label} value={value}
      onCommit={(n) => salary.setFixed(fieldKey, n)}
      onDelete={optional && value > 0 ? () => salary.clearFixed(fieldKey, label) : undefined} />
  )
}

/** 計算で出す控除。明細と違うときは手で入れた額を優先する */
function OverrideRow({ label, value, fieldKey, note, editMode, salary }) {
  const manual = salary.data.fixed[fieldKey] != null
  if (!editMode) return <AmountRow label={label} tag={manual ? '手動' : '自動'} value={value} note={note} />
  return (
    <SalaryAmountField label={label} value={value} note={note}
      onCommit={(n) => { if (n !== value) salary.setFixed(fieldKey, n) }}
      action={manual && (
        <Button onClick={() => salary.setFixed(fieldKey, null)} sx={{ minHeight: 40, fontSize: 12, flexShrink: 0 }}>
          自動計算に戻す
        </Button>
      )} />
  )
}

function CustomRows({ listKey, editMode, salary, onAdd }) {
  return (
    <>
      {salary.data[listKey].map((item) => (editMode ? (
        <SalaryItemRow key={item.id} item={item} withTax={listKey === 'payItems'}
          onEdit={(fields) => salary.editItem(listKey, item.id, fields)}
          onDelete={() => salary.removeItem(listKey, item.id)} />
      ) : (
        <AmountRow key={item.id} label={item.label} value={item.amount}
          note={listKey === 'payItems' && !item.taxable ? '所得税・雇用保険の対象外として計算' : undefined} />
      )))}
      {editMode && (
        <Button startIcon={<AddIcon />} onClick={onAdd} sx={{ minHeight: 40, fontSize: 12 }}>
          項目を追加
        </Button>
      )}
    </>
  )
}

function TotalRow({ label, value, color }) {
  return (
    <>
      <Divider sx={{ my: 0.5 }} />
      <Stack direction="row" justifyContent="space-between" sx={{ pt: 0.5 }}>
        <Typography variant="body2" fontWeight={600}>{label}</Typography>
        <Typography variant="body2" fontWeight={700} color={color}>¥{fmt(value)}</Typography>
      </Stack>
    </>
  )
}

// ─── ドラムロール ─────────────────────────────────────────────

const DRUM_ITEM_H = 36

function DrumRoll({ label, items, value, onChange }) {
  const ref = useRef(null)
  const timerRef = useRef(null)
  // 指で動かしたときだけ値を変える。画面を開いたときや月を替えたときの
  // 自動の位置合わせまで拾うと、見ただけで残業時間が保存されてしまう
  const touched = useRef(false)
  const positioned = useRef(false)
  const latest = useRef({ value, onChange })
  const idx = Math.max(0, items.indexOf(value))

  // 止まるのを待つ間に、もう片方のドラムが先に決まることがある
  useEffect(() => { latest.current = { value, onChange } })

  useEffect(() => {
    touched.current = false
    ref.current?.scrollTo({ top: idx * DRUM_ITEM_H, behavior: positioned.current ? 'smooth' : 'auto' })
    positioned.current = true
  }, [idx])

  useEffect(() => () => clearTimeout(timerRef.current), [])

  const markTouched = () => { touched.current = true }

  const handleScroll = () => {
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      const el = ref.current
      // 隠れているタブでは位置が 0 と読める
      if (!touched.current || !el || el.clientHeight === 0) return
      const next = items[Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / DRUM_ITEM_H)))]
      if (next !== latest.current.value) latest.current.onChange(next)
    }, 150)
  }

  const handleKeyDown = (e) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key]
    if (!step) return
    e.preventDefault()
    const next = items[idx + step]
    if (next !== undefined) onChange(next)
  }

  return (
    <Box
      ref={ref}
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={items[0]}
      aria-valuemax={items[items.length - 1]}
      onScroll={handleScroll}
      onPointerDown={markTouched}
      onTouchStart={markTouched}
      onWheel={markTouched}
      onKeyDown={handleKeyDown}
      sx={{
        height: DRUM_ITEM_H * 3,
        overflowY: 'scroll',
        scrollSnapType: 'y mandatory',
        scrollbarWidth: 'none',
        '&::-webkit-scrollbar': { display: 'none' },
        border: '1px solid var(--divider)',
        borderRadius: 1,
        WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 33%, black 67%, transparent)',
        maskImage: 'linear-gradient(to bottom, transparent, black 33%, black 67%, transparent)',
        width: 52,
        flexShrink: 0,
      }}
    >
      <Box sx={{ height: DRUM_ITEM_H, flexShrink: 0 }} />
      {items.map((item) => (
        <Box key={item} onClick={() => onChange(item)}
          sx={{
            height: DRUM_ITEM_H, scrollSnapAlign: 'center',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 15, cursor: 'pointer', userSelect: 'none',
            fontWeight: item === value ? 700 : 400,
            color: item === value ? 'text.primary' : 'text.disabled',
          }}>
          {String(item).padStart(2, '0')}
        </Box>
      ))}
      <Box sx={{ height: DRUM_ITEM_H, flexShrink: 0 }} />
    </Box>
  )
}

const HOUR_ITEMS = Array.from({ length: 81 }, (_, i) => i)
const MINUTE_ITEMS = Array.from({ length: 60 }, (_, i) => i)
const STEP_SX = { width: 40, height: 40 }

function DrumWithSteps({ name, unit, items, value, onChange }) {
  const last = items[items.length - 1]
  return (
    <Stack alignItems="center" gap={0.5}>
      <Stack direction="row" alignItems="center">
        <IconButton aria-label={`${name}を1${unit}減らす`} onClick={() => onChange(value - 1)} disabled={value <= 0} sx={STEP_SX}>
          <RemoveIcon fontSize="small" />
        </IconButton>
        <DrumRoll label={name} items={items} value={value} onChange={onChange} />
        <IconButton aria-label={`${name}を1${unit}増やす`} onClick={() => onChange(value + 1)} disabled={value >= last} sx={STEP_SX}>
          <AddIcon fontSize="small" />
        </IconButton>
      </Stack>
      <Typography variant="caption" color="text.secondary">{unit}</Typography>
    </Stack>
  )
}

function OvertimeInput({ overtime, onChange }) {
  const { hours, minutes } = splitHours(overtime)
  // 丸めずに渡す（丸めると「分」がずれ、残業代が表示の式と合わなくなる）
  const commit = (h, m) => onChange(h + m / 60)
  return (
    <Stack direction="row" gap={1} justifyContent="center" sx={{ my: 1 }}>
      <DrumWithSteps name="残業の時間" unit="時間" items={HOUR_ITEMS} value={hours} onChange={(h) => commit(h, minutes)} />
      <DrumWithSteps name="残業の分" unit="分" items={MINUTE_ITEMS} value={minutes} onChange={(m) => commit(hours, m)} />
    </Stack>
  )
}

// ─── 手取りサマリー ───────────────────────────────────────────

function ResultCard({ ym, breakdown, gross, bonus, bonusLabel }) {
  return (
    <Card sx={{ mb: 2, bgcolor: 'var(--surface-header)', color: 'common.white' }}>
      <CardContent sx={{ px: 3, py: 2, '&:last-child': { pb: 2 } }}>
        <Typography variant="caption" sx={{ opacity: .8 }}>{ymLabel(ym)}の手取り（見込み）</Typography>
        <Typography variant="h4" sx={{ fontWeight: 700, mt: 0.25, letterSpacing: -0.5 }}>
          ¥{fmt(breakdown.takeHome)}
        </Typography>
        <Typography variant="caption" sx={{ opacity: .8, display: 'block' }}>
          支給 ¥{fmt(gross)} − 控除 ¥{fmt(breakdown.totalDed)}
        </Typography>
        {bonus > 0 && (
          <Typography variant="caption" sx={{ opacity: .8, display: 'block' }}>
            ほかに{bonusLabel}の手取り ¥{fmt(bonus)}
          </Typography>
        )}
      </CardContent>
    </Card>
  )
}

function EmptyResultCard({ onStart }) {
  return (
    <Card sx={{ mb: 2 }}>
      <CardContent sx={{ px: 2, py: 2, '&:last-child': { pb: 2 } }}>
        <Typography variant="body2" fontWeight={600}>
          給与設定で基本給を入れると手取りを計算します
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
          右上の歯車から「給与設定」を開くか、この画面でも入れられます。
        </Typography>
        {isCardVisible('sal.pay') && (
          <Button variant="contained" onClick={onStart} sx={{ mt: 1, minHeight: 40 }}>基本給を入れる</Button>
        )}
      </CardContent>
    </Card>
  )
}

// ─── 賞与 ─────────────────────────────────────────────────────

/**
 * 賞与の手取りを保存する。入れるのは収入に数える月だけにする。
 * 数える月を切り替える前に入れた額がもう片方の月に残っていると、消しても
 * その額が収入に出続けるので、一緒に空にする。
 */
function saveBonus({ targetYm, previousYm, currentYm }, value) {
  const otherYm = targetYm === previousYm ? currentYm : previousYm
  if (!saveSalaryMonth(targetYm, { ...loadSalaryMonth(targetYm), bonusTakeHome: value })) return
  const other = loadSalaryMonth(otherYm)
  if (other.bonusTakeHome) saveSalaryMonth(otherYm, { ...other, bonusTakeHome: '' })
}

function BonusCard({ ym, cycle, onChanged, onOpenMonth }) {
  const amount = getSalaryBonusTakeHome(cycle.targetYm)

  const changeMode = (_, mode) => {
    if (!mode) return
    saveBonusCycleSettings({ ...loadBonusCycleSettings(), [cycle.season]: mode })
    onChanged()
  }

  return (
    <SectionCard title={cycle.label}>
      {cycle.targetYm === ym ? (
        <SalaryAmountField label="賞与の手取り" value={amount}
          note={`${ymLabel(ym)}の家計の収入に足します。`}
          onCommit={(n) => { if (n !== amount) saveBonus(cycle, n > 0 ? String(n) : ''); onChanged() }} />
      ) : (
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{ py: 0.75 }}>
          <Typography variant="body2">
            {amount > 0
              ? `¥${fmt(amount)} を ${monthOf(cycle.targetYm)}月の収入に数えています`
              : `${monthOf(cycle.targetYm)}月の画面で入れます`}
          </Typography>
          <Button onClick={() => onOpenMonth(cycle.targetYm)} sx={{ minHeight: 40, flexShrink: 0 }}>
            {monthOf(cycle.targetYm)}月を開く
          </Button>
        </Stack>
      )}
      <Divider sx={{ my: 1 }} />
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
        賞与をどちらの月の収入に数えるか（毎年この設定を使います）
      </Typography>
      <ToggleButtonGroup exclusive fullWidth value={cycle.mode} onChange={changeMode}
        aria-label={`${cycle.label}を数える月`}
        sx={{ '& .MuiToggleButton-root': { minHeight: 40, py: 0, fontSize: 13, textTransform: 'none' } }}>
        <ToggleButton value="previous">{monthOf(cycle.previousYm)}月（前月）</ToggleButton>
        <ToggleButton value="current">{monthOf(cycle.currentYm)}月（当月）</ToggleButton>
      </ToggleButtonGroup>
    </SectionCard>
  )
}

// ─── メインコンポーネント ────────────────────────────────────

export default function SalarySimulation() {
  const currentYm = currentBillingYm(primaryCutoffDay())
  const [ym, setYm] = useStickyState('sal.ym', currentYm)
  const [editMode, setEditMode] = useState(false)
  const [adding, setAdding] = useState(null) // 'payItems' | 'dedItems' | null
  const payRef = useRef(null)

  const salary = useSalaryMonth(ym)
  const { data, update, reload } = salary
  const [year, month] = ym.split('-').map(Number)

  const breakdown = salaryBreakdown(data, ym)
  const { gross } = breakdown
  const bonusCycle = isBonusMonth(ym) ? getBonusCycleInfo(ym) : null
  const { hours, minutes } = splitHours(data.overtime)

  const payYm = payYmFor(ym)
  const taxNote = payYm >= NEW_WITHHOLDING_YM && data.fixed.shotokuOverride == null
    ? '2027年1月からの税額表で計算'
    : null

  const openMonth = (next) => { setYm(next); setEditMode(false) }
  const startEditing = () => {
    setEditMode(true)
    payRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  const row = { editMode, salary }

  return (
    <Box sx={{ px: 2, pt: 2, pb: 10 }}>
      <MonthNav year={year} month={month} currentYm={currentYm}
        caption={loadPayMonthOffset() ? `${monthOf(payYm)}月に受け取る給与` : undefined}
        onStep={(n) => openMonth(addMonth(ym, n))}
        onJump={(y, m) => openMonth(ymStr(y, m))} />

      {isCardVisible('sal.result') && (gross > 0 ? (
        <ResultCard ym={ym} breakdown={breakdown} gross={gross}
          bonus={getSalaryBonusTakeHome(ym)} bonusLabel={bonusCycle?.label} />
      ) : (
        <EmptyResultCard onStart={startEditing} />
      ))}

      {isCardVisible('sal.shaho') && <ShahoCard ym={ym} />}

      {bonusCycle && isCardVisible('sal.bonus') && (
        <BonusCard ym={ym} cycle={bonusCycle} onChanged={reload} onOpenMonth={openMonth} />
      )}

      {isCardVisible('sal.overtime') && (
        <SectionCard title="残業時間">
          {/* 月ごとに作り直す。止まりかけのドラムが次の月に書き込まない */}
          <OvertimeInput key={ym} overtime={data.overtime}
            onChange={(overtime) => update(() => ({ overtime }))} />
          <Typography variant="body2" fontWeight={600} textAlign="right" sx={{ mt: 1, mb: 1 }}>
            ¥{fmt(breakdown.overtimeUnit)} × {hours}時間{minutes > 0 ? `${minutes}分` : ''} = ¥{fmt(breakdown.otPay)}
          </Typography>
          <OvertimeUnitField fixed={data.fixed} value={data.customUnit}
            onCommit={(customUnit) => update(() => ({ customUnit }))} />
        </SectionCard>
      )}

      <Stack ref={payRef} direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{ mb: 1 }}>
        <Typography variant="caption" color="text.secondary">
          {editMode ? 'その場で保存されます' : ''}
        </Typography>
        <Button
          variant={editMode ? 'contained' : 'outlined'}
          startIcon={editMode ? <CheckIcon /> : <EditIcon />}
          onClick={() => setEditMode((v) => !v)}
          sx={{ fontSize: 12, minHeight: 40, flexShrink: 0 }}
        >
          {editMode ? '編集を終わる' : '固定項目を編集'}
        </Button>
      </Stack>

      {isCardVisible('sal.pay') && (
        <SectionCard title="支給項目">
          <Box sx={editMode ? undefined : ROWS_SX}>
            <FixedRow label="基本給" fieldKey="shokunokyuu" {...row} />
            <FixedRow label="住宅手当" fieldKey="jyuutakuteate" {...row} />
            <FixedRow label="特命手当" fieldKey="tokumei" optional {...row} />
            <FixedRow label="通勤手当" fieldKey="tsuukinteate" optional {...row} />
            <AmountRow label="時間外手当" tag="自動" value={breakdown.otPay} />
            <FixedRow label="深夜手当" fieldKey="shinyateate" optional {...row} />
            <CustomRows listKey="payItems" onAdd={() => setAdding('payItems')} {...row} />
          </Box>
          <TotalRow label="支給額合計" value={gross} />
        </SectionCard>
      )}

      {isCardVisible('sal.residentTax') && <ResidentTaxCard ym={ym} onApplied={reload} />}

      {isCardVisible('sal.deduction') && (
        <SectionCard title="控除項目">
          <Box sx={editMode ? undefined : ROWS_SX}>
            <FixedRow label="健康保険" fieldKey="kenkouhoken" {...row} />
            <FixedRow label="厚生年金保険" fieldKey="kouseinenkin" {...row} />
            <OverrideRow label="雇用保険" fieldKey="koyouOverride" value={breakdown.koyou} {...row} />
            <OverrideRow label="所得税" fieldKey="shotokuOverride" value={breakdown.shotoku} note={taxNote} {...row} />
            <FixedRow label="住民税" fieldKey="jyuuminzei" {...row} />
            <FixedRow label="組合費" fieldKey="kumiaifi" optional {...row} />
            <FixedRow label="食事補助" fieldKey="shokuhi" optional {...row} />
            <CustomRows listKey="dedItems" onAdd={() => setAdding('dedItems')} {...row} />
          </Box>
          <TotalRow label="控除額合計" value={breakdown.totalDed} color="error.main" />
        </SectionCard>
      )}

      <AddSalaryItemDialog
        open={adding !== null}
        withTax={adding === 'payItems'}
        title={adding === 'dedItems' ? '控除の項目を追加' : '支給の項目を追加'}
        onClose={() => setAdding(null)}
        onAdd={(item) => salary.addItem(adding, item)}
      />
    </Box>
  )
}
