import { useState, useEffect } from 'react'
import { todayStr } from './date'

/**
 * タブを作り直しても残しておく画面の状態（見ている月・選んだカード・開閉）。
 *
 * タブは他のタブで保存が起きると作り直される。useState だけだと、家計タブで
 * 1 件直して戻るたびに、見ていた月も開いていた一覧も最初に戻っていた。
 *
 * 保存はしない（再読み込みで消える）。日付が変わったら忘れる。昨日見ていた月の
 * まま開くと、今日の記録を前の月に入れてしまう。
 */

const store = new Map()
let day = ''

function forgetIfNewDay() {
  const today = todayStr()
  if (day !== today) {
    store.clear()
    day = today
  }
}

export function useStickyState(key, initial) {
  const [value, setValue] = useState(() => {
    forgetIfNewDay()
    if (store.has(key)) return store.get(key)
    return typeof initial === 'function' ? initial() : initial
  })
  useEffect(() => {
    // 日付をまたいで開いたままの画面で選び直した値を、前の日のものとして捨てない
    forgetIfNewDay()
    store.set(key, value)
  }, [key, value])
  return [value, setValue]
}

/** バックアップの復元など、前の状態を引き継ぐと食い違うときに呼ぶ */
export const clearStickyState = () => store.clear()
