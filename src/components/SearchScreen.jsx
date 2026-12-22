import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import {
  Box, AppBar, Toolbar, IconButton, InputBase, Typography, Stack, Chip, Button,
} from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import CloseIcon from '@mui/icons-material/Close'
import { ExpenseRow } from './CCExpenseViews'
import { useExpenseEditor } from './useExpenseEditor'
import { collectExpenses, filterExpenses, monthlyTotals } from '../utils/searchExpenses'
import { CARDS, CARD_LIST } from '../utils/ccStorage'
import { yen } from '../utils/expenseTotals'
import { useReload } from '../utils/reload'
import { toast } from '../utils/toast'
import { pushScreen } from '../utils/useAndroidBack'

/**
 * 全カード・全期間の横断検索。
 *
 * 「あの店に今年いくら使ったか」を出すのが目的なので、明細だけでなく
 * 合計と月ごとの内訳も一緒に見せる。見つけた行はその場で開いて直せる。
 */

const RANGES = [
  { key: 12, label: '1年' },
  { key: 24, label: '2年' },
  { key: 60, label: '5年' },
]
const LONGEST = RANGES[RANGES.length - 1]
const rangeLabel = (months) => RANGES.find((r) => r.key === months)?.label

// 固定費は月ごとに 1 件当たるので、5 年ぶんだと数百行になる。一度には出さない
const PAGE = 50

// 見た目は小さいまま、押せる範囲を 40px にする
const CHIP_SX = { height: 32, fontSize: 12, position: 'relative', '&::after': { content: '""', position: 'absolute', inset: '-4px 0' } }

const FilterChip = ({ selected, color, ...props }) => (
  <Chip
    size="small" aria-pressed={selected}
    variant={selected ? 'filled' : 'outlined'}
    color={selected && !color ? 'primary' : 'default'}
    sx={color ? {
      ...CHIP_SX, borderColor: color,
      bgcolor: selected ? color : 'transparent', color: selected ? '#fff' : 'text.secondary',
      '&:hover': { bgcolor: selected ? `${color} !important` : undefined },
    } : CHIP_SX}
    {...props}
  />
)

const Guide = ({ children }) => (
  <Stack alignItems="center" spacing={1} sx={{ mt: 6, px: 3, textAlign: 'center' }}>{children}</Stack>
)

const monthLabel = (ym) => `${ym.slice(2, 4)}/${Number(ym.slice(5))}`

/** 月ごとの合計の棒。月の文字は 12 本までなら全部、多ければ両端だけ出す */
function MonthBars({ rows }) {
  const max = Math.max(...rows.map((m) => Math.abs(m.total)), 1)
  const top = rows.reduce((a, b) => (b.total > a.total ? b : a))
  const few = rows.length <= 12
  const first = rows[0].ym
  const last = rows[rows.length - 1].ym
  return (
    <Box role="img" sx={{ mt: 1 }}
      aria-label={`月ごとの合計。${monthLabel(first)}から${monthLabel(last)}まで、最大は${monthLabel(top.ym)}の${yen(top.total)}`}>
      <Stack direction="row" alignItems="flex-end" sx={{ height: 36, gap: few ? 0.5 : '1px' }}>
        {rows.map((m) => (
          <Box key={m.ym} sx={{
            flex: 1, minWidth: 0, borderRadius: '2px 2px 0 0',
            height: `${Math.max((Math.abs(m.total) / max) * 100, m.total ? 6 : 0)}%`,
            bgcolor: m.total < 0 ? 'rgba(255,255,255,.25)' : 'rgba(255,255,255,.6)',
          }} />
        ))}
      </Stack>
      <Stack direction="row" justifyContent="space-between" sx={{ mt: 0.3, gap: few ? 0.5 : 0 }}>
        {(few ? rows : [rows[0], rows[rows.length - 1]]).map((m) => (
          <Typography key={m.ym} sx={{ fontSize: 11, opacity: .8, ...(few ? { flex: 1, minWidth: 0, textAlign: 'center' } : {}) }}>
            {few ? Number(m.ym.slice(5)) : monthLabel(m.ym)}
          </Typography>
        ))}
      </Stack>
    </Box>
  )
}

/**
 * @param {() => void} onClose
 * @param {() => void} [onChanged] 直した・消した・戻したときに呼ぶ。下の一覧も読み直す。
 *   検索を閉じてから「元に戻す」が押されることもあるので、閉じるときにまとめては伝えない
 */
