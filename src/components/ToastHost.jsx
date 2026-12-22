import { useEffect, useState } from 'react'
import { Alert, Button, Portal, Snackbar } from '@mui/material'
import { onToast, toast } from '../utils/toast'
import { onSaveFailed } from '../utils/storage'
import { useScreenOpen } from '../utils/useAndroidBack'

// クレカタブの右下の＋（下から 88px・高さ 56px）より上。重なると、＋を押したつもりで
// 「元に戻す」を押してしまう
const BOTTOM = {
  origin: { vertical: 'bottom', horizontal: 'center' },
  sx: { bottom: 'calc(152px + env(safe-area-inset-bottom)) !important', maxWidth: 600, mx: 'auto' },
}
// 支出の追加は下半分が電卓なので、その間は見出しのすぐ下に出す
const TOP = {
  origin: { vertical: 'top', horizontal: 'center' },
  sx: { top: 'calc(60px + env(safe-area-inset-top)) !important', maxWidth: 600, mx: 'auto' },
}

// 閉じるまで残る知らせは、ダイアログや全画面の下に敷く（設定よりは上）。上に重ねると、知らせに
// 書いてあるとおり控えから戻そうとしたときに、「置き換える」をふさぐ
const UNDER_DIALOGS = { zIndex: (theme) => theme.zIndex.modal - 1 }

// 1 回の操作で複数のキーを書くので、失敗の知らせは続けて出さない
const SAVE_FAILED_QUIET_MS = 3000

const press = (action) => action.onClick()

/**
 * 「元に戻す」が出ている間に次の「元に戻す」が来たら、1 つにまとめる。置き換えると、
 * 確認を挟まずに消した 1 件目がもう戻せない。
 */
function bundle(prev, next) {
  if (!prev?.open || !prev.action?.undo || !next.action?.undo) return next
  const undos = [next.action.onClick, ...(prev.undos ?? [prev.action.onClick])]
  return {
    ...next,
    undos,
    message: `${undos.length} 件の変更をしました`,
    // 後の変更は前の変更の上に重なっているので、新しい順に戻す
    action: { ...next.action, onClick: () => undos.forEach((undo) => undo()) },
    // 別々の画面で出したものは、どの画面で押しても「よそで出した知らせ」として扱う
    from: prev.from?.screen === next.from?.screen ? next.from : { ...next.from, screen: null },
  }
}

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
  const { origin, sx } = useScreenOpen('addExpenseOpen') ? TOP : BOTTOM

  useEffect(() => onToast((t) => {
    const next = { ...t, from: place?.current, open: true }
    setCurrent((prev) => bundle(prev, next))
  }), [place])

  useEffect(() => {
    let last = 0
    return onSaveFailed(() => {
      const now = Date.now()
      if (now - last < SAVE_FAILED_QUIET_MS) return
      last = now
      toast('保存できませんでした。端末の空き容量を確認してください', { severity: 'error', duration: 8000 })
    })
  }, [])

  const hide = () => setCurrent((prev) => ({ ...prev, open: false }))
  const close = (_, reason) => { if (reason !== 'clickaway') hide() }

  if (!current) return null
  const { id, message, severity, action, duration, from, open } = current
  // body の直下に出す。画面の中に置くと、ダイアログや支出の追加を開いている間は
  // 下の画面ごと読み上げの対象から外れる
  return (
    <Portal>
      {/* 追加画面を開くと位置が変わる。作り直して、開いた画面より後に置き直す（先に出ていた
          ものは、開いた画面の後ろとして読み上げの対象から外される） */}
      <Snackbar key={`${id}-${origin.vertical}`} open={open} autoHideDuration={duration} onClose={close}
        anchorOrigin={origin} sx={duration === null ? { ...sx, ...UNDER_DIALOGS } : sx}>
        <Alert
          severity={severity} variant="filled" onClose={action ? undefined : close}
          closeText="閉じる" slotProps={{ closeButton: { sx: { width: 40, height: 40 } } }}
          sx={{ width: '100%', alignItems: 'center' }}
          action={action && (
            <Button color="inherit" size="small" sx={{ fontWeight: 700, minHeight: 40 }}
              onClick={() => { hide(); onAction(action, from) }}>
              {action.label}
            </Button>
          )}
        >
          {message}
        </Alert>
      </Snackbar>
    </Portal>
  )
}
