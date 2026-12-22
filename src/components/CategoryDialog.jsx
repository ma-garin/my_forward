import { useEffect, useState } from 'react'
import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  IconButton, Stack, TextField, Typography,
} from '@mui/material'
import DeleteIcon from '@mui/icons-material/Delete'
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp'
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown'
import { loadCategories } from '../utils/finance'
import { onQuickAdd } from '../utils/quickAdd'
import { toastUndo } from '../utils/toast'
import { useDialogStep } from '../utils/useAndroidBack'

const ACTION_SX = { width: 40, height: 40, color: 'text.secondary' }

/**
 * カテゴリの追加・並べ替え・削除。
 *
 * onChange(next) は保存できたかを bool で返す。保存できなければ入力欄も一覧も
 * そのまま残す（失敗の知らせは ToastHost が出す）。
 */
export default function CategoryDialog({ open, onClose, categories, onChange }) {
  const [newCat, setNewCat] = useState('')
  const name = newCat.trim()
  const exists = categories.includes(name)

  // 戻るではこの画面だけを閉じる（下の「支出を追加」に打った内容は残す）
  useDialogStep(open, onClose)

  // 「支出を追加」の上で開いている間に共有などが届くと、入力画面が手前に開き直す。
  // 裏に残ると、入力画面の「閉じる」や保存がこちらの段を閉じるのに使われてしまう
  useEffect(() => (open ? onQuickAdd(() => {
    if (window.history.state?.addExpenseOpen) onClose()
  }) : undefined), [open, onClose])

  const handleAdd = () => {
    if (!name || exists) return
    if (onChange([...categories, name]) !== false) setNewCat('')
  }

  const handleDelete = (cat, i) => {
    if (onChange(categories.filter((c) => c !== cat)) === false) return
    toastUndo(`カテゴリ「${cat}」を削除しました`, () => {
      // 知らせが出ている間に足したカテゴリを消さないよう、今の一覧に差し戻す
      const now = loadCategories().filter((c) => c !== cat)
      onChange([...now.slice(0, i), cat, ...now.slice(i)])
    })
  }

  const handleMove = (i, dir) => {
    const next = [...categories]
    ;[next[i], next[i + dir]] = [next[i + dir], next[i]]
    onChange(next)
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ pb: 1 }}>カテゴリ管理</DialogTitle>
      <DialogContent sx={{ px: 2, pt: 0.5 }}>
        <Stack spacing={0}>
          {categories.map((cat, i) => (
            <Stack key={cat} direction="row" alignItems="center"
              sx={{ minHeight: 44, borderBottom: '1px solid var(--surface-muted)' }}>
              <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 14 }}>{cat}</Typography>
              <IconButton aria-label={`${cat}を上に移動`} onClick={() => handleMove(i, -1)} disabled={i === 0} sx={ACTION_SX}>
                <KeyboardArrowUpIcon sx={{ fontSize: 20 }} />
              </IconButton>
              <IconButton aria-label={`${cat}を下に移動`} onClick={() => handleMove(i, 1)} disabled={i === categories.length - 1} sx={ACTION_SX}>
                <KeyboardArrowDownIcon sx={{ fontSize: 20 }} />
              </IconButton>
              {/* 1 つも無いと支出を分けられず、次に開いたとき既定の一覧に戻ってしまう */}
              <IconButton aria-label={`${cat}を削除`} onClick={() => handleDelete(cat, i)} disabled={categories.length === 1}
                sx={{ ...ACTION_SX, color: 'error.main' }}>
                <DeleteIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Stack>
          ))}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
          削除しても、そのカテゴリで記録した支出は残ります
        </Typography>
        <Divider sx={{ my: 1.5 }} />
        <Stack direction="row" gap={1} alignItems="flex-start">
          <TextField
            size="small" placeholder="新しいカテゴリ" fullWidth
            value={newCat} onChange={(e) => setNewCat(e.target.value)}
            error={exists} helperText={exists ? '同じ名前のカテゴリがあります' : undefined}
            slotProps={{ htmlInput: { 'aria-label': '新しいカテゴリ' } }}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && handleAdd()}
          />
          <Button variant="contained" onClick={handleAdd} disabled={!name || exists} sx={{ minWidth: 56, minHeight: 40 }}>
            追加
          </Button>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ minHeight: 40 }}>閉じる</Button>
      </DialogActions>
    </Dialog>
  )
}
