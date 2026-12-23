import { useState, useMemo, useRef } from 'react'
import {
  Box, Card, CardContent, Typography, Stack, Chip,
  Table, TableHead, TableBody, TableRow, TableCell,
  ToggleButtonGroup, ToggleButton, IconButton,
  Button, Dialog, DialogTitle, DialogContent, DialogActions,
  CircularProgress, Alert,
} from '@mui/material'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import CardHeaderBar from '../components/CardHeaderBar'
import {
  combine, isDated, loadBase, loadBaseWH, loadExtra, loadExtraWH, replaceBy, saveExtra, saveExtraWH, slipKey, whKey,
} from '../utils/salaryHistory'
import { slipNotes, periodLabel } from '../utils/salarySlip'
import { toast, toastUndo } from '../utils/toast'

// ─── 記録の呼び方 ─────────────────────────────────────────

const kindOf = (r) => (r.type === 'bonus' ? '賞与' : '給与')
const slipName = (r) =>
  `${r.year ? `${r.year}年` : ''}${r.month ? `${r.month}月` : ''}${isDated(r) ? 'の' : '（年月が不明）の'}${kindOf(r)}明細`
const whName = (r) => (r.year ? `${r.year}年分の源泉徴収票` : '何年分か不明の源泉徴収票')

// ─── ユーティリティ ────────────────────────────────────────
const fmt = (n) => (n == null ? '—' : Math.round(n).toLocaleString('ja-JP'))
const yen = (n) => (n == null ? '—' : n < 0 ? `−¥${fmt(-n)}` : `¥${fmt(n)}`)
const hours = (h) => (h == null ? '—' : `${Number(h.toFixed(2))}h`)
const sum = (rows, key) => rows.reduce((s, r) => s + (r[key] ?? 0), 0)
const signed = (d) => (d === 0 ? '±0' : `${d > 0 ? '+' : '−'}¥${fmt(Math.abs(d))}`)
const diffColor = (d, goodWhenUp = true) =>
  d == null ? 'text.disabled' : d === 0 ? 'text.secondary' : (d > 0) === goodWhenUp ? 'success.main' : 'error.main'

const burdenRate = (w) => w?.totalPay
  ? Math.round((((w.incomeTax ?? 0) + (w.socialInsurance ?? 0)) / w.totalPay) * 100)
  : null

// 線・左の帯の色（グラフの識別色。文字には使わない）
const SERIES = {
  takeHome: '#1e88e5', totalPay: '#43a047', totalDed: '#e53935',
  bonus: '#fb8c00', average: '#8e24aa', overtime: '#f4511e', rate: '#78909c',
}

