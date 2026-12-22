// vitest の setupFiles から読まれる。どのテストも「空の localStorage・何も
// 描かれていない画面」から始まることをここで保証する（各テストに書かせると、
// 書き忘れた 1 つが次のテストの結果を変える）。
import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup, configure } from '@testing-library/react'

// 画面を丸ごと描くテストは、並列で回すと 1 秒では描き終わらないことがある
configure({ asyncUtilTimeout: 5000 })

// テストが時計を止めていても待てるよう、本物を控えておく
const realSetTimeout = globalThis.setTimeout

afterEach(async () => {
  // 先に画面を外す。順が逆だと、外れるときの保存が次のテストに残る
  cleanup()
  // 閉じたダイアログは、積んだ履歴を少し遅れて戻る（useDialogStep）。待たずに次へ
  // 進むと、次のテストで開いた画面を閉じてしまう
  // （何も残っていなくても 1 回は待つ。最後の片づけが、環境が無くなったあとに動く）
  const leftover = window.history.state !== null
  await new Promise((r) => { realSetTimeout(r, leftover ? 30 : 0) })
  if (leftover) window.history.replaceState(null, '')
  localStorage.clear()
  sessionStorage.clear()
})

// ─── jsdom に無い API ───────────────────────────────────
// 差し替えたいテストは自分で上書きできるよう、writable / configurable にする
const define = (target, name, value) => {
  if (typeof target[name] === 'function') return
  Object.defineProperty(target, name, { value, writable: true, configurable: true })
}

// 既定はどの条件にも当てはまらない端末（ライト・動きの抑制なし）
define(window, 'matchMedia', (query) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent: () => false,
}))

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return [] }
}
define(window, 'ResizeObserver', NoopObserver)
define(window, 'IntersectionObserver', NoopObserver)
define(Element.prototype, 'scrollIntoView', () => {})
define(Element.prototype, 'scrollTo', () => {})
// window.scrollTo は jsdom に「未実装」と言うだけの関数があるので、置き換える
Object.defineProperty(window, 'scrollTo', { value: () => {}, writable: true, configurable: true })
define(URL, 'createObjectURL', () => 'blob:test')
define(URL, 'revokeObjectURL', () => {})
define(navigator, 'vibrate', vi.fn(() => true))
