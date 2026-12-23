import { useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Box, Button, Collapse, Divider, Stack, Typography } from '@mui/material'
import DownloadIcon from '@mui/icons-material/Download'
import IosShareIcon from '@mui/icons-material/IosShare'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { GROUPS, createBackup, exportStatus, hasRecords, parseBackup } from '../utils/backup'
import { toDateStr } from '../utils/date'
import { exportBackup } from '../utils/exportBackup'
import { backupDateLabel } from '../utils/restoreFlow'
import { shareFile } from '../utils/saveFile'
import { toast } from '../utils/toast'
import AutoBackupList from '../components/AutoBackupList'
import RestoreDialog from '../components/RestoreDialog'

function lastExportText({ lastAt, days }) {
  if (!lastAt) return '書き出し履歴: なし'
  return `最終書き出し日: ${toDateStr(lastAt).replaceAll('-', '/')}${days > 0 ? `（${days} 日前）` : ''}`
}

/** onDone は、書き出しが終わるたびに呼ぶ（失敗しても） */
function ExportSection({ onDone }) {
  const native = Capacitor.isNativePlatform()
  const [status, setStatus] = useState(() => exportStatus())
  // 記録が無いうちは急がせない
  const [filled] = useState(() => hasRecords())
  const [parts] = useState(() => GROUPS.map((g) => (
    { ...g, empty: Object.keys(createBackup({ groups: [g.id] }).data).length === 0 })))
  const [busy, setBusy] = useState(false)
  const [partsOpen, setPartsOpen] = useState(false)

  const run = async (opts) => {
    setBusy(true)
    if (await exportBackup(opts)) setStatus(exportStatus())
    setBusy(false)
    onDone()
  }

  return (
    <Box component="section">
      <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>書き出す</Typography>
      <Typography variant="caption" color="text.secondary" component="p">
        すべての記録と設定を 1 つのファイルにまとめます。{lastExportText(status)}
      </Typography>
      {status.stale && filled && (
        <Typography variant="body2" sx={{ mt: 1, px: 1.5, py: 1, borderRadius: 1, bgcolor: 'var(--tint-orange)' }}>
          {status.lastAt ? `最後の書き出しから ${status.days} 日経過しています。` : ''}
          {native
            ? '機種変更や故障に備えて、書き出しをおすすめします。'
            : 'Web 版には自動バックアップがありません。定期的な書き出しをおすすめします。'}
        </Typography>
      )}
      <Button fullWidth variant="contained" disableElevation startIcon={<DownloadIcon />}
        onClick={() => run()} disabled={busy} sx={{ mt: 1, minHeight: 44 }}>
        書き出す
      </Button>
      {native && (
        <>
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
            保存先は、スマートフォンの「ファイル」の画面で選択します（端末内・SD カード・Google ドライブなど）。
          </Typography>
          <Button fullWidth variant="outlined" startIcon={<IosShareIcon />}
            onClick={() => run({ send: shareFile })} disabled={busy} sx={{ mt: 1, minHeight: 44 }}>
            ほかのアプリに送る
          </Button>
        </>
      )}
      <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
        ファイルは暗号化されていません。給与や口座残高を含むため、保管場所に注意してください。
      </Typography>

      <Button size="small" color="inherit" onClick={() => setPartsOpen((v) => !v)} aria-expanded={partsOpen}
        endIcon={<ExpandMoreIcon sx={{ transform: partsOpen ? 'rotate(180deg)' : 'none' }} />}
        sx={{ minHeight: 40, fontSize: 12, px: 0.5 }}>
        一部のみ書き出す
      </Button>
      <Collapse in={partsOpen} unmountOnExit>
        <Stack direction="row" gap={1} flexWrap="wrap">
          {parts.map((g) => (
            <Button key={g.id} variant="outlined" size="small" disabled={busy || g.empty}
              onClick={() => run({ group: g.id })}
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
        書き出したファイルの内容を復元します。内容を確認してから置き換えます。
      </Typography>
      <Button fullWidth variant="outlined" startIcon={<UploadFileIcon />}
        onClick={() => inputRef.current?.click()} sx={{ mt: 1, minHeight: 44 }}>
        ファイルを選択
      </Button>
      {/* 種類で絞らない。ドライブ経由だと JSON と判定されず選べないことがある */}
      <input ref={inputRef} type="file" hidden aria-label="読み込むファイル" onChange={readFile} />
      <RestoreDialog target={target} onClose={() => setTarget(null)} />
    </Box>
  )
}

export default function DataSettings() {
  const [exports, setExports] = useState(0)
  return (
    <Stack sx={{ p: 2 }} gap={2} divider={<Divider />}>
      <ExportSection onDone={() => setExports((n) => n + 1)} />
      <ImportSection />
      <AutoBackupList rev={exports} />
    </Stack>
  )
}
