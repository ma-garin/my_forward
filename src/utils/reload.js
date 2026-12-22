import { createContext, useContext, useReducer, useSyncExternalStore } from 'react'

/**
 * 見えているタブに「記録を読み直して」と伝える合図。
 *
 * 「元に戻す」は、消した画面を離れてからも押せる。消した画面は自分の中しか描き直せない
 * ので、今見えているタブには App から伝える。タブを作り直して反映すると、入力中の追加画面や
 * 検索・開閉・スクロールまで失われる。
 *
 * 合図はタブごとに 1 つ持つ。全部のタブに伝えると、隠れているタブまで集計し直す
 * （隠れているタブは、次に開いたときに App が版数を見て作り直す）。
 */
export function createReloadSignal() {
  const listeners = new Set()
  let count = 0
  return {
    subscribe: (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    read: () => count,
    /** @returns {boolean} 受け取る画面があったか。無ければ呼ぶ側がタブを作り直す */
    fire: () => {
      count += 1
      listeners.forEach((fn) => fn())
      return listeners.size > 0
    },
  }
}

export const ReloadContext = createContext(createReloadSignal())

/**
 * 記録を読む画面が持つ「何回目の読み込みか」。rev を useMemo の依存に入れて読み、自分で
 * 保存したときは refresh を呼ぶ。App からの合図でも rev が進む。
 *
 * タブの中の一部だけが使うと、残りが古いまま「受け取った」ことになる。タブの本体で使う。
 *
 * @returns {[number, () => void]} refresh の参照は変わらない
 */
export function useReload() {
  const signal = useContext(ReloadContext)
  const told = useSyncExternalStore(signal.subscribe, signal.read)
  const [own, refresh] = useReducer((n) => n + 1, 0)
  return [told + own, refresh]
}
