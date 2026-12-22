import { useReducer } from 'react'
import { loadSalaryMonth, saveSalaryMonth } from './finance'
import { toastUndo } from './toast'

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function insertAt(list, item, index) {
  if (list.some((x) => x.id === item.id)) return list
  return [...list.slice(0, index), item, ...list.slice(index)]
}

/**
 * その月の給与の読み書き（給与タブと給与設定で共通）。
 *
 * 画面に写しを持たず、保存されている内容をそのまま見せる。写しを持っていた
 * 頃は、項目ごとに「残り全部の値」を並べて保存していて、保存ボタンが要る欄と
 * 要らない欄が混ざっていた。
 *
 * 読むだけでは保存しない。変えた項目だけを渡せば、その場で保存する。
 */
export function useSalaryMonth(ym) {
  const [, reload] = useReducer((n) => n + 1, 0)
  const data = loadSalaryMonth(ym)

  /** @param {(current: object) => object} change 変える項目だけを返す */
  const update = (change) => {
    const current = loadSalaryMonth(ym)
    const next = { ...current, ...change(current) }
    // 同じ値で確定しただけなら書かない（その月の記録が増え、タブも作り直しになる）
    const saved = same(current, next) || saveSalaryMonth(ym, next)
    reload()
    return saved
  }

  const setFixed = (key, value) =>
    update((cur) => ({ fixed: { ...cur.fixed, [key]: value } }))

  /** 金額を消して 0 にする。間違えて押してもすぐ戻せるようにする */
  const clearFixed = (key, label) => {
    const before = data.fixed[key]
    if (setFixed(key, 0)) toastUndo(`${label}を消しました`, () => setFixed(key, before))
  }

  // listKey は 'payItems'（支給） / 'dedItems'（控除）
  const addItem = (listKey, item) =>
    update((cur) => ({ [listKey]: [...cur[listKey], item] }))

  const editItem = (listKey, id, fields) =>
    update((cur) => ({
      [listKey]: cur[listKey].map((x) => (x.id === id ? { ...x, ...fields } : x)),
    }))

  const removeItem = (listKey, id) => {
    const index = data[listKey].findIndex((x) => x.id === id)
    if (index < 0) return
    const item = data[listKey][index]
    if (update((cur) => ({ [listKey]: cur[listKey].filter((x) => x.id !== id) }))) {
      toastUndo(`「${item.label}」を消しました`, () =>
        update((cur) => ({ [listKey]: insertAt(cur[listKey], item, index) })))
    }
  }

  return { data, update, reload, setFixed, clearFixed, addItem, editItem, removeItem }
}
