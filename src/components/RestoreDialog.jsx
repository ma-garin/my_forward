import { useState } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material'
import { GROUPS } from '../utils/backup'
import { restoreAndReload, summaryLabel } from '../utils/restoreFlow'

const groupLabels = (ids) => GROUPS.filter((g) => ids.includes(g.id)).map((g) => g.label).join('・')

/**
 * 今のデータを書き出しや控えで置き換える前の確認。
 * 何が入っているファイルかを見せて、違うファイルを選んだことに気づけるようにする。
 *
 * @param {{ parsed: object, title: string }|null} target 置き換える中身。null なら閉じている
 * @param {string} [heading] ダイアログの見出し
 * @param {string} [lead] 中身の説明の前に出す文
 * @param {string} [note] 補足
 * @param {boolean} [replacing] 今のデータが無くなることを断るか（記録が空のときは不要）
 */
export default function RestoreDialog({
  target, onClose, heading = 'データを置き換えますか？', lead, note,
  cancelLabel = 'キャンセル', confirmLabel = '置き換える', replacing = true,
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!target) return null
  const { parsed, title } = target
  const partial = parsed.groups.length < GROUPS.length

  const close = () => {
    if (busy) return
    setError('')
    onClose()
  }

  const restore = async () => {
    setBusy(true); setError('')
    try {
      // 成功したら読み直すまで押せないままにする（途中で触ると古い状態で保存される）
      await restoreAndReload(parsed)
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={close} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontSize: 16, pb: 1 }}>{heading}</DialogTitle>
      <DialogContent>
        {lead && <Typography variant="body2" sx={{ mb: 1 }}>{lead}</Typography>}
        <Typography variant="body2" fontWeight={700}>{title}</Typography>
        <Typography variant="body2">{summaryLabel(parsed)}</Typography>
        {replacing && (
          <Typography variant="body2" sx={{ mt: 1.5 }}>
            {partial
              ? `現在の「${groupLabels(parsed.groups)}」のデータは置き換えられます。ほかのデータは変更されません。`
              : '現在のデータは置き換えられます。'}
          </Typography>
        )}
        {parsed.unreadable.length > 0 && (
          <Typography variant="caption" color="warning.main" component="p" sx={{ mt: 1 }}>
            破損のため読み込めない項目が {parsed.unreadable.length} 件あります。該当する項目は、現在のデータを維持します。
          </Typography>
        )}
        {parsed.droppedRows > 0 && (
          <Typography variant="caption" color="warning.main" component="p" sx={{ mt: 1 }}>
            破損のため読み込めない行が {parsed.droppedRows} 件あります。該当する行を除いて復元します。
          </Typography>
        )}
        {replacing && parsed.kept?.length > 0 && (
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
            以前のバージョンの書き出しファイルには、賞与を計上する月の設定が含まれていないため、現在の設定を維持します。
          </Typography>
        )}
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
          {note ?? '置き換える前に、現在のデータの控えを自動で保存します。'}
        </Typography>
        {error && <Typography role="alert" variant="body2" color="error" sx={{ mt: 1 }}>{error}</Typography>}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} color="inherit" disabled={busy} sx={{ minHeight: 40 }}>{cancelLabel}</Button>
        <Button onClick={restore} variant="contained" disableElevation disabled={busy} sx={{ minHeight: 40 }}>
          {busy ? '処理中…' : confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
