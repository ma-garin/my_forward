import { useCallback, useState } from 'react'
import { loadFixed, loadVar, removeVarItem, upsertFixedItem, upsertVarItem } from '../utils/ccStorage'
import { loadCategories, newId } from '../utils/finance'
import { toastUndo } from '../utils/toast'
import { trySave } from '../utils/trySave'
import { useDialogStep } from '../utils/useAndroidBack'
import ExpenseDialog from './ExpenseDialog'
import FixedDeleteDialog from './FixedDeleteDialog'

/**
 * 保存済みの内容に、画面で直した項目だけを重ねて保存する。
 * 行には表示用の値（累計・その月の支払日など）が混ざっているので、重ねる先は
 * 必ず読み直した元のデータにする。
 */
function saveExpense(target, payload) {
  const { _type: type, _cardId: fromCard, _ym } = target
  const { cardId: toCard = fromCard, scope, ...fields } = payload
  const list = type === 'fixed' ? loadFixed(fromCard) : loadVar(fromCard, _ym)
  const item = { id: target.id, ...list.find((x) => x.id === target.id), ...fields }
  if (type === 'fixed') {
    upsertFixedItem({ item, fromCard, toCard, viewYm: _ym, scope })
    return { type, item, cardId: toCard, ym: _ym }
  }
  const { ym } = upsertVarItem({ item, fromCard, fromYm: _ym, toCard })
  return { type, item, cardId: toCard, ym }
}

/**
 * カードをまたいで並べた支出（支出一覧・検索・カテゴリの内訳）の編集と削除。
 *
 * 画面ごとに保存の手順を書いていたときは、支出一覧で直すと振替の印が落ち、
 * 値上げの記録も引き落とし済みの印も付いてこなかった。
 *
 * 対象の行は、どこに入っているかを `_type`（'fixed' | 'var'）・`_cardId`・
 * `_ym`（請求月）で持つ。
 *
 * @param {() => void} onChanged 消した・戻したあとに呼ぶ（読み直す）
 * @param {(saved: { type, item, cardId, ym, message }) => void} onSaved 保存したあとに
 *   呼ぶ。cardId と ym は保存先の支払い元と請求月、message はそのまま知らせに使える文
 * @returns {{ edit: (target) => void, remove: (target) => void, editor: JSX.Element }}
 */
export function useExpenseEditor({ onChanged, onSaved }) {
  const [editing, setEditing] = useState(null)
  const [deletingFixed, setDeletingFixed] = useState(null)

  // 戻るでは、開いているダイアログだけを閉じる（下の検索などは残す）
  useDialogStep(!!editing || !!deletingFixed, () => {
    setEditing(null)
    setDeletingFixed(null)
  })

  const remove = useCallback((target) => {
    // 固定費は過去の月にも効いているので、解約か削除かを選んでもらう
    if (target._type === 'fixed') { setDeletingFixed(target); return }
    // 保存できなければ行は残る（知らせは ToastHost が出す）
    trySave(() => {
      const { undo } = removeVarItem({ id: target.id, cardId: target._cardId, ym: target._ym })
      onChanged()
      toastUndo(`「${target.name}」を削除しました`, () => trySave(() => { undo(); onChanged() }))
    })
  }, [onChanged])

  const isFixed = editing?._type === 'fixed'
  const editor = (
    <>
      {editing && (
        <ExpenseDialog
          open
          title={isFixed ? '固定費を編集' : '変動費を編集'}
          initial={editing}
          categories={loadCategories()}
          cardId={editing._cardId}
          isFixed={isFixed}
          viewYm={editing._ym}
          onClose={() => setEditing(null)}
          onSave={(payload) => onSaved({ ...saveExpense(editing, payload), message: '支出を更新しました' })}
          onDuplicate={(payload) => onSaved({
            ...saveExpense({ ...editing, id: newId() }, payload), message: '複製して追加しました',
          })}
          onDelete={() => remove(editing)}
        />
      )}
      <FixedDeleteDialog
        target={deletingFixed && { item: deletingFixed, cardId: deletingFixed._cardId }}
        ym={deletingFixed?._ym}
        onClose={() => setDeletingFixed(null)}
        onDone={onChanged}
      />
    </>
  )

  return { edit: setEditing, remove, editor }
}