// ─── SVG 折れ線グラフ ─────────────────────────────────────
function LineChart({ points, color, height = 130, yFmt = yen, label }) {
  const vals = points.map((p) => p.value).filter((v) => v != null)
  if (vals.length < 2) return null
  const minV = Math.min(...vals), maxV = Math.max(...vals)
  const range = maxV - minV || 1
  const w = 320, pT = 18, pB = 32, pL = 16, pR = 16
  const innerW = w - pL - pR, innerH = height - pT - pB

  const coords = points.map((p, i) => p.value == null ? null : {
    x: pL + (i / (points.length - 1)) * innerW,
    y: pT + (1 - (p.value - minV) / range) * innerH,
    label: p.label,
  })
  // 記録の無い月で線を切る（つなぐと、その月も中間の額だったように見える）
  const segs = [[]]
  coords.forEach((c) => (c ? segs.at(-1).push(c) : segs.push([])))

  return (
    <Box sx={{ color: 'text.secondary' }}>
      <svg viewBox={`0 0 ${w} ${height}`} width="100%" role="img" aria-label={label}
        style={{ display: 'block', maxWidth: 480, margin: '0 auto' }}>
        {[0, 0.5, 1].map((t) => (
          <line key={t} x1={pL} x2={w - pR} y1={pT + t * innerH} y2={pT + t * innerH}
            stroke="var(--divider)" strokeWidth={1} />
        ))}
        <text x={pL} y={pT - 5} fontSize={10} fill="currentColor">{yFmt(maxV)}</text>
        <text x={pL} y={pT + innerH + 12} fontSize={10} fill="currentColor">{yFmt(minV)}</text>
        {segs.filter((sg) => sg.length > 1).map((sg, i) => (
          <polyline key={i} points={sg.map((c) => `${c.x},${c.y}`).join(' ')}
            fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {coords.map((c, i) => c && (
          <g key={i}>
            <circle cx={c.x} cy={c.y} r={points.length > 24 ? 1.5 : 3} fill={color} />
            {c.label && <text x={c.x} y={height - 4} textAnchor="middle" fontSize={10} fill="currentColor">{c.label}</text>}
          </g>
        ))}
      </svg>
    </Box>
  )
}

// ─── セクションカード ──────────────────────────────────────
// 表は flush で端まで広げる（負マージンで広げると Card の overflow:hidden で切れる）
function SectionCard({ title, children, action, flush = false }) {
  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar title={title} right={action} />
      <CardContent sx={flush ? { p: 0, '&:last-child': { pb: 0 } } : { px: 2, py: 1, '&:last-child': { pb: 1.5 } }}>
        {children}
      </CardContent>
    </Card>
  )
}

const ChartArea = ({ children }) => <Box sx={{ px: 2, pt: 1 }}>{children}</Box>

function StatGrid({ items }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
      {items.map((s) => (
        <Box key={s.label} sx={{ p: 1, minWidth: 0, bgcolor: 'var(--surface-subtle)', borderRadius: 1, borderLeft: `3px solid ${s.color}` }}>
          <Typography color="text.secondary" sx={{ fontSize: 11 }}>{s.label}</Typography>
          <Typography fontWeight={700} sx={{ fontSize: 14 }}>{s.value}</Typography>
        </Box>
      ))}
    </Box>
  )
}

// ─── 表 ───────────────────────────────────────────────────
/**
 * @param {{ label: string, render: (row) => React.ReactNode, total?: React.ReactNode, sx?: object | ((row) => object) }[]} columns
 *   先頭の列だけ左寄せ
 */
function DataTable({ columns, rows, rowKey, minWidth, isCurrent, onRowClick }) {
  const hasTotal = columns.some((c) => c.total != null)
  const cellSx = {
    fontSize: 12, py: 0.75, px: 1, whiteSpace: 'nowrap',
    '&:first-of-type': { pl: 2 }, '&:last-of-type': { pr: 2 },
  }
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small" sx={{ minWidth }}>
        <TableHead>
          <TableRow sx={{ bgcolor: 'var(--surface-line)' }}>
            {columns.map((c, i) => (
              <TableCell key={c.label} align={i ? 'right' : 'left'} sx={{ ...cellSx, fontSize: 11, fontWeight: 700 }}>{c.label}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r, ri) => (
            <TableRow key={rowKey(r)}
              {...(onRowClick && {
                tabIndex: 0,
                onClick: () => onRowClick(r),
                onKeyDown: (e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return
                  e.preventDefault()
                  onRowClick(r)
                },
              })}
              sx={{
                bgcolor: isCurrent?.(r) ? 'var(--tint-blue)' : ri % 2 ? 'var(--surface-subtle)' : 'var(--bg-paper)',
                ...(onRowClick && { cursor: 'pointer', height: 40 }),
              }}>
              {columns.map((c, i) => (
                <TableCell key={c.label} align={i ? 'right' : 'left'}
                  sx={{ ...cellSx, ...(i === 0 && { fontWeight: 600 }), ...(typeof c.sx === 'function' ? c.sx(r) : c.sx) }}>
                  {c.render(r)}
                </TableCell>
              ))}
            </TableRow>
          ))}
          {hasTotal && (
            <TableRow sx={{ bgcolor: 'var(--tint-indigo)' }}>
              {columns.map((c, i) => (
                <TableCell key={c.label} align={i ? 'right' : 'left'} sx={{ ...cellSx, fontWeight: 700 }}>{c.total}</TableCell>
              ))}
            </TableRow>
          )}
        </TableBody>
      </Table>
    </Box>
  )
}

const STRONG = { fontWeight: 700 }
const SUB = { color: 'text.secondary' }
const monthCol = { label: '月', render: (r) => `${r.month}月` }

