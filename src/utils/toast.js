/**
 * 画面の下に出す短い知らせ。どの画面から呼んでも同じ場所・同じ見た目で出す。
 *
 * 以前は画面ごとに Snackbar を持っていて、出る位置も文言もばらばらで、
 * 知らせの無い画面では保存に失敗しても何も出なかった。
 * 表示は App が 1 つだけ持つ ToastHost が受け持つ。
 */

const listeners = new Set()
let seq = 0

/**
 * @param {string} message
 * @param {object} [opts]
 * @param {'success'|'info'|'warning'|'error'} [opts.severity]
 * @param {{ label: string, onClick: () => void, undo?: boolean }} [opts.action] 「表示」など。
 *   消したものを戻すときは toastUndo を使う
 * @param {number|null} [opts.duration] ミリ秒。既定は 3 秒（action があれば 6 秒）。null は閉じるまで出す
 */
export function toast(message, { severity = 'success', action, duration = action ? 6000 : 3000 } = {}) {
  const t = { id: ++seq, message, severity, action, duration }
  listeners.forEach((fn) => fn(t))
  return t.id
}

/**
 * 消したあとの知らせ。確認ダイアログの代わりに、すぐ戻せるようにする。
 * undo の印があるものどうしは、続けて出たときに ToastHost が 1 つに束ねる。
 */
export const toastUndo = (message, undo) =>
  toast(message, { severity: 'info', action: { label: '元に戻す', onClick: undo, undo: true } })

export function onToast(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
