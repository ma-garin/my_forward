import { Capacitor, registerPlugin } from '@capacitor/core'

/**
 * 通知取得ブリッジ。
 *
 * Android アプリとして動いているときだけ実体があり、GitHub Pages の Web 版では
 * 何も存在しない。呼び出し側で毎回分岐を書かずに済むよう、ここで吸収する。
 */
const NotificationCapture = registerPlugin('NotificationCapture')

/** ネイティブ（Android アプリ）として動いているか */
export const isNativeApp = () => Capacitor.isNativePlatform()

/** 通知取得が使える環境か（Web 版では常に false） */
export const isCaptureAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NotificationCapture')

export async function isPermissionGranted() {
  if (!isCaptureAvailable()) return false
  try {
    const { granted } = await NotificationCapture.isPermissionGranted()
    return !!granted
  } catch {
    return false
  }
}

export async function openPermissionSettings() {
  if (!isCaptureAvailable()) return
  try {
    await NotificationCapture.openPermissionSettings()
  } catch {
    // 設定画面が開けなくても、画面の案内は残るので握りつぶす
  }
}

/** 記録された通知を新しい順で返す */
export async function getRecords() {
  if (!isCaptureAvailable()) return []
  try {
    const { records } = await NotificationCapture.getRecords()
    return Array.isArray(records) ? records : []
  } catch {
    return []
  }
}

/**
 * アプリを開いている間に通知を記録したら fn を呼ぶ。
 *
 * 開いている間に届いた通知のほか、切れていた受け取りがつながって、通知欄に残っていた
 * 通知を拾い直したときにも来る（つながるのは開いてから少しあとで、開いた瞬間の
 * getRecords には間に合わない）。getRecords 自身が拾い直したときには来ない。
 * @returns {() => void} 聞くのをやめる
 */
export function onRecorded(fn) {
  if (!isCaptureAvailable()) return () => {}
  const listening = NotificationCapture.addListener('recorded', fn)
  return () => { listening.then((h) => h.remove()) }
}

export async function clearRecords() {
  if (!isCaptureAvailable()) return
  try {
    await NotificationCapture.clearRecords()
  } catch {
    // 失敗しても画面側は再読み込みで整合が取れる
  }
}

/** 設定画面で表示を絞り込む送り主（空配列＝すべて表示）。記録は絞らない */
export async function getAllowedPackages() {
  if (!isCaptureAvailable()) return []
  try {
    const { packages } = await NotificationCapture.getAllowedPackages()
    return Array.isArray(packages) ? packages : []
  } catch {
    return []
  }
}

export async function setAllowedPackages(packages) {
  if (!isCaptureAvailable()) return
  try {
    await NotificationCapture.setAllowedPackages({ packages })
  } catch {
    // 同上
  }
}
