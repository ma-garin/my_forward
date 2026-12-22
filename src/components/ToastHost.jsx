import { useEffect, useState } from 'react'
import { Alert, Button, Snackbar } from '@mui/material'
import { onToast, toast } from '../utils/toast'
import { onSaveFailed } from '../utils/storage'

// 下部ナビ（56px）と FAB に重ならない高さ
const SX = { bottom: 'calc(72px + env(safe-area-inset-bottom)) !important', maxWidth: 600, mx: 'auto' }

// 1 回の操作で複数のキーを書くので、失敗の知らせは続けて出さない
const SAVE_FAILED_QUIET_MS = 3000

const press = (action) => action.onClick()

/**
 * 画面の下の知らせ。アプリに 1 つだけ置く（App.jsx）。
 * 保存の失敗もここで出す。画面ごとに任せると、知らせない画面が必ず出る。
 *
 * 知らせは画面を移っても残る。ボタンを押したときには、出した画面がもう無いか
 * 隠れていることがあるので、出したときの居場所を添えて呼び出し側に任せる。
 *
 * @param {{ current: any }} [place] 今の居場所
 * @param {(action: { onClick: () => void }, from: any) => void} [onAction]
 */
export default function ToastHost({ place, onAction = press }) {
  const [current, setCurrent] = useState(null)
  const [open, setOpen] = useState(false)

  useEffect(() => onToast((t) => { setCurrent({ ...t, from: place?.current }); setOpen(true) }), [place])

  useEffect(() => {
    let last = 0
    return onSaveFailed(() => {
      const now = Date.now()
      if (now - last < SAVE_FAILED_QUIET_MS) return
      last = now
      toast('保存できませんでした。端末の空き容量を確認してください', { severity: 'error', duration: 8000 })
    })
  }, [])

  const close = (_, reason) => { if (reason !== 'clickaway') setOpen(false) }

  if (!current) return null
  const { id, message, severity, action, duration, from } = current
  return (
    <Snackbar key={id} open={open} autoHideDuration={duration} onClose={close}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} sx={SX}>
      <Alert
        severity={severity} variant="filled" onClose={action ? undefined : close}
        sx={{ width: '100%', alignItems: 'center' }}
        action={action && (
          <Button color="inherit" size="small" sx={{ fontWeight: 700, minHeight: 40 }}
            onClick={() => { setOpen(false); onAction(action, from) }}>
            {action.label}
          </Button>
        )}
      >
        {message}
      </Alert>
    </Snackbar>
  )
}
