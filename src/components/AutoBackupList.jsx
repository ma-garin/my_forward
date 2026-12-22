import { useEffect, useState } from 'react'
import { Box, Button, Divider, Stack, Typography } from '@mui/material'
import RestoreIcon from '@mui/icons-material/Restore'
import DownloadIcon from '@mui/icons-material/Download'
import { KEEP, backupLabel, isAutoBackupAvailable, listBackups, readBackup } from '../utils/autoBackup'
import { parseBackup } from '../utils/backup'
import { exportKeptBackup } from '../utils/exportBackup'
import { backupTitle } from '../utils/restoreFlow'
import { toast } from '../utils/toast'
import RestoreDialog from './RestoreDialog'

const fmtSize = (bytes) => `${Math.max(1, Math.round(bytes / 1024))} KB`

const KIND_LABELS = { before: '置き換える前の控え・', kept: 'この日時に上書きしたファイルの、元の中身・' }

function headingOf(items) {
  const newest = items.find((x) => x.kind === 'auto')
  return newest
    ? `自動バックアップ（最後: ${backupLabel(newest.name)}・残り ${items.length} 件）`
    : '自動バックアップ'
}

/**
 * 自動で取った控えの一覧。
 *
 * 端末内の控えなので、端末ごと失う事故には効かない。外へ出したいときのために
 * 各行からも書き出せるようにしてある。
 *
 * @param {{ rev?: number }} props rev = 変わったら読み直す（書き出しが控えを残すことがある）
 */
export default function AutoBackupList({ rev = 0 }) {
  const available = isAutoBackupAvailable()
  // null = まだ読んでいない。先に「ありません」と出さない
  const [items, setItems] = useState(null)
  const [busy, setBusy] = useState(false)
  const [target, setTarget] = useState(null)
  const [exports, setExports] = useState(0)

  useEffect(() => {
    if (!available) return
    let cancelled = false
    listBackups().then((list) => { if (!cancelled) setItems(list) })
    return () => { cancelled = true }
  }, [available, rev, exports])

  if (!available) {
    return (
      <Box>
        <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>自動バックアップ</Typography>
        <Typography variant="caption" color="text.secondary" component="p">
          Android アプリ版だけの機能です。Web 版では、ときどき「書き出す」で控えを残してください。
        </Typography>
      </Box>
    )
  }

  const openRestore = async (name) => {
    setBusy(true)
    try {
      const parsed = parseBackup(await readBackup(name))
      setTarget({ parsed, title: backupTitle(name, parsed) })
    } catch (e) {
      toast(`控えを読めませんでした: ${e.message ?? ''}`, { severity: 'error' })
    }
    setBusy(false)
  }

  const exportOne = async (name) => {
    setBusy(true)
    await exportKeptBackup(name)
    setBusy(false)
    setExports((n) => n + 1)
  }

  return (
    <Box>
      <Typography variant="body2" fontWeight={700} sx={{ mb: 0.5 }}>{headingOf(items ?? [])}</Typography>
      <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
        週に 1 回、端末の中に控えを取ります（新しい {KEEP} 件）。端末をなくすと一緒に消えるので、「書き出す」も使ってください。
      </Typography>

      {items?.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ py: 1.5, textAlign: 'center' }}>
          まだ控えはありません。記録を入れると、次にアプリを開いたときに取ります。
        </Typography>
      )}
      {items?.length > 0 && (
        <Box sx={{ border: '1px solid var(--divider)', borderRadius: 2, px: 2 }}>
          {items.map((item, i) => {
            const label = backupLabel(item.name)
            return (
              <Box key={item.name}>
                {i > 0 && <Divider />}
                <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{ py: 1 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography fontSize={13} fontWeight={500}>{label}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {KIND_LABELS[item.kind]}{fmtSize(item.size)}
                    </Typography>
                  </Box>
                  <Stack direction="row" gap={0.5} sx={{ flexShrink: 0 }}>
                    <Button size="small" onClick={() => exportOne(item.name)} disabled={busy}
                      aria-label={`${label} の控えを書き出す`} startIcon={<DownloadIcon sx={{ fontSize: 16 }} />}
                      sx={{ fontSize: 12, minHeight: 40 }}>
                      書き出す
                    </Button>
                    <Button size="small" onClick={() => openRestore(item.name)} disabled={busy}
                      aria-label={`${label} の控えから復元`} startIcon={<RestoreIcon sx={{ fontSize: 16 }} />}
                      sx={{ fontSize: 12, minHeight: 40 }}>
                      復元
                    </Button>
                  </Stack>
                </Stack>
              </Box>
            )
          })}
        </Box>
      )}

      <RestoreDialog target={target} onClose={() => setTarget(null)} />
    </Box>
  )
}
