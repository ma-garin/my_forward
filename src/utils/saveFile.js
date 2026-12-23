import { App } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

/**
 * ファイルの書き出し。
 *
 * - saveFile     … 保存先を選んでもらって保存する。アプリ版は Android の「ファイル」が開き、
 *                  端末の中・SD カード・Google ドライブなどから選べる（SaveFilePlugin）
 * - shareFile    … メールや LINE など、ほかのアプリに渡す（アプリ版だけ）
 * - downloadFile … 何も聞かずに残す（Web 版だけ）
 *
 * アプリ版が共有だけだったときは、端末に保存する道が無かった。Android の共有シートに
 * 「ファイルに保存」は無く、並ぶのは受け取れるアプリだけ。Web のダウンロードも、
 * Capacitor の WebView には受け口が無く、押しても何も起きない。
 */

const PLUGIN = 'SaveFile'
const SaveFile = registerPlugin(PLUGIN)

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onerror = () => reject(new Error('ファイルの作成に失敗しました'))
  // data:...;base64,xxxx から本体だけ取り出す
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.readAsDataURL(blob)
})

export function downloadFile(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 100)
}

/** 保存先を選ぶ画面を出せるブラウザ（Chrome・Edge など）では選んでもらい、無ければダウンロードする */
async function saveInBrowser(blob, fileName) {
  let handle
  try {
    handle = await window.showSaveFilePicker?.({
      suggestedName: fileName,
      types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
    })
    if (handle) {
      const out = await handle.createWritable()
      await out.write(blob)
      await out.close()
      return 'saved'
    }
  } catch (e) {
    // 選ばずに閉じた
    if (!handle && e?.name === 'AbortError') return 'cancelled'
    console.warn('選択した場所に保存できないため、ダウンロードで保存します', e)
  }
  downloadFile(blob, fileName)
  return 'downloaded'
}

/** ネイティブ側に渡すファイルをキャッシュに書く。戻り値は共有に使う場所 */
async function writeToCache(blob, fileName) {
  const { uri } = await Filesystem.writeFile({
    path: fileName,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
  })
  return uri
}

async function share(url, fileName) {
  try {
    await Share.share({ title: fileName, url })
    return 'shared'
  } catch (e) {
    // 共有シートを閉じただけならエラー扱いにしない
    if (/cancel/i.test(e?.message ?? '')) return 'cancelled'
    throw e
  }
}

/** ネイティブ側の答え。verified = 書いたあとに読み返して、同じ中身だと確かめた */
const resultOf = ({ saved, verified }) => {
  if (!saved) return 'cancelled'
  return verified ? 'saved' : 'unverified'
}

async function saveOnDevice(blob, fileName) {
  const url = await writeToCache(blob, fileName)
  try {
    return resultOf(await SaveFile.save({ name: fileName }))
  } catch (e) {
    // 保存先を選ぶ画面の無い端末では、受け取れるアプリに渡す
    if (e?.code === 'NO_PICKER') return share(url, fileName)
    throw e
  }
}

let choosing = false

/**
 * 保存先を選んでもらって保存する。
 *
 * 選んでもらっている間にもう一度呼ばれても、何もしない。選ぶ画面が 2 枚重なると、
 * 書くものが 1 つしか無いので、あとの 1 枚で空のファイルができる。
 *
 * @returns {Promise<'saved'|'unverified'|'downloaded'|'shared'|'cancelled'>}
 *   unverified = 書き終えたが、読み返して確かめられなかった / cancelled = 保存していない
 */
export async function saveFile(blob, fileName) {
  if (choosing) return 'cancelled'
  choosing = true
  try {
    return await (Capacitor.isNativePlatform() ? saveOnDevice : saveInBrowser)(blob, fileName)
  } finally {
    choosing = false
  }
}

/** ほかのアプリに渡す。結果は 'shared' か 'cancelled' */
export const shareFile = async (blob, fileName) => share(await writeToCache(blob, fileName), fileName)

/**
 * 書き出しの間に、端末がこのアプリを落としたときの結果を受け取る。
 *
 * 保存先を選んでいる間なら、書き込みはネイティブ側が続きをやる。待っていた画面はもう
 * 無いので、結果はアプリが開き直したあとに 1 回だけ、別の知らせとして届く。
 * 書いている間なら続きは無いので、途中で止まったことを次に開いたときに聞く（tidy）。
 *
 * @param {(r: { result?: string, fileName?: string, error?: string }) => void} fn
 * @returns {() => void} 聞くのをやめる
 */
export function onRestoredSave(fn) {
  if (!Capacitor.isNativePlatform()) return () => {}
  const listening = App.addListener('appRestoredResult', ({ pluginId, success, data, error }) => {
    if (pluginId !== PLUGIN) return
    if (success) fn({ result: resultOf(data), fileName: data.name })
    else fn({ error: error?.message ?? '' })
  })
  SaveFile.tidy().then(({ error }) => { if (error) fn({ error }) }, (e) => console.warn('書き出しの後片付けに失敗しました', e))
  return () => { listening.then((h) => h.remove()) }
}