/** 総支給・総控除・手取り（給与と賞与で同じ） */
const amountColumns = (rows, hasTotal) => [
  { ...monthCol, total: hasTotal ? '合計' : null },
  { label: '総支給', render: (r) => yen(r.totalPay), total: hasTotal ? yen(sum(rows, 'totalPay')) : null },
  { label: '総控除', render: (r) => yen(r.totalDed), total: hasTotal ? yen(sum(rows, 'totalDed')) : null, sx: { color: 'error.main' } },
  { label: '手取り', render: (r) => yen(r.takeHome), total: hasTotal ? yen(sum(rows, 'takeHome')) : null, sx: STRONG },
]

const DETAIL_COLUMNS = [
  monthCol,
  { label: '総支給', render: (r) => yen(r.totalPay) },
  { label: '時間外', render: (r) => yen(r.overtime), sx: SUB },
  { label: '残業時間', render: (r) => hours(r.overtimeHours), sx: SUB },
  ...[
    ['health', '健康保険'], ['pension', '厚生年金'], ['employment', '雇用保険'],
    ['income', '所得税'], ['resident', '住民税'], ['union', '組合費'],
  ].map(([key, label]) => ({ label, render: (r) => yen(r[key]), sx: SUB })),
  { label: '手取り', render: (r) => yen(r.takeHome), sx: STRONG },
]

// ─── 前年比較 ─────────────────────────────────────────────
const YOY_FIELDS = [
  { key: 'takeHome', label: '手取り' },
  { key: 'totalPay', label: '総支給' },
  { key: 'totalDed', label: '総控除' },
]

function YoYTable({ curSalaries, prevSalaries, field, onFieldChange }) {
  const rows = [...new Set([...curSalaries, ...prevSalaries].map((r) => r.month))]
    .sort((a, b) => a - b)
    .map((month) => {
      const cur = curSalaries.find((r) => r.month === month)?.[field]
      const prev = prevSalaries.find((r) => r.month === month)?.[field]
      return { month, cur, prev, d: cur != null && prev != null ? cur - prev : null }
    })
  // 合計は両方の年にある月だけ。途中の年と 1 年分を引き算すると、必ず大きく減って見える
  const both = rows.filter((r) => r.d != null)
  const goodWhenUp = field !== 'totalDed'

  return (
    <>
      <Stack direction="row" gap={0.75} sx={{ px: 2, py: 0.5 }}>
        {YOY_FIELDS.map((f) => (
          <PickChip key={f.key} label={f.label} picked={field === f.key} onClick={() => onFieldChange(f.key)} />
        ))}
      </Stack>
      <DataTable minWidth={320} rows={rows} rowKey={(r) => r.month} columns={[
        { ...monthCol, total: `合計（${both.length}か月）` },
        { label: '前年', render: (r) => yen(r.prev), total: yen(sum(both, 'prev')), sx: SUB },
        { label: '今年', render: (r) => yen(r.cur), total: yen(sum(both, 'cur')), sx: STRONG },
        {
          label: '差額', render: (r) => (r.d == null ? '—' : signed(r.d)), total: signed(sum(both, 'd')),
          sx: (r) => ({ fontWeight: 600, color: diffColor(r.d, goodWhenUp) }),
        },
      ]} />
      <Typography color="text.secondary" sx={{ fontSize: 11, px: 2, py: 1 }}>
        合計は、両方の年に明細がある月のみを対象としています
      </Typography>
    </>
  )
}

function PickChip({ label, picked, onClick }) {
  return (
    // 見た目は小さいまま、押せる範囲を 40px にする
    <Box component="button" type="button" onClick={onClick} aria-pressed={picked}
      sx={{ minHeight: 40, minWidth: 40, p: 0, border: 0, bgcolor: 'transparent', flexShrink: 0, cursor: 'pointer' }}>
      <Chip label={label} size="small" component="span" sx={{
        fontSize: 12, fontWeight: picked ? 700 : 400, pointerEvents: 'none',
        bgcolor: picked ? 'primary.main' : 'var(--surface-muted)',
        color: picked ? 'primary.contrastText' : 'text.secondary',
      }} />
    </Box>
  )
}

