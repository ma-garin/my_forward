import { useMemo, useRef, useState } from 'react'
import {
  Box, Button, Checkbox, Divider, FormControlLabel, MenuItem, Select, Stack, Typography,
} from '@mui/material'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import CollapsibleHeader from '../components/CollapsibleHeader'
import { keepCurrentData } from '../utils/autoBackup'
import { CARD_LIST } from '../utils/ccStorage'
import { ymLabel } from '../utils/date'
import { fmt, loadCategories } from '../utils/finance'
import { decodeCsv, mergeMfRows, parseMfCsv } from '../utils/mfCsv'
import {
  NEW, SKIP, applyImport, categoryKey, classify, guessCategory, guessSource, monthsWithRecords, planIncome, summarize,
} from '../utils/mfImport'
import { toast } from '../utils/toast'

const yen = (n) => `¥${fmt(n)}`
const NOTE_SX = { px: 1.5, py: 1, borderRadius: 1, bgcolor: 'var(--tint-orange)' }
const INCOME_LABEL = { salary: '手取り', other: 'その他収入' }

async function readFiles(files) {
  return Promise.all(files.map(async (file) => {
    try {
      return parseMfCsv(decodeCsv(await file.arrayBuffer()))
    } catch (e) {
      throw new Error(`${file.name}: ${e.message}`, { cause: e })
    }
  }))
}

/** 読み込んだ直後の設定。このアプリの記録がある月は外しておく */
function initialPlan(files) {
  const rows = mergeMfRows(files)
  const counted = rows.filter((r) => r.counted && !r.transfer)
  const spends = counted.filter((r) => r.major !== '収入')
  const mine = monthsWithRecords()
  const all = [...new Set(counted.map((r) => r.date.slice(0, 7)))]
  return {
    rows,
    files: files.length,
    unreadable: files.reduce((n, f) => n + f.unreadable, 0),
    mine,
    sources: Object.fromEntries([...new Set(spends.map((r) => r.source))].map((s) => [s, guessSource(s)])),
    categories: Object.fromEntries([...new Set(spends.map(categoryKey))].map((k) => [k, guessCategory(k)])),
    months: new Set(all.filter((ym) => !mine.has(ym))),
    forced: new Set(),
  }
}

const toggled = (set, v) => {
  const next = new Set(set)
  if (!next.delete(v)) next.add(v)
  return next
}

function MapRow({ label, value, onChange, children }) {
  return (
    <Stack direction="row" alignItems="center" gap={1} sx={{ py: 0.5 }}>
      <Typography variant="body2" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{label}</Typography>
      <Select size="small" value={value} onChange={(e) => onChange(e.target.value)}
        inputProps={{ 'aria-label': `${label} の対応` }} sx={{ width: 176, fontSize: 13 }}>
        {children}
      </Select>
    </Stack>
  )
}

