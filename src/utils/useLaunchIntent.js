import { useEffect } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { App } from '@capacitor/app'
import { requestQuickAdd } from './quickAdd'
import { parseExpenseText } from './parseExpenseText'

/**
 * アプリの外からの起動を受ける。
 *
 * - ホーム画面のアイコン長押し → 「支出を追加」（myforward://add で入ってくる）
 * - 他アプリの共有シート → 文面から金額を拾って下書きにする
 *
 * 共有シートの文面は Capacitor が扱わない（Intent の EXTRA_TEXT を読む口が
 * 無い）ため、ネイティブ側に置いた SharedText プラグインが知らせてくる。
 *
 * Web（PWA）にも同じ入り口がある。マニフェストのショートカットが ?add=1 で
 * 開くので、そちらはクエリで受ける。共有シートは Web には無い。
 */

const SharedText = registerPlugin('SharedText')

const isNative = () => Capacitor.isNativePlatform()

const isAddUrl = (url) => typeof url === 'string' && url.startsWith('myforward://add')

/** PWA ショートカットから来たか。URL に残しておくと再読み込みで再び開くので消す */
function takeAddQuery() {
  const url = new URL(window.location.href)
  if (url.searchParams.get('add') !== '1') return false
  url.searchParams.delete('add')
  window.history.replaceState(window.history.state, '', url)
  return true
}

/**
 * アプリ版の入口は「新しく届いた」という通知 1 本だけにする。起動 URL を
 * 聞きにいく（getLaunchUrl）と、アプリが生きている間ずっと同じ答えが返り、
 * 画面が作り直されるたびに追加画面がまた開く。止まっていたときの起動も、
 * ネイティブ側（MainActivity）が同じ通知として 1 回だけ流す。
 *
 * @param {(open: () => void) => void} bringForward 開いている設定を閉じてクレカタブへ
 *   切り替えるなど、開く前の支度をして、済んだら open を呼ぶ。履歴を戻るのは遅れて
 *   効くので、支度が済むのを待てる形にしてある
 */
export function useLaunchIntent(bringForward) {
  useEffect(() => {
    let cancelled = false
    const handles = []

    // 外した直後に届いた分も捨てない。ネイティブ側は一度渡したら手放すので、
    // ここで捨てると共有した内容がどこにも残らない
    const open = (prefill) => {
      bringForward(() => requestQuickAdd(prefill))
    }

    const openFromText = (text) => {
      if (!text) return
      const { amount, name } = parseExpenseText(text)
      open({ amount: amount > 0 ? String(amount) : '', name })
    }

    if (takeAddQuery()) open({})
    if (!isNative()) return

    const add = (plugin, name, fn) => {
      plugin.addListener(name, fn)
        .then((h) => (cancelled ? h.remove() : handles.push(h)))
        .catch(() => { /* プラグインが無い版でも動くようにする */ })
    }

    add(App, 'appUrlOpen', ({ url }) => { if (isAddUrl(url)) open({}) })
    add(SharedText, 'sharedText', ({ text }) => openFromText(text))

    return () => {
      cancelled = true
      handles.forEach((h) => h.remove())
    }
  }, [bringForward])
}