export default function SearchScreen({ onClose, onChanged }) {
  const [query, setQuery] = useState('')
  const [months, setMonths] = useState(12)
  const [cardId, setCardId] = useState(null)
  const [limit, setLimit] = useState(PAGE)
  // 記録を読むのは、開いたとき・期間を変えたとき・記録が変わったときだけ
  const [rev, refresh] = useReload()
  const { rows } = useMemo(() => ({ rows: collectExpenses({ months }), rev }), [months, rev])

  const reload = useCallback(() => { refresh(); onChanged?.() }, [refresh, onChanged])
  const changeRange = (next) => {
    setMonths(next)
    setLimit(PAGE)
  }

  const { edit, remove, editor } = useExpenseEditor({
    onChanged: reload,
    onSaved: ({ message }) => { reload(); toast(message) },
  })
  const removeRow = useCallback((_id, target) => remove(target), [remove])

  // 絞り込みと行の描き直しは後に回す。入力欄の文字は待たせない
  const deferred = useDeferredValue(query)
  const { hits, total, count } = useMemo(
    () => filterExpenses(rows, deferred, cardId), [rows, deferred, cardId])
  const byMonth = useMemo(() => monthlyTotals(hits), [hits])
  const shown = useMemo(() => hits.slice(0, limit).map((item) => ({
    item,
    key: `${item._type}-${item._cardId}-${item._ym}-${item.id}`,
    notes: [CARDS[item._cardId]?.shortName ?? item._cardId, (item.date || item._ym).replace(/-/g, '/')],
  })), [hits, limit])

  // 端末の戻るボタンで検索だけを閉じる（積まないとアプリごと閉じる）
  useEffect(() => {
    if (!window.history.state?.searchOpen) pushScreen({ searchOpen: true })
    // 上に重ねた画面（編集・支出の追加）が閉じただけなら、まだ自分の段にいる
    const onPop = () => { if (!window.history.state?.searchOpen) onClose() }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [onClose])

  const close = () => {
    if (window.history.state?.searchOpen) window.history.back()
    else onClose()
  }

  const searching = deferred.trim() !== ''

  return (
    <Box
      role="dialog" aria-modal aria-label="支出を検索"
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) close() }}
      sx={{
        position: 'fixed', inset: 0, zIndex: 1300, bgcolor: 'background.default',
        display: 'flex', flexDirection: 'column',
        height: 'calc(100% + var(--kb-inset, 0px))',
      }}
    >
      <AppBar position="static" elevation={0} sx={{ pt: 'env(safe-area-inset-top)' }}>
        <Toolbar variant="dense" sx={{ minHeight: 52, gap: 1 }}>
          <IconButton color="inherit" edge="start" aria-label="戻る" onClick={close}>
            <ArrowBackIcon />
          </IconButton>
          <InputBase
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setLimit(PAGE) }}
            placeholder="店名・品名・カテゴリで探す"
            inputProps={{ 'aria-label': '検索する言葉', enterKeyHint: 'search' }}
            sx={{ flex: 1, color: 'inherit', fontSize: 16 }}
          />
          {query && (
            <IconButton color="inherit" aria-label="入力を消す" onClick={() => setQuery('')} sx={{ width: 40, height: 40 }}>
              <CloseIcon fontSize="small" />
            </IconButton>
          )}
        </Toolbar>
      </AppBar>

      {/* 絞り込み */}
      <Stack direction="row" columnGap={0.75} rowGap={1} sx={{ px: 1.5, py: 1.25, flexWrap: 'wrap' }}>
        {RANGES.map((r) => (
          <FilterChip key={r.key} label={r.label} selected={months === r.key} onClick={() => changeRange(r.key)} />
        ))}
        <Box sx={{ width: 8 }} />
        <FilterChip label="すべて" selected={cardId === null} onClick={() => setCardId(null)} />
        {CARD_LIST.map((c) => (
          <FilterChip key={c.id} label={c.shortName} color={c.color}
            selected={cardId === c.id} onClick={() => setCardId(c.id)} />
        ))}
      </Stack>

      <Box sx={{ flex: 1, overflowY: 'auto', pb: 'calc(32px + env(safe-area-inset-bottom))' }}>
        {!searching && (
          <Guide>
            <Typography variant="body2" color="text.secondary">
              店名・品名・カテゴリを入れると、過去{rangeLabel(months)}の記録から探します
            </Typography>
            <Typography variant="caption" color="text.secondary">
              「ユニクロ 銀座」のように空白で区切ると、両方を含むものだけになります
            </Typography>
          </Guide>
        )}

        {searching && count === 0 && (
          <Guide>
            <Typography variant="body2" color="text.secondary">
              「{deferred.trim()}」は過去{rangeLabel(months)}の{cardId ? `${CARDS[cardId]?.shortName ?? ''}の` : ''}記録に見つかりませんでした
            </Typography>
            {months < LONGEST.key && (
              <Button onClick={() => changeRange(LONGEST.key)} sx={{ minHeight: 40 }}>過去{LONGEST.label}に広げる</Button>
            )}
            {cardId && (
              <Button onClick={() => setCardId(null)} sx={{ minHeight: 40 }}>すべての支払い元で探す</Button>
            )}
          </Guide>
        )}

        {searching && count > 0 && (
          <>
            {/* 合計 */}
            <Box sx={{ mx: 1.5, mb: 1, p: 1.5, borderRadius: 2, bgcolor: 'var(--surface-header)', color: '#fff' }}>
              <Typography variant="caption" sx={{ opacity: .8 }}>{count}件の合計（返金は差し引き）</Typography>
              <Typography variant="h5" sx={{ fontWeight: 700, letterSpacing: -.5 }}>{yen(total)}</Typography>
              {byMonth.length > 1 && <MonthBars rows={byMonth} />}
            </Box>

            {/* 明細 */}
            {shown.map(({ item, key, notes }) => (
              <ExpenseRow key={key} item={item} notes={notes} onEdit={edit} onDelete={removeRow} />
            ))}
            {count > limit && (
              <Button fullWidth onClick={() => setLimit((n) => n + PAGE)} sx={{ minHeight: 48 }}>
                続きを表示（残り{count - limit}件）
              </Button>
            )}
          </>
        )}
      </Box>

      {editor}
    </Box>
  )
}
