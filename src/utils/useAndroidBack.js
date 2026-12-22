import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'

/**
 * Android の戻るキーの扱い。
 *
 * Capacitor 8 の Android には戻るキーの処理が入っていない。何もしないと
 * アクティビティがそのまま終了するので、支出追加や設定を開いていても
 * アプリごと閉じてしまう（history.pushState はブラウザでしか効かない）。
 *
 * 横取りするのは「自分で閉じる画面が開いているとき」だけにする。
 * 何も開いていなければシステムに任せる。Android 12 以降、ルートでの戻るは
 * アプリを終了せずタスクを背面に送るのが標準で、Android 16 では予測型戻るの
 * アニメーションも付く。ここで finish すると状態が消え、その動きも出ない。
 */

const isNative = () => Capacitor.isNativePlatform()

// 積んだ画面があるか。初期表示の履歴には state が無いので、それで判別できる。
const hasScreen = () => !!window.history.state

function syncBackHandler() {
  if (!isNative()) return
  App.toggleBackButtonHandler({ enabled: hasScreen() }).catch(() => {
    // 戻るの制御に失敗しても画面操作は続けられるので握りつぶす
  })
}

/**
 * 閉じられる画面を開くときは必ずこれを通す。
 * 履歴とシステム側の戻るの扱いを一致させるため、pushState を直接呼ばない。
 */
export function pushScreen(state) {
  window.history.pushState(state, '')
  syncBackHandler()
  listeners.forEach((fn) => fn())
}

// 画面を積んだことは popstate では分からないので、pushScreen からも知らせる
const listeners = new Set()
function subscribe(fn) {
  listeners.add(fn)
  window.addEventListener('popstate', fn)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('popstate', fn)
  }
}

/** その画面（履歴の state の名前。'addExpenseOpen' など）が開いているか */
export const useScreenOpen = (name) => useSyncExternalStore(subscribe, () => !!window.history.state?.[name])

// 開いているダイアログの数と、閉じたダイアログの段を戻している最中か
let openDialogs = 0
let leaving = false

/**
 * ダイアログを開いている間、履歴を 1 段だけ積む。積まないと、戻るで下の画面（検索など）の
 * 段が無くなり、手前のダイアログごと閉じてしまう。
 *
 * 下の画面の印は残したまま積むので、下の画面は自分の段がまだあると分かる。
 *
 * @param {boolean} open
 * @param {() => void} onBack 戻るで閉じる
 */
export function useDialogStep(open, onBack) {
  const onBackRef = useRef(onBack)
  useEffect(() => { onBackRef.current = onBack })

  useEffect(() => {
    if (!open) return
    openDialogs += 1
    // 前のダイアログの段を戻している最中（戻るは遅れて効く）なら、その段は使えない
    if (leaving || !window.history.state?.dialogOpen) {
      pushScreen({ ...window.history.state, dialogOpen: true })
    }
    const onPop = () => { if (!window.history.state?.dialogOpen) onBackRef.current() }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      openDialogs -= 1
      // 画面の「閉じる」で閉じたときは、積んだ段を自分で片づける。すぐ次のダイアログが
      // 開くこともあるので（編集 → 固定費のやめ方）、開かないと分かってから戻る
      setTimeout(() => {
        if (openDialogs > 0 || leaving || !window.history.state?.dialogOpen) return
        leaving = true
        window.addEventListener('popstate', () => { leaving = false }, { once: true })
        window.history.back()
      }, 0)
    }
  }, [open])
}

export function useAndroidBack() {
  useEffect(() => {
    if (!isNative()) return

    let handle
    let cancelled = false
    // 有効にしているのは画面が開いているときだけなので、戻れる前提でよい
    App.addListener('backButton', () => window.history.back()).then((h) => {
      if (cancelled) h.remove()
      else handle = h
    })

    const onPop = () => syncBackHandler()
    window.addEventListener('popstate', onPop)
    syncBackHandler()

    return () => {
      cancelled = true
      handle?.remove()
      window.removeEventListener('popstate', onPop)
    }
  }, [])
}
