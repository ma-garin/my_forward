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

// ─── 段を積む・戻す ──────────────────────────────────────
//
// 履歴の state に持つもの
//   settings / searchOpen / addExpenseOpen … その段で開いている画面（呼ぶ側が渡す）
//   layer  … その段を積んだダイアログの番号
//   layers … その段までに開いているダイアログの番号ぜんぶ
// 画面は自分の印が、ダイアログは自分の番号が、今の段から消えたら閉じる。

// 開いているダイアログ・メニュー・電卓。後ろほど手前
let layers = []
// ページを読み直しても履歴は残る。前の番号と重ならないよう時刻から始める
let nextId = Date.now()
const isOpen = (id) => layers.some((l) => l.id === id)

// 自分で戻している途中なら、着いたと言える条件（戻るのは遅れて効く）
let arrived = null
// 戻っている間に頼まれたこと。先に積むと、いま戻している分がそれを取り消してしまう
const waiting = []
const whenStill = (fn) => { if (arrived) waiting.push(fn); else fn() }

const listeners = new Set()
function push(state) {
  window.history.pushState(state, '')
  syncBackHandler()
  // 積んだことは popstate では分からないので、ここから知らせる
  listeners.forEach((fn) => fn())
}

/**
 * 条件に合う段まで 1 段ずつ戻る。もう合っていれば何もしない。
 * until は、何も積んでいない段（state が null）では必ず真を返すこと。
 */
export const goBackUntil = (until) => whenStill(() => {
  if (until(window.history.state)) return
  arrived = until
  window.history.back()
})

/**
 * 閉じられる画面を開くときは必ずこれを通す。もうその画面の段にいれば積まない。
 * 履歴とシステム側の戻るの扱いを一致させるため、pushState を直接呼ばない。
 */
export const pushScreen = (state) => whenStill(() => {
  const now = window.history.state
  if (Object.keys(state).every((key) => now?.[key] === state[key])) return
  const below = (now?.layers ?? []).filter(isOpen)
  push(below.length > 0 ? { ...state, layers: below } : state)
})

/** 画面（state の名前）を、上に重なっているものごと閉じる。その画面の段が無ければ false */
export function leaveScreen(name) {
  if (!window.history.state?.[name]) return false
  goBackUntil((state) => !state?.[name])
  return true
}

const place = (layer) => whenStill(() => {
  if (layer.placed || !isOpen(layer.id)) return
  const state = window.history.state
  push({ ...state, layer: layer.id, layers: [...(state?.layers ?? []), layer.id] })
  layer.placed = true
})

/** 開いているものと段をそろえる */
function settle() {
  // 閉じたものの段が残っていると、次の「戻る」が何も起きない回になる
  goBackUntil((state) => !state?.layer || isOpen(state.layer))
  // 戻るを押しても閉じなかったもの（復元の途中など）は、まだ開いているので積み直す
  layers.forEach(place)
}

// 画面より先に受け取る。待たせていた分を積んでから見ないと、画面が閉じたと取り違える
window.addEventListener('popstate', () => {
  if (arrived && !arrived(window.history.state)) {
    window.history.back()
  } else {
    arrived = null
    while (!arrived && waiting.length > 0) waiting.shift()()
  }

  const kept = window.history.state?.layers ?? []
  layers.filter((l) => l.placed && !kept.includes(l.id)).reverse().forEach((l) => {
    l.placed = false
    l.onBack()
  })
  setTimeout(settle, 0)
})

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

/**
 * 開いている間だけ段を 1 つ積む。戻るで手前の 1 枚だけを閉じるため。
 * 画面からは呼ばない（ダイアログとメニューはテーマが、電卓は AmountField が使う）。
 *
 * @param {boolean} open
 * @param {() => void} onBack 戻るで閉じる
 */
export function useDialogStep(open, onBack) {
  const onBackRef = useRef(onBack)
  useEffect(() => { onBackRef.current = onBack })

  useEffect(() => {
    if (!open) return undefined
    const layer = { id: nextId++, placed: false, onBack: () => onBackRef.current() }
    layers.push(layer)
    place(layer)
    return () => {
      layers = layers.filter((l) => l !== layer)
      // すぐ次のダイアログが開くこともある（編集 → 固定費のやめ方）。開き終えてから片づける
      setTimeout(settle, 0)
    }
  }, [open])
}

/**
 * アプリの外枠で 1 回だけ使う。
 *
 * @param {(state: object) => boolean} restores ページを読み直しても開き直す画面の段か
 */
export function useAndroidBack(restores) {
  // 開いたまま読み直されると、もう無い画面やダイアログの段が履歴に残っている。
  // 残すと、最初の「戻る」が何も起きない回になる
  useEffect(() => {
    goBackUntil((state) => !state || (state.layer ? isOpen(state.layer) : restores(state)))
  }, [restores])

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