// ─── 取り込んだ明細の一覧（確認と削除） ───────────────────
function ImportedList({ title, note, slips, whs, shown, onRemoveSlip, onRemoveWH }) {
  // 金額は、上の表と同じもの（以前の取り込み分と合わせたあと）を出す。消すのは取り込んだ 1 件だけ
  const used = (keyOf, list, r) => list.find((x) => keyOf(x) === keyOf(r)) ?? r
  const borrowed = (r, u) => (Object.keys(u).some((k) => u[k] != null && u[k] !== r[k])
    ? ['以前の取り込み分の金額を使用しています'] : [])
  const entries = [
    ...slips.map((r) => {
      const u = used(slipKey, shown.slips, r)
      return {
        key: slipKey(r), name: slipName(r), remove: () => onRemoveSlip(r),
        title: `${r.year && !r.month ? `${r.year}年 ` : ''}${r.month ? `${r.month}月 ` : ''}${kindOf(r)}`,
        amount: `手取り ${yen(u.takeHome)}`, notes: [...slipNotes(u), ...borrowed(r, u)],
      }
    }),
    ...whs.map((w) => {
      const u = used(whKey, shown.whs, w)
      return {
        key: `wh-${whKey(w)}`, title: '源泉徴収票', name: whName(w),
        amount: `支払金額 ${yen(u.totalPay)}`, notes: borrowed(w, u), remove: () => onRemoveWH(w),
      }
    }),
  ]
  if (!entries.length) return null
  return (
    <SectionCard title={title} flush>
      {note && <Typography color="text.secondary" sx={{ px: 2, py: 1, fontSize: 12 }}>{note}</Typography>}
      {entries.map((e) => (
        <Stack key={e.key} direction="row" alignItems="center" gap={1}
          sx={{ pl: 2, pr: 1, minHeight: 48, borderTop: '1px solid var(--surface-line)' }}>
          <Box sx={{ flex: 1, minWidth: 0, py: 0.5 }}>
            <Stack direction="row" gap={1} justifyContent="space-between">
              <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{e.title}</Typography>
              <Typography color="text.secondary" sx={{ fontSize: 12 }}>{e.amount}</Typography>
            </Stack>
            {e.notes.map((n) => <Typography key={n} color="warning.main" sx={{ fontSize: 11 }}>{n}</Typography>)}
          </Box>
          <IconButton aria-label={`${e.name}を削除`} onClick={e.remove} sx={{ width: 40, height: 40 }}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Stack>
      ))}
    </SectionCard>
  )
}

// ─── 残業 ─────────────────────────────────────────────────
function OvertimeSection({ salaries }) {
  const timed = salaries.filter((r) => r.overtimeHours != null)
  if (!timed.length) return null
  const totalHours = sum(timed, 'overtimeHours')
  const byHours = [...timed].sort((a, b) => a.overtimeHours - b.overtimeHours)
  const month = (r) => `${r.month}月 ${hours(r.overtimeHours)}`
  // 1 時間あたりの残業代。時間の無い月は割れないので出さない
  const perHour = (pay, h) => (h > 0 && pay != null ? yen(pay / h) : '—')
  return (
    <SectionCard title="残業" flush>
      <ChartArea>
        <StatGrid items={[
          { label: '月平均', value: hours(totalHours / timed.length), color: SERIES.overtime },
          { label: '残業代の合計', value: yen(sum(salaries, 'overtime')), color: SERIES.totalDed },
          { label: '最も多い月', value: month(byHours.at(-1)), color: SERIES.bonus },
          { label: '最も少ない月', value: month(byHours[0]), color: SERIES.totalPay },
        ]} />
        <Box sx={{ mt: 1 }}>
          <LineChart color={SERIES.overtime} yFmt={hours} label="月別の残業時間"
            points={Array.from({ length: 12 }, (_, i) => ({
              label: `${i + 1}月`, value: salaries.find((r) => r.month === i + 1)?.overtimeHours ?? null,
            }))} />
        </Box>
      </ChartArea>
      <DataTable rows={salaries} rowKey={(r) => r.month} columns={[
        { ...monthCol, total: '合計' },
        { label: '残業時間', render: (r) => hours(r.overtimeHours), total: hours(totalHours) },
        { label: '残業代', render: (r) => yen(r.overtime), total: yen(sum(salaries, 'overtime')) },
        // 時間の読めない月の残業代まで割ると、時間あたりが高く出る
        { label: '時間あたり', render: (r) => perHour(r.overtime, r.overtimeHours), total: perHour(sum(timed, 'overtime'), totalHours) },
      ]} />
    </SectionCard>
  )
}

