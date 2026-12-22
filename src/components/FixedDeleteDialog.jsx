import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material'
import { removeFixedItem } from '../utils/ccStorage'
import { addMonth } from '../utils/date'
import { endFixedAt } from '../utils/fixedCost'
import { toastUndo } from '../utils/toast'
import { trySave } from '../utils/trySave'

const label = (ym) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月`

/**
 * 固定費を消すときの確認。
 *
 * 固定費は 1 件の定義を全部の月で使うので、消すと過去の月の合計まで変わる。
 * 解約（前の月までで終わらせる）と、入れ間違いの削除を分けて選んでもらう。
 * どちらも下の知らせから元に戻せる。
 *
 * @param {{ item: object, cardId: string }|null} target 消す固定費。null なら閉じている
 * @param {string} ym 見ている請求月（この月から払わない）
 * @param {(list: object[]) => void} onDone 消したあと・戻したあとの一覧を渡す
 */
export default function FixedDeleteDialog({ target, ym, onClose, onDone }) {
  if (!target) return null
  const { item, cardId } = target
  const lastYm = addMonth(ym, -1)
  const canEnd = endFixedAt(item, lastYm) !== null

  const remove = (endYm) => {
    onClose()
    // 保存できなかった知らせは ToastHost が出す。一覧を変えないだけでよい
    // （「元に戻す」のほうでも同じように失敗しうる）
    trySave(() => {
      const { list, undo } = removeFixedItem({ id: item.id, cardId, lastYm: endYm })
      onDone(list)
      toastUndo(endYm ? `「${item.name}」を${label(endYm)}で終了しました` : `「${item.name}」を削除しました`,
        () => trySave(() => onDone(undo())))
    })
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontSize: 16 }}>「{item.name}」をやめますか？</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary">
          {canEnd
            ? `解約したときは「${label(ym)}からやめる」を選ぶと、過去の月の合計は変わりません。`
            : '過去の支払いが無いので、丸ごと削除します。'}
        </Typography>
      </DialogContent>
      <DialogActions sx={{ flexDirection: 'column', alignItems: 'stretch', gap: 1, px: 3, pb: 2, '& > :not(style)': { ml: 0 } }}>
        {canEnd && (
          <Button variant="contained" disableElevation onClick={() => remove(lastYm)}>
            {label(ym)}からやめる
          </Button>
        )}
        <Button color="error" variant={canEnd ? 'text' : 'contained'} disableElevation onClick={() => remove()}>
          {canEnd ? '過去の月からも消す' : '削除する'}
        </Button>
        <Button color="inherit" onClick={onClose}>キャンセル</Button>
      </DialogActions>
    </Dialog>
  )
}
