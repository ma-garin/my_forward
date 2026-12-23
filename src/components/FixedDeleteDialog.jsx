import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material'
import { fixedPaidBefore, removeFixedItem } from '../utils/ccStorage'
import { addMonth, ymLabel } from '../utils/date'
import { isUnscheduled } from '../utils/fixedCost'
import { toastUndo } from '../utils/toast'
import { trySave } from '../utils/trySave'

/**
 * 固定費を消すときの確認。
 *
 * 固定費は 1 件の定義を全部の月で使うので、消すと過去の月の合計まで変わる。
 * 解約（前の月までで終わらせる）と、入れ間違いの削除を分けて選んでもらう。
 * どちらも下の知らせから元に戻せる。
 *
 * カードの固定費にも、カードを通さない固定費（家賃など）にも使う。
 *
 * @param {{ item: object, cardId?: string }|null} target 消す固定費。null なら閉じている
 * @param {string} ym 見ている請求月（この月から払わない）
 * @param {(list: object[]) => void} onDone 消したあと・戻したあとの一覧を渡す
 * @param {(target: { id: string, cardId?: string, lastYm?: string }) => { list: object[], undo: () => object[] }} [removeItem]
 *   消す関数。lastYm があればその月で終わらせ、過去の月は残す
 */
export default function FixedDeleteDialog({ target, ym, onClose, onDone, removeItem = removeFixedItem }) {
  if (!target) return null
  const { item, cardId } = target
  const name = item.name ?? item.label
  const lastYm = addMonth(ym, -1)
  const canEnd = !isUnscheduled(item) && fixedPaidBefore(item, ym)

  const remove = (endYm) => {
    onClose()
    // 保存できなかった知らせは ToastHost が出す。一覧を変えないだけでよい
    // （「元に戻す」のほうでも同じように失敗しうる）
    trySave(() => {
      const { list, undo } = removeItem({ id: item.id, cardId, lastYm: endYm })
      onDone(list)
      toastUndo(endYm ? `「${name}」の${ymLabel(ym)}以降を削除しました` : `「${name}」を削除しました`,
        () => trySave(() => onDone(undo())))
    })
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontSize: 16 }}>「{name}」を削除しますか？</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary">
          {canEnd
            ? `解約した場合は「${ymLabel(ym)}以降を削除」を選択してください。過去の月の合計は変わりません。`
            : '過去の支払いがないため、すべて削除します。'}
        </Typography>
      </DialogContent>
      <DialogActions sx={{ flexDirection: 'column', alignItems: 'stretch', gap: 1, px: 3, pb: 2, '& > :not(style)': { ml: 0 } }}>
        {canEnd && (
          <Button variant="contained" disableElevation sx={{ minHeight: 40 }} onClick={() => remove(lastYm)}>
            {ymLabel(ym)}以降を削除
          </Button>
        )}
        <Button color="error" variant={canEnd ? 'text' : 'contained'} disableElevation sx={{ minHeight: 40 }} onClick={() => remove()}>
          {canEnd ? '過去の月も含めて削除' : '削除する'}
        </Button>
        <Button color="inherit" sx={{ minHeight: 40 }} onClick={onClose}>キャンセル</Button>
      </DialogActions>
    </Dialog>
  )
}
