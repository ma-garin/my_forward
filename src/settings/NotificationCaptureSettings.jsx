import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Box, Typography, Button, Stack, Chip, Alert, TextField,
  IconButton, Dialog, DialogTitle, DialogContent, DialogActions,
} from '@mui/material'
import RefreshIcon from '@mui/icons-material/Refresh'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import CheckIcon from '@mui/icons-material/Check'
import {
  isCaptureAvailable, isPermissionGranted, openPermissionSettings,
  getRecords, onRecorded, clearRecords, getAllowedPackages, setAllowedPackages,
} from '../utils/notificationCapture'
import { explainCardNotification } from '../utils/parseCardNotification'
import { CARDS } from '../utils/ccStorage'
import { fmt } from '../utils/finance'
import { toast } from '../utils/toast'

const NOTE_SX = { fontSize: 11, color: 'text.secondary' }
const TARGET_SX = { minWidth: 40, minHeight: 40 }

const fmtTime = (ms) => {
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

// 300 件を一度に並べると開くのが遅い。新しい方から区切って出す
const PAGE = 50

// 1 件の通知から、実際に文字が入っているものだけを拾って並べる（題名は別に出す）
const bodyLines = (r) => [r.text, r.bigText, r.subText, r.infoText, r.ticker, r.allText]
  .flatMap((v) => (v ?? '').split('\n'))
  .map((v) => v.trim())
  .filter((v, i, a) => v && v !== (r.title ?? '').trim() && a.indexOf(v) === i)

const recordKey = (r) => `${r.packageName}|${r.postTime}`

// その記録が「未確定の支出」になるか。ならないなら理由を出す
// （取り込まれない通知を、端末の上で原因まで追えるように）
function ReadResult({ result, redacted }) {
  const { draft, reason } = result
  if (!draft) {
    // 会話などの中身は、ネイティブ側（NotificationRetention）が残さずに印だけ付ける
    const why = redacted ? '数字を含まない通知のため、本文は保存していません' : reason
    return <Typography sx={{ ...NOTE_SX, mt: 0.25 }}>→ 取り込み対象外：{why}</Typography>
  }
  return (
    <Typography sx={{ fontSize: 11, fontWeight: 600, color: 'success.main', mt: 0.25 }}>
      → 未確定の支出に追加：{CARDS[draft.cardId]?.shortName ?? draft.cardId} ¥{fmt(draft.amount)}
      {draft.payee ? ` ${draft.payee}` : ''}（{draft.date}）
    </Typography>
  )
}

export default function NotificationCaptureSettings() {
  const available = isCaptureAvailable()
  // null は確認中。確かめる前に「未許可」と出さない
  const [granted, setGranted] = useState(null)
  const [records, setRecords] = useState([])
  const [allowed, setAllowed] = useState([])
  const [query, setQuery] = useState('')
  const [clearOpen, setClearOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  // 1 件だけコピーしたときの「コピー済」。行は送り主と時刻で見分ける
  // （1 つの真偽値だと全部の行に点く。添字は絞り込みで動く）
  const [copiedAt, setCopiedAt] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  const reload = useCallback(() => setReloadKey((k) => k + 1), [])

  // 通知はアプリが閉じている間に溜まるので、画面を開くたびにネイティブから読み直す
  useEffect(() => {
    let alive = true
    ;(async () => {
      const [g, r, a] = await Promise.all([
        isPermissionGranted(), getRecords(), getAllowedPackages(),
      ])
      if (!alive) return
      setGranted(g)
      setRecords(r)
      setAllowed(a)
    })()
    return () => { alive = false }
  }, [reloadKey])

  // 端末の設定で許可して戻ってきたときに、表示が「未許可」のまま残らないように。
  // 受け取りがつながるのはそのあとなので、記録が増えたときにも読み直す
  useEffect(() => {
    const reloadIfVisible = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', reloadIfVisible)
    const stop = onRecorded(reloadIfVisible)
    return () => {
      document.removeEventListener('visibilitychange', reloadIfVisible)
      stop()
    }
  }, [reload])

  // 読み取りは重いので、絞り込みの 1 文字ごとにやり直さない
  const results = useMemo(
    () => new Map(records.map((r) => [r, explainCardNotification(r)])), [records])

  // 送信元ごとの件数。どのアプリが通知しているかを掴んで絞り込みに使う。
  const senders = useMemo(() => {
    const map = {}
    records.forEach((r) => { map[r.packageName] = (map[r.packageName] ?? 0) + 1 })
    return Object.entries(map).sort((a, b) => b[1] - a[1])
  }, [records])

  // 送信元チップは表示の絞り込み。記録は常に全部取っている
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const bySender = allowed.length ? records.filter((r) => allowed.includes(r.packageName)) : records
    if (!q) return bySender
    return bySender.filter((r) =>
      [r.packageName, r.title, ...bodyLines(r)].some((v) => (v ?? '').toLowerCase().includes(q)))
  }, [records, query, allowed])

  const writeClipboard = async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      toast('コピーできませんでした', { severity: 'error' })
      return false
    }
  }

  const copyAll = async () => {
    if (!(await writeClipboard(JSON.stringify(shown, null, 2)))) return
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  // 読み取りがおかしい通知を 1 件だけ報告するためのコピー。
  // 記録は保存されているままの形（9 つの欄）で写す。ここでは伏せない
  const copyOne = async (r) => {
    if (!(await writeClipboard(JSON.stringify(r, null, 2)))) return
    const key = recordKey(r)
    setCopiedAt(key)
    setTimeout(() => setCopiedAt((v) => (v === key ? null : v)), 2000)
  }

  const toggleSender = async (pkg) => {
    const next = allowed.includes(pkg) ? allowed.filter((p) => p !== pkg) : [...allowed, pkg]
    setAllowed(next)
    await setAllowedPackages(next)
  }

  if (!available) {
    return (
      <Box sx={{ p: 2 }}>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 1.5 }}>通知の取り込み</Typography>
        <Alert severity="info" sx={{ fontSize: 13 }}>
          この機能は Android アプリ版で利用できます。ブラウザからは他のアプリの通知を読み取れません。
        </Alert>
      </Box>
    )
  }

  return (
    <Box sx={{ p: 2, pb: 10 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.5 }}>
        <Typography variant="h6" fontWeight={700}>通知の取り込み</Typography>
        <IconButton aria-label="再読み込み" onClick={reload} sx={TARGET_SX}><RefreshIcon /></IconButton>
      </Stack>

      {granted === true && (
        <Alert severity="success" sx={{ mb: 2, fontSize: 13 }}>
          通知へのアクセスは許可されています。
        </Alert>
      )}
      {granted === false && (
        <Alert severity="warning" sx={{ mb: 2, fontSize: 13 }}
          action={<Button color="inherit" onClick={openPermissionSettings} sx={{ minHeight: 40 }}>設定を開く</Button>}>
          通知へのアクセスが許可されていません。端末の設定で、このアプリを許可してください。
        </Alert>
      )}

      <Box sx={{ mb: 2, p: 1.5, borderRadius: 2, bgcolor: 'var(--surface-subtle)', fontSize: 12, lineHeight: 1.7 }}>
        カードの利用通知は、クレカタブの「未確定の支出」に表示されます。家計に反映されるのは、登録したもののみです。
        <Box component="ul" sx={{ pl: 2.5, my: 0.5 }}>
          <li><b>Vpass・MyJCB</b>：日時・利用先・金額</li>
          <li><b>Google ウォレット</b>：金額とカード（利用先は含まれません）</li>
        </Box>
        同じ支払いで 2 件届いた通知は 1 件にまとめます。金額のない通知は取り込みません。
        読み取り結果に誤りがある場合は、記録の右端のボタンで内容をコピーできます。
      </Box>

      {senders.length > 0 && (
        <>
          <Typography sx={{ fontSize: 12, color: 'text.secondary', mb: 0.75 }}>
            送信元で絞り込み（表示のみ。記録はすべて保存しています）
          </Typography>
          <Stack direction="row" flexWrap="wrap" useFlexGap gap={0.75} sx={{ mb: 2 }}>
            {senders.map(([pkg, count]) => (
              <Chip
                key={pkg} label={`${pkg}（${count}）`}
                onClick={() => toggleSender(pkg)}
                color={allowed.includes(pkg) ? 'primary' : 'default'}
                variant={allowed.includes(pkg) ? 'filled' : 'outlined'}
                aria-pressed={allowed.includes(pkg)}
                sx={{ height: 40, fontSize: 11, maxWidth: '100%' }}
              />
            ))}
          </Stack>
        </>
      )}

      <Stack direction="row" gap={1} sx={{ mb: 1.5 }}>
        <TextField
          size="small" fullWidth placeholder="絞り込み（送信元・本文）"
          value={query} onChange={(e) => setQuery(e.target.value)}
          inputProps={{ 'aria-label': '絞り込み' }}
        />
        <Button startIcon={<ContentCopyIcon />} onClick={copyAll} disabled={shown.length === 0}
          sx={{ minHeight: 40, flexShrink: 0, whiteSpace: 'nowrap' }}>
          {copied ? 'コピー済' : 'コピー'}
        </Button>
        <IconButton aria-label="記録をすべて削除" onClick={() => setClearOpen(true)}
          disabled={records.length === 0} sx={{ ...TARGET_SX, color: 'error.main' }}>
          <DeleteOutlineIcon />
        </IconButton>
      </Stack>

      <Typography sx={{ ...NOTE_SX, mb: 1 }}>
        {records.length === 0
          ? '記録はありません。カードの利用通知が届くと、ここに表示されます。'
          : `${shown.length} / ${records.length} 件（新しい順。30 日・300 件まで。数字を含まない通知は本文を保存しません）`}
      </Typography>

      {shown.slice(0, limit).map((r, i) => (
        <Box key={`${r.postTime}-${i}`} sx={{ py: 1, borderBottom: '1px solid var(--surface-muted)' }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
            <Typography sx={{ ...NOTE_SX, wordBreak: 'break-all' }}>
              {r.packageName}
            </Typography>
            <Stack direction="row" alignItems="center" gap={0.5} sx={{ flexShrink: 0 }}>
              <Typography sx={{ ...NOTE_SX, whiteSpace: 'nowrap' }}>
                {fmtTime(r.postTime)}
              </Typography>
              {/* 同じ大きさのアイコンを入れ替えるだけなので、幅が変わらず折り返さない */}
              <IconButton aria-label="この記録をコピー" onClick={() => copyOne(r)} sx={TARGET_SX}>
                {copiedAt === recordKey(r)
                  ? <CheckIcon sx={{ fontSize: 18 }} />
                  : <ContentCopyIcon sx={{ fontSize: 18 }} />}
              </IconButton>
            </Stack>
          </Stack>
          {r.title && <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{r.title}</Typography>}
          {bodyLines(r).map((line, j) => (
            <Typography key={j} sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {line}
            </Typography>
          ))}
          <ReadResult result={results.get(r)} redacted={r.redacted} />
        </Box>
      ))}
      {shown.length > limit && (
        <Button fullWidth onClick={() => setLimit((n) => n + PAGE)} sx={{ minHeight: 44, mt: 1 }}>
          ほか {shown.length - limit} 件を表示
        </Button>
      )}

      <Dialog open={clearOpen} onClose={() => setClearOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 15, pb: 1 }}>記録を削除しますか？</DialogTitle>
        <DialogContent>
          <Typography variant="body2">記録した通知をすべて削除します。元に戻せません。</Typography>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={() => setClearOpen(false)} sx={{ minHeight: 40 }}>キャンセル</Button>
          <Button color="error" variant="contained" disableElevation sx={{ minHeight: 40 }}
            onClick={async () => { await clearRecords(); setClearOpen(false); reload() }}>
            削除
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
