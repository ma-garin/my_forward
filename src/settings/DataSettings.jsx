import { useRef, useState } from 'react'
import { Box, Button, Collapse, Divider, Stack, Typography } from '@mui/material'
import DownloadIcon from '@mui/icons-material/Download'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { GROUPS, createBackup, exportStatus, hasRecords, markExported, parseBackup } from '../utils/backup'
import { isAutoBackupAvailable } from '../utils/autoBackup'
import { toDateStr } from '../utils/date'
import { backupDateLabel } from '../utils/restoreFlow'
import { saveFile } from '../utils/saveFile'
import { toast } from '../utils/toast'
import AutoBackupList from '../components/AutoBackupList'
import RestoreDialog from '../components/RestoreDialog'

const FILE_NAMES = { card: 'myforward_card', history: 'myforward_salary_history', salary: 'myforward_salary' }
const SAVED = { saved: 'ダウンロードしました', shared: '保存先に渡しました' }

/** 書き出す。共有をやめたときは false */
async function exportFile(fileName, options, now) {
  const blob = new Blob([JSON.stringify(createBackup({ ...options, now }), null, 2)], { type: 'application/json' })
  const message = SAVED[await saveFile(blob, `${fileName}_${toDateStr(now)}.json`)]
  if (message) toast(message)
  return !!message
}

function lastExportText({ lastAt, days }) {
  if (!lastAt) return 'まだ書き出していません'
  return `最後に書き出した日: ${toDateStr(lastAt).replaceAll('-', '/')}${days > 0 ? `（${days} 日前）` : ''}`
}

function ExportSection() {
  const [status, setStatus] = useState(() => exportStatus())
  // 記録が無いうちは急がせない
  const [filled] = useState(() => hasRecords())
  const [parts] = useState(() => GROUPS.map((g) => (
    { ...g, empty: Object.keys(createBackup({ groups: [g.id] }).data).length === 0 })))
  const [busy, setBusy] = useState(false)
  const [partsOpen, setPartsOpen] = useState(false)

  const run = async (fileName, options, onSaved) => {
    setBusy(true)
    try {
      const now = new Date()
      if (await exportFile(fileName, options, now)) onSaved?.(now)
    } catch (e) {
      toast(`書き出せませんでした: ${e.message ?? ''}`, { severity: 'error' })
    } finally {
      setBusy(false)
    }
  }

  // 一部だけの書き出しでは全部は戻せないので、書き出した日に数えない
  const exportAll = () => run('myforward_backup', {}, (now) => {
    markExported(now)
    setStatus(exportStatus(now))
  })

  return (
    <Box component="section">
      <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>書き出す</Typography>
      <Typography variant="caption" color="text.secondary" component="p">
        すべての記録と設定を 1 つのファイルにまとめます。{lastExportText(status)}
      </Typography>
      {status.stale && filled && (
        <Typography variant="body2" sx={{ mt: 1, px: 1.5, py: 1, borderRadius: 1, bgcolor: 'var(--tint-orange)' }}>
          {status.lastAt ? `${status.days} 日書き出していません。` : ''}
          {isAutoBackupAvailable()
            ? '機種変更や故障に備えて、書き出しておくと安心です。'
            : 'Web 版には自動の控えがありません。書き出しておくと安心です。'}
        </Typography>
      )}
      <Button fullWidth variant="contained" disableElevation startIcon={<DownloadIcon />}
        onClick={exportAll} disabled={busy} sx={{ mt: 1, minHeight: 44 }}>
        書き出す
      </Button>
      <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
        ファイルは暗号化されていません。給与や口座の残高も入るので、置き場所に気をつけてください。
      </Typography>

      <Button size="small" color="inherit" onClick={() => setPartsOpen((v) => !v)} aria-expanded={partsOpen}
        endIcon={<ExpandMoreIcon sx={{ transform: partsOpen ? 'rotate(180deg)' : 'none' }} />}
        sx={{ minHeight: 40, fontSize: 12, px: 0.5 }}>
        一部だけ書き出す
      </Button>
      <Collapse in={partsOpen} unmountOnExit>
        <Stack direction="row" gap={1} flexWrap="wrap">
          {parts.map((g) => (
            <Button key={g.id} variant="outlined" size="small" disabled={busy || g.empty}
              onClick={() => run(FILE_NAMES[g.id], { groups: [g.id] })}
              sx={{ minHeight: 40, fontSize: 12 }}>
              {g.label}
            </Button>
          ))}
        </Stack>
      </Collapse>
    </Box>
  )
}

function ImportSection() {
  const inputRef = useRef(null)
  const [target, setTarget] = useState(null)

  const readFile = async (e) => {
    const file = e.target.files?.[0]
    // 同じファイルを選び直しても反応するように空に戻す
    e.target.value = ''
    if (!file) return
    try {
      const parsed = parseBackup(await file.text())
      const date = backupDateLabel(parsed, file.name)
      setTarget({ parsed, title: date ? `${date} の書き出し` : file.name })
    } catch (err) {
      toast(err.message, { severity: 'error', duration: 6000 })
    }
  }

  return (
    <Box component="section">
      <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>読み込む</Typography>
      <Typography variant="caption" color="text.secondary" component="p">
        書き出したファイルの内容に戻します。中身を確かめてから置き換えます。
      </Typography>
      <Button fullWidth variant="outlined" startIcon={<UploadFileIcon />}
        onClick={() => inputRef.current?.click()} sx={{ mt: 1, minHeight: 44 }}>
        ファイルを選ぶ
      </Button>
      {/* 種類で絞らない。ドライブ経由だと JSON と判定されず選べないことがある */}
      <input ref={inputRef} type="file" hidden aria-label="読み込むファイル" onChange={readFile} />
      <RestoreDialog target={target} onClose={() => setTarget(null)} />
    </Box>
  )
}

export default function DataSettings() {
  return (
    <Stack sx={{ p: 2 }} gap={2} divider={<Divider />}>
      <ExportSection />
      <ImportSection />
      <AutoBackupList />
    </Stack>
  )
}