function MonthRow({ m, checked, hasMine, onToggle }) {
  const parts = [
    ['固定費に登録済み', m.fixed], ['記録済み', m.dup], ['取り込み済み', m.done], ['対象外の金融機関', m.skip],
  ].filter(([, v]) => v !== 0)
  return (
    <Box sx={{ py: 0.5, borderBottom: '1px solid var(--surface-line)' }}>
      <Stack direction="row" alignItems="center">
        <Checkbox checked={checked} onChange={onToggle} inputProps={{ 'aria-label': `${ymLabel(m.ym)}を取り込む` }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Stack direction="row" justifyContent="space-between" gap={1}>
            <Typography variant="body2" fontWeight={700}>{ymLabel(m.ym)}</Typography>
            <Typography variant="body2" fontWeight={700}>{m.count}件 {yen(m.add)}</Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary" component="p">
            マネーフォワードの支出 {yen(m.total)}
            {parts.map(([label, v]) => `／${label} ${yen(v)}`).join('')}
          </Typography>
          {hasMine && (
            <Typography variant="caption" color="warning.main" component="p">このアプリの記録がある月です</Typography>
          )}
        </Box>
      </Stack>
    </Box>
  )
}

function Steps() {
  return (
    <Box component="ol" sx={{ m: 0, pl: 2.5, '& li': { typography: 'body2', mb: 0.5 } }}>
      <li>パソコンのブラウザで、マネーフォワード ME の「家計簿」を開く</li>
      <li>月を切り替えながら、画面のいちばん下の「ダウンロード」から CSV を 1 か月ずつ保存する</li>
      <li>CSV をこの端末に移し、下のボタンでまとめて選択する</li>
    </Box>
  )
}

export default function MoneyForwardImport() {
  const inputRef = useRef(null)
  const [plan, setPlan] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState({ sources: true, categories: false, dups: false })
  const set = (patch) => setPlan((p) => ({ ...p, ...patch }))

  const classified = useMemo(
    () => (plan ? classify(plan.rows, { sources: plan.sources }) : []), [plan])
  const months = useMemo(() => summarize(classified, plan?.forced), [classified, plan?.forced])
  const inMonths = useMemo(
    () => classified.filter((r) => plan?.months.has(r.date.slice(0, 7))), [classified, plan?.months])
  const incomes = useMemo(() => planIncome(inMonths), [inMonths])
  const categories = useMemo(() => (plan ? loadCategories() : []), [plan])

  const dups = inMonths.filter((r) => r.kind === 'dup' || r.kind === 'fixed')
  const chosen = months.filter((m) => plan?.months.has(m.ym))
  const count = chosen.reduce((n, m) => n + m.count, 0)
  const amount = chosen.reduce((n, m) => n + m.add, 0)
  const incomeCount = incomes.filter((p) => !p.kept && Object.keys(p.ids).length > 0 && p.amount !== Number(p.current)).length

  const choose = async (e) => {
    const files = [...(e.target.files ?? [])]
    e.target.value = ''
    if (files.length === 0) return
    setBusy(true)
    try {
      setPlan(initialPlan(await readFiles(files)))
      setResult(null)
    } catch (err) {
      toast(err.message, { severity: 'error', duration: 6000 })
    }
    setBusy(false)
  }

  const run = async () => {
    setBusy(true)
    try {
      await keepCurrentData()
      setResult(applyImport({ ...plan, classified }))
      setPlan(null)
    } catch (e) {
      console.warn('取り込めませんでした', e)
      toast('取り込めませんでした。記録は変更していません', { severity: 'error', duration: 6000 })
    }
    setBusy(false)
  }

  const undo = () => {
    result.undo()
    setResult(null)
    toast('取り込みを取り消しました', { severity: 'info' })
  }

  return (
    <Stack sx={{ p: 2 }} gap={2} divider={<Divider />}>
      <Box component="section">
        <Typography variant="body2" sx={{ mb: 1 }}>
          マネーフォワード ME の「収入・支出詳細」の CSV を、このアプリの記録に取り込みます。
        </Typography>
        <Typography variant="body2" sx={{ ...NOTE_SX, mb: 1.5 }}>
          CSV のダウンロードはプレミアムサービスの機能です。有効期間が終わる前に、必要な月をすべて保存してください。
        </Typography>
        {!plan && <Steps />}
        <Button fullWidth variant={plan ? 'outlined' : 'contained'} disableElevation startIcon={<UploadFileIcon />}
          onClick={() => inputRef.current?.click()} disabled={busy} sx={{ mt: 1.5, minHeight: 44 }}>
          {plan ? 'CSV を選び直す' : 'CSV を選択（複数可）'}
        </Button>
        {/* 種類で絞らない。ドライブ経由だと CSV と判定されず選べないことがある */}
        <input ref={inputRef} type="file" multiple hidden aria-label="マネーフォワードの CSV" onChange={choose} />
      </Box>

      {result && (
        <Box component="section" role="status">
          <Typography variant="body1" fontWeight={700}>取り込みが完了しました</Typography>
          <Typography variant="body2" sx={{ mt: 0.5 }}>
            支出 {result.count}件（{yen(result.amount)}）・収入 {result.incomes}件
          </Typography>
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
            支出一覧タブで月を移動すると確認できます。取り込む前のデータの控えも保存してあります。
          </Typography>
          <Button variant="outlined" color="inherit" onClick={undo} sx={{ mt: 1, minHeight: 44 }}>取り込みを取り消す</Button>
        </Box>
      )}

      {plan && months.length === 0 && (
        <Typography variant="body2">取り込める明細がありません。</Typography>
      )}

      {plan && months.length > 0 && (
        <Box component="section">
          <Typography variant="body2" fontWeight={700}>取り込む月</Typography>
          <Typography variant="caption" color="text.secondary" component="p">
            {plan.files} ファイル・明細 {fmt(plan.rows.length)} 件。振替と計算対象外は含めていません。
            {[...plan.mine].some((ym) => months.some((m) => m.ym === ym))
              && 'このアプリの記録がある月は、二重計上を避けるため選択を外しています。'}
          </Typography>
          {plan.unreadable > 0 && (
            <Typography variant="body2" sx={{ ...NOTE_SX, mt: 1 }}>
              日付か金額を読み取れない行が {plan.unreadable} 件あり、取り込み対象から外しています。
            </Typography>
          )}
          {months.map((m) => (
            <MonthRow key={m.ym} m={m} checked={plan.months.has(m.ym)} hasMine={plan.mine.has(m.ym)}
              onToggle={() => set({ months: toggled(plan.months, m.ym) })} />
          ))}
        </Box>
      )}

      {plan && Object.keys(plan.sources).length > 0 && (
        <Box component="section">
          <CollapsibleHeader title="金融機関の対応" open={open.sources}
            onToggle={() => setOpen((o) => ({ ...o, sources: !o.sources }))} />
          {open.sources && Object.entries(plan.sources).map(([s, v]) => (
            <MapRow key={s} label={s} value={v} onChange={(id) => set({ sources: { ...plan.sources, [s]: id } })}>
              {CARD_LIST.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
              <MenuItem value={NEW}>新しい支払い元に追加</MenuItem>
              <MenuItem value={SKIP}>取り込まない</MenuItem>
            </MapRow>
          ))}
        </Box>
      )}

      {plan && Object.keys(plan.categories).length > 0 && (
        <Box component="section">
          <CollapsibleHeader title="カテゴリの対応" open={open.categories}
            onToggle={() => setOpen((o) => ({ ...o, categories: !o.categories }))} />
          {open.categories && Object.entries(plan.categories).map(([k, v]) => {
            const extra = [...new Set([guessCategory(k, categories), k])].filter((c) => !categories.includes(c))
            return (
              <MapRow key={k} label={k} value={v} onChange={(c) => set({ categories: { ...plan.categories, [k]: c } })}>
                {categories.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                {extra.map((c) => <MenuItem key={c} value={c}>「{c}」を追加</MenuItem>)}
              </MapRow>
            )
          })}
        </Box>
      )}

      {dups.length > 0 && (
        <Box component="section">
          <CollapsibleHeader title={`重複のため取り込まない明細（${dups.length - dups.filter((r) => plan.forced.has(r.id)).length}件）`}
            open={open.dups} onToggle={() => setOpen((o) => ({ ...o, dups: !o.dups }))} />
          {open.dups && (
            <>
              <Typography variant="caption" color="text.secondary" component="p">
                重複ではない明細は、選択すると取り込みます。
              </Typography>
              {dups.map((r) => (
                <FormControlLabel key={r.id} sx={{ display: 'flex', alignItems: 'flex-start', mr: 0, py: 0.25 }}
                  control={<Checkbox size="small" checked={plan.forced.has(r.id)}
                    onChange={() => set({ forced: toggled(plan.forced, r.id) })} />}
                  label={(
                    <Box sx={{ pt: 0.75 }}>
                      <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                        {r.date.replaceAll('-', '/')} {r.content} {yen(-r.amount)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {r.kind === 'fixed' ? '固定費' : '記録'}「{r.match}」と一致
                      </Typography>
                    </Box>
                  )} />
              ))}
            </>
          )}
        </Box>
      )}

      {incomes.length > 0 && (
        <Box component="section">
          <Typography variant="body2" fontWeight={700}>収入</Typography>
          <Typography variant="caption" color="text.secondary" component="p">
            家計タブの月（締め日で区切った月）ごとの金額です。
          </Typography>
          {incomes.map((p) => (
            <Stack key={`${p.ym}${p.slot}`} direction="row" justifyContent="space-between" gap={1} sx={{ py: 0.5 }}>
              <Typography variant="body2">{ymLabel(p.ym)} {INCOME_LABEL[p.slot]}</Typography>
              <Typography variant="body2" color={p.kept ? 'text.secondary' : undefined} sx={{ textAlign: 'right' }}>
                {p.kept ? `入力済みの ${yen(Number(p.current))} を維持` : yen(p.amount)}
                {p.bonusKnown && '（賞与は給与タブの金額を使用）'}
              </Typography>
            </Stack>
          ))}
        </Box>
      )}

      {plan && months.length > 0 && (
        <Button fullWidth variant="contained" disableElevation onClick={run}
          disabled={busy || (count === 0 && incomeCount === 0)} sx={{ minHeight: 48 }}>
          {count === 0 && incomeCount === 0 ? '取り込む明細がありません' : `支出 ${fmt(count)}件（${yen(amount)}）を取り込む`}
        </Button>
      )}
    </Stack>
  )
}