/** 年ごとの 1 つの金額の推移（基本給・賞与） */
function YearlySection({ title, rows, valueLabel, color, year, extra = [] }) {
  if (!rows.length) return null
  const diffOf = (r) => {
    const prev = rows.find((x) => x.year === r.year - 1)
    return prev ? r.value - prev.value : null
  }
  return (
    <SectionCard title={title} flush>
      {rows.length > 1 && <ChartArea>
        <LineChart points={rows.map((r) => ({ label: `${r.year}`, value: r.value }))} color={color} label={title} />
      </ChartArea>}
      <DataTable rows={rows} rowKey={(r) => r.year} isCurrent={(r) => r.year === year} columns={[
        { label: '年', render: (r) => `${r.year}年` },
        ...extra,
        { label: valueLabel, render: (r) => yen(r.value), sx: STRONG },
        {
          label: '前年比', render: (r) => (diffOf(r) == null ? '—' : signed(diffOf(r))),
          sx: (r) => ({ fontWeight: 600, color: diffColor(diffOf(r)) }),
        },
      ]} />
    </SectionCard>
  )
}

// ─── メイン ───────────────────────────────────────────────
export default function SalaryHistory() {
  // base はこの画面では書き換えないので、開いたときに 1 度だけ読む
  const [base] = useState(() => ({ slips: loadBase(), wh: loadBaseWH() }))
  const [extraSalary, setExtraSalary] = useState(loadExtra)
  const [extraWH, setExtraWH] = useState(loadExtraWH)
  const [monthlyView, setMonthlyView] = useState('summary')
  const [yoyField, setYoyField] = useState('takeHome')
  const [pickedYear, setYear] = useState(null)

  const fileRef = useRef(null)
  const [uploading, setUploading] = useState(false)
  const [report, setReport] = useState(null) // { slips: [{ name, notes }], errors: string[], needsReload?: boolean }

  // 保存できたときだけ画面に出す（出してから失敗すると、次に開いたとき消えている）
  const storeSlips = (list) => { const ok = saveExtra(list); if (ok) setExtraSalary(list); return ok }
  const storeWH = (list) => { const ok = saveExtraWH(list); if (ok) setExtraWH(list); return ok }

  const handleUpload = async (e) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    setUploading(true)
    try {
      // 開いたまま新しい版が公開されると、古い版の部品は取れなくなる
      const pdf = await import('../utils/parseSalaryPdf').catch((err) => {
        console.warn('PDFの読み取り機能を取得できませんでした', err)
        return null
      })
      if (!pdf) {
        setReport({ slips: [], errors: [], needsReload: true })
        return
      }
      const { salaries, withholding, errors, needsReload } = await pdf.parseMultiplePdfs(files)
      const slips = replaceBy(slipKey, [], salaries)
      const whs = replaceBy(whKey, [], withholding)

      const slipsSaved = !slips.length || storeSlips(replaceBy(slipKey, loadExtra(), slips))
      const whSaved = !whs.length || storeWH(replaceBy(whKey, loadExtraWH(), whs))
      const savedSlips = slipsSaved ? slips : []
      const savedWH = whSaved ? whs : []

      const latest = savedSlips.at(-1) ?? savedWH.at(-1)
      if (latest) {
        setYear(latest.year)
        const what = [
          savedSlips.length && periodLabel(savedSlips),
          savedWH.length && `${savedWH.map((w) => `${w.year}年分`).join('・')}の源泉徴収票`,
        ].filter(Boolean).join('、')
        toast(`${savedSlips.length + savedWH.length} 件取り込みました（${what}）`)
      }
      const notes = savedSlips.map((r) => ({ name: slipName(r), notes: slipNotes(r) })).filter((x) => x.notes.length)
      if (notes.length || errors.length || needsReload) setReport({ slips: notes, errors, needsReload })
    } catch (err) {
      console.error('明細を取り込めませんでした', err)
      setReport({ slips: [], errors: ['取り込めませんでした。もう一度PDFを選択してください'] })
    } finally {
      setUploading(false)
      // 同じファイルをもう一度選んでも change が起きるように空にする
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const removeSlip = (rec) => {
    if (!storeSlips(loadExtra().filter((r) => slipKey(r) !== slipKey(rec)))) return
    // 戻す前に同じ月を取り込み直していたら、新しいほうを残す
    toastUndo(`${slipName(rec)}を削除しました`, () => storeSlips(replaceBy(slipKey, [rec], loadExtra())))
  }
  const removeWH = (rec) => {
    if (!storeWH(loadExtraWH().filter((r) => whKey(r) !== whKey(rec)))) return
    toastUndo(`${whName(rec)}を削除しました`, () => storeWH(replaceBy(whKey, [rec], loadExtraWH())))
  }

  // 年月の無い記録はどの月にも置けないので、下に分けて出す
  const allSalary = useMemo(() => combine(slipKey, base.slips, extraSalary)
    .filter(isDated)
    .sort((a, b) => (a.year - b.year) || (a.month - b.month)), [base, extraSalary])
  const allWH = useMemo(() => combine(whKey, base.wh, extraWH)
    .filter((w) => w.year)
    .sort((a, b) => a.year - b.year), [base, extraWH])
  const years = useMemo(() => [...new Set([...allSalary, ...allWH].map((d) => d.year))]
    .sort((a, b) => b - a), [allSalary, allWH])

  // 選んだ年の記録を全部消したら、残っている最新の年を見せる
  const year = years.includes(pickedYear) ? pickedYear : years[0]

  const view = useMemo(() => {
    const of = (y, type) => allSalary.filter((d) => d.year === y && d.type === type)
    const asc = [...years].reverse()
    return {
      salaries: of(year, 'salary'),
      bonuses: of(year, 'bonus'),
      prevSalaries: of(year - 1, 'salary'),
      basePay: asc.map((y) => ({ year: y, value: of(y, 'salary').find((r) => r.basePay != null)?.basePay }))
        .filter((r) => r.value != null),
      bonusByYear: asc.map((y) => ({ year: y, count: of(y, 'bonus').length, value: sum(of(y, 'bonus'), 'takeHome') }))
        .filter((r) => r.count > 0),
      trend: allSalary.filter((r) => r.type === 'salary').map((r, i, all) => ({
        label: r.year !== all[i - 1]?.year ? `${r.year}` : '', value: r.takeHome,
      })),
    }
  }, [allSalary, years, year])
  const { salaries, bonuses, prevSalaries } = view
  const wh = allWH.find((d) => d.year === year)

  const importButton = (
    <Button
      size="small" variant="outlined" color="inherit"
      startIcon={uploading ? <CircularProgress size={14} /> : <UploadFileIcon sx={{ fontSize: 16 }} />}
      disabled={uploading}
      onClick={() => fileRef.current?.click()}
      sx={{ flexShrink: 0, fontSize: 12, minHeight: 40, whiteSpace: 'nowrap', borderColor: 'var(--divider)', color: 'text.secondary' }}
    >
      {uploading ? '読み取り中' : 'PDFを取り込む'}
    </Button>
  )

  return (
    <Box sx={{ p: 2, pb: 10 }}>
      <input ref={fileRef} type="file" accept="application/pdf,.pdf" multiple hidden
        aria-label="給与明細のPDF" onChange={handleUpload} />

      {/* 確かめてほしいことがあるときだけ開く。問題が無ければ下の知らせだけで済ませる */}
      <Dialog open={!!report} onClose={() => setReport(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ pb: 0.5, fontSize: 16 }}>取り込みの確認</DialogTitle>
        <DialogContent>
          <Stack spacing={1} sx={{ mt: 0.5 }}>
            {report?.slips.map((s) => (
              <Alert key={s.name} severity="warning" sx={{ py: 0.25 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 700 }}>{s.name}</Typography>
                {s.notes.map((n) => <Typography key={n} sx={{ fontSize: 13 }}>{n}</Typography>)}
              </Alert>
            ))}
            {report?.errors.map((e) => (
              <Alert key={e} severity="error" sx={{ py: 0.25, overflowWrap: 'anywhere' }}>{e}</Alert>
            ))}
            {report?.needsReload && (
              <Alert severity="info" sx={{ py: 0.25 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 700 }}>アプリが更新されました。再読み込みしてください</Typography>
                <Typography sx={{ fontSize: 13 }}>再読み込み後、もう一度PDFを選択すると取り込めます。記録は失われません。</Typography>
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReport(null)} variant={report?.needsReload ? 'text' : 'contained'} sx={{ minHeight: 40 }}>閉じる</Button>
          {report?.needsReload && (
            <Button onClick={() => window.location.reload()} variant="contained" sx={{ minHeight: 40 }}>再読み込み</Button>
          )}
        </DialogActions>
      </Dialog>

      {years.length === 0 ? (
        <Card>
          <Stack alignItems="center" gap={1.5} sx={{ p: 3, textAlign: 'center' }}>
            <Typography sx={{ fontSize: 14 }}>給与明細がありません</Typography>
            <Typography color="text.secondary" sx={{ fontSize: 12 }}>
              給与・賞与の明細または源泉徴収票のPDFを選択すると、推移と前年比を表示します。PDFの読み取りは、この端末内でのみ行います。
            </Typography>
            {importButton}
          </Stack>
        </Card>
      ) : (
        <>
          <Stack direction="row" alignItems="center" gap={1} sx={{ mb: 1.5 }}>
            <Stack direction="row" gap={0.75} sx={{ overflowX: 'auto', flex: 1, minWidth: 0 }}>
              {years.map((y) => <PickChip key={y} label={`${y}年`} picked={year === y} onClick={() => setYear(y)} />)}
            </Stack>
            {importButton}
          </Stack>

          <SectionCard title={`${year}年 集計（給与 ${salaries.length}か月分）`}>
            <StatGrid items={[
              { label: '手取りの合計', value: yen(sum(salaries, 'takeHome')), color: SERIES.takeHome },
              { label: '総支給の合計', value: yen(sum(salaries, 'totalPay')), color: SERIES.totalPay },
              { label: '総控除の合計', value: yen(sum(salaries, 'totalDed')), color: SERIES.totalDed },
              { label: '賞与の手取り', value: yen(sum(bonuses, 'takeHome')), color: SERIES.bonus },
              { label: '月平均の手取り', value: salaries.length ? yen(sum(salaries, 'takeHome') / salaries.length) : '—', color: SERIES.average },
              { label: '残業時間の合計', value: hours(sum(salaries, 'overtimeHours')), color: SERIES.overtime },
            ]} />
          </SectionCard>

          {salaries.length > 0 && (
            <SectionCard title="月別の明細" flush action={
              <ToggleButtonGroup size="small" value={monthlyView} exclusive onChange={(_, v) => v && setMonthlyView(v)}
                sx={{
                  '& .MuiToggleButton-root': { minHeight: 40, px: 1.5, fontSize: 12, color: 'inherit', borderColor: 'currentColor', opacity: 0.75 },
                  '& .MuiToggleButton-root.Mui-selected': { color: 'inherit', opacity: 1, fontWeight: 700, textDecoration: 'underline' },
                  color: 'common.white',
                }}>
                <ToggleButton value="summary">合計のみ</ToggleButton>
                <ToggleButton value="detail">内訳</ToggleButton>
              </ToggleButtonGroup>
            }>
              <DataTable rows={salaries} rowKey={(r) => r.month}
                minWidth={monthlyView === 'detail' ? 760 : 320}
                columns={monthlyView === 'detail' ? DETAIL_COLUMNS : amountColumns(salaries, true)} />
            </SectionCard>
          )}

          {bonuses.length > 0 && (
            <SectionCard title="賞与" flush>
              <DataTable rows={bonuses} rowKey={(r) => r.month} minWidth={320} columns={amountColumns(bonuses, bonuses.length > 1)} />
            </SectionCard>
          )}

          {salaries.length > 0 && prevSalaries.length > 0 && (
            <SectionCard title={`前年との比較（${year - 1}年と${year}年）`} flush>
              <YoYTable curSalaries={salaries} prevSalaries={prevSalaries} field={yoyField} onFieldChange={setYoyField} />
            </SectionCard>
          )}

          {wh && (
            <SectionCard title={`${year}年 源泉徴収票`}>
              <StatGrid items={[
                { label: '支払金額（年収）', value: yen(wh.totalPay), color: SERIES.takeHome },
                { label: '給与所得控除後', value: yen(wh.afterDeduction), color: SERIES.totalPay },
                { label: '所得控除の合計額', value: yen(wh.deductionTotal), color: SERIES.average },
                { label: '源泉徴収税額', value: yen(wh.incomeTax), color: SERIES.totalDed },
                { label: '社会保険料等', value: yen(wh.socialInsurance), color: SERIES.bonus },
                { label: '所得税・社保の割合', value: burdenRate(wh) == null ? '—' : `${burdenRate(wh)}%`, color: SERIES.rate },
              ]} />
            </SectionCard>
          )}

          <ImportedList title="PDFから取り込んだ明細"
            slips={extraSalary.filter((r) => isDated(r) && r.year === year).sort((a, b) => a.month - b.month)}
            whs={extraWH.filter((w) => w.year === year)} shown={{ slips: salaries.concat(bonuses), whs: allWH }}
            onRemoveSlip={removeSlip} onRemoveWH={removeWH} />

          <OvertimeSection salaries={salaries} />

          <YearlySection title="基本給の推移（各年の最初の月）" rows={view.basePay} valueLabel="基本給"
            color={SERIES.totalPay} year={year} />

          {view.trend.length > 1 && (
            <SectionCard title="手取りの推移（全期間）">
              <LineChart points={view.trend} color={SERIES.takeHome} height={150} label="手取りの推移" />
              <Typography color="text.secondary" sx={{ mt: 0.5, fontSize: 11 }}>
                年の表示は、その年の最初の明細の位置です
              </Typography>
            </SectionCard>
          )}

          <YearlySection title="賞与の年別比較" rows={view.bonusByYear} valueLabel="手取り合計"
            color={SERIES.bonus} year={year}
            extra={[{ label: '回数', render: (r) => `${r.count}回`, sx: SUB }]} />

          {allWH.length > 1 && (
            <SectionCard title="源泉徴収票の年別比較" flush>
              <ChartArea>
                <LineChart points={allWH.map((w) => ({ label: `${w.year}`, value: burdenRate(w) }))}
                  color={SERIES.average} yFmt={(v) => `${v}%`} label="所得税と社会保険料の割合の推移" />
              </ChartArea>
              <DataTable rows={allWH} rowKey={(w) => w.year} minWidth={480} onRowClick={(w) => setYear(w.year)}
                isCurrent={(w) => w.year === year} columns={[
                  { label: '年', render: (w) => `${w.year}年` },
                  { label: '年収', render: (w) => yen(w.totalPay) },
                  { label: '控除後所得', render: (w) => yen(w.afterDeduction), sx: SUB },
                  { label: '所得税', render: (w) => yen(w.incomeTax) },
                  { label: '社会保険料', render: (w) => yen(w.socialInsurance), sx: SUB },
                  { label: '割合', render: (w) => (burdenRate(w) == null ? '—' : `${burdenRate(w)}%`), sx: STRONG },
                ]} />
            </SectionCard>
          )}
        </>
      )}

      <ImportedList title="年月が不明な明細"
        note="年または月を読み取れないため、計算に含めていません。ファイル名に「2026年10月」のように年月を含めて再度取り込んだ場合は、この明細を削除してください"
        slips={extraSalary.filter((r) => !isDated(r))} whs={extraWH.filter((w) => !w.year)} shown={{ slips: [], whs: [] }}
        onRemoveSlip={removeSlip} onRemoveWH={removeWH} />
    </Box>
  )
}
