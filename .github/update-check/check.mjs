// 配った APK そのものを、前の版からの更新で確かめる（確認用。main には入れない）。
//   node check.mjs <前の版の apk> <前の版の番号> <新しい版の apk> <新しい版の番号> [架空データの json]
// アプリの中も外も、画面に出ている文字だけを頼りに押す（配布用のビルドには手を入れない）。
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { diffData, diffRecords, records } from './compare.mjs'

const ADB = process.env.ADB ?? `${process.env.ANDROID_HOME}/platform-tools/adb`
const APP = 'com.magarin.myforward'
const [fromApk, fromCode, toApk, toCode, seedFile] = process.argv.slice(2)
const SEED = seedFile ? JSON.parse(readFileSync(seedFile, 'utf8')) : null
const LABEL = `${fromCode}${SEED ? 'data' : ''}`
// まだ配っていない版を確かめるとき（署名が違うので、アプリの中からは更新できない）
const NOT_PUBLISHED = process.env.NOT_PUBLISHED === '1'
const FILES = /documentsui$/
const INSTALLER = /packageinstaller$/

const adb = (args, timeout = 60_000) =>
  execFileSync(ADB, args, { maxBuffer: 1 << 28, timeout, stdio: ['ignore', 'pipe', 'pipe'] })
const shell = (cmd) => adb(['shell', cmd]).toString()
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const now = () => new Date().toISOString().slice(11, 19)

// ─── 画面を読む ───

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const plain = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&(\w+);/g, (m, k) => ENTITY[k] ?? m)

/** 今の画面にある部品。読めなければ空 */
function nodes() {
  let xml = ''
  try {
    shell('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml')
    xml = adb(['exec-out', 'cat /sdcard/ui.xml']).toString()
  } catch { return [] }
  return [...xml.matchAll(/<node ([^>]*)>/g)].map(([, attrs]) => {
    const get = (key) => plain((new RegExp(`(?:^| )${key}="([^"]*)"`).exec(attrs) ?? [])[1] ?? '')
    const [l, t, r, b] = (get('bounds').match(/-?\d+/g) ?? [0, 0, 0, 0]).map(Number)
    return {
      name: (get('text') || get('content-desc')).trim(), id: get('resource-id'), pkg: get('package'),
      button: get('clickable') === 'true' || /Button$/.test(get('class')), enabled: get('enabled') !== 'false',
      x: (l + r) >> 1, y: (t + b) >> 1, w: r - l, h: b - t,
    }
  })
}

const texts = (list) => list.map((n) => n.name).filter(Boolean)

/** 条件に合うまで画面を読み直す */
function until(what, find, seconds = 45) {
  const end = Date.now() + seconds * 1000
  let last = []
  for (;;) {
    last = nodes()
    const found = find(last)
    if (found) return found
    if (Date.now() > end) throw new Error(`${seconds} 秒待っても、${what}。画面: ${texts(last).join(' / ').slice(0, 900)}`)
    sleep(500)
  }
}

const shows = (text) => (list) => list.some((n) => n.name.includes(text))
const waitFor = (text, seconds) => until(`「${text}」が出ない`, shows(text), seconds)

/** 文字で探して押す。画面の外なら送る */
function tap(label, match = (name) => name === label || name.startsWith(label)) {
  let scrolls = 0
  const target = until(`「${label}」を押せない`, (list) => {
    const named = list.filter((n) => n.enabled && match(n.name))
    const hits = named.filter((n) => n.button)
    // 押せる部品に名前が付かず、中の文字だけが読めることがある
    const hit = hits.find((n) => n.name === label) ?? hits[0] ?? named.find((n) => n.name === label)
    if (hit && hit.w > 8 && hit.h > 8 && hit.y > 60 && hit.y < 1500) return hit
    if (scrolls++ < 6) shell('input swipe 360 1150 360 650 250')
    return null
  })
  shell(`input tap ${target.x} ${target.y}`)
  console.log(`${now()} 押した: ${target.name}`)
}

/** 下へ送りながら探す */
function find(text) {
  let scrolls = 0
  return until(`「${text}」が見つからない`, (list) => {
    if (shows(text)(list)) return true
    if (scrolls++ < 8) shell('input swipe 360 1150 360 650 250')
    return null
  })
}

function tapId(id, pkg, what) {
  const target = until(what, (list) => list.find((n) => n.id === id && pkg.test(n.pkg) && n.enabled), 60)
  shell(`input tap ${target.x} ${target.y}`)
  console.log(`${now()} 押した: ${target.name}（${target.pkg}）`)
}

mkdirSync('shots', { recursive: true })
function shot(name) {
  sleep(600)
  try {
    writeFileSync(`shots/e2e-${LABEL}-${name}.png`, adb(['exec-out', 'screencap', '-p']))
  } catch (e) { console.log('画面を撮れない', e.message) }
}

// ─── 端末の操作 ───

const launch = () => shell(`am start -W -n ${APP}/.MainActivity`)
const home = () => { shell('input keyevent KEYCODE_HOME'); sleep(1500) }
const notify = (tag, shop, amount) =>
  shell(`cmd notification post -t MyJCB ${tag} '【カード名称】JCB【利用金額】${amount}円【利用先】${shop}'`)
const installed = () => {
  const d = shell(`dumpsys package ${APP}`)
  const pick = (re) => (re.exec(d) ?? [])[1]?.trim()
  return { code: pick(/versionCode=(\d+)/), first: pick(/firstInstallTime=(.*)/), debuggable: /DEBUGGABLE/.test(d) }
}

/** GitHub の答えを、エミュレータと同じ回線（この機械）から見る。断られているのか、つながらないだけなのかを見分ける */
const seenFromHere = () => execFileSync(process.execPath, ['-e', `
  fetch('https://api.github.com/repos/ma-garin/my_forward/releases/latest').then(
    (r) => console.log(r.status, '別の場所からの読み取り=' + r.headers.get('access-control-allow-origin'),
      '残りの回数=' + r.headers.get('x-ratelimit-remaining')),
    (e) => console.log('例外', e.cause?.code ?? e.message))`], { timeout: 30_000 }).toString().trim()

/** 端末の側から見たつながり。名前を引けるか、Android が「つながっている」とみなしているか、WebView が何で断られたか */
const seenFromPhone = () => {
  const run = (cmd) => {
    try { return shell(cmd).trim().split('\n').slice(0, 4).join(' | ') || '（空）' } catch (e) { return `例外 ${String(e.stdout || e.message).trim().slice(0, 200)}` }
  }
  return [
    `名前: ${run('ping -c 1 -W 3 api.github.com 2>&1 | head -1')}`,
    `つながり: ${run("dumpsys connectivity | grep -oE 'VALIDATED|PARTIAL_CONNECTIVITY|everValidated[^ ]*' | sort | uniq -c")}`,
    `WebView: ${run("logcat -d | grep -E 'ERR_[A-Z_]+|net_error|Failed to load resource|CORS' | tail -3")}`,
  ].join('、')
}

// ─── 確かめる ───

// 同じ架空データを、手元のブラウザで 83 → 87 と開いたあとの中身。端末でも同じになるはず
const EXPECTED = seedFile ? JSON.parse(readFileSync(`${import.meta.dirname}/expected.json`, 'utf8')) : null
// 端末ごとの記録なので、書き出しに入らないキーと、画面の明暗で変わるキー
const DEVICE_ONLY = ['cc_auto_backup_at', 'cc_last_export_at', 'cc_theme_bg']

const results = []
function step(name, run) {
  const began = Date.now()
  let ok = true, note = ''
  try { note = run() ?? '' } catch (e) { ok = false; note = e.message; shot(`failed-${results.length + 1}`) }
  results.push({ ok, name, note })
  const took = ((Date.now() - began) / 1000).toFixed(0)
  console.log(`${now()} ${ok ? 'OK' : 'NG'} ${name}（${took} 秒）${note ? `: ${note}` : ''}`)
  return ok
}

// 押すところは id で探す。日本語にするのは、画面の写真を読みやすくするため
for (const pkg of ['com.google.android.documentsui', 'com.google.android.packageinstaller', 'com.android.packageinstaller']) {
  try { shell(`cmd locale set-app-locales ${pkg} --locales ja-JP`) } catch { /* 無い端末もある */ }
}
shell('settings put global package_verifier_enable 0; settings put global verifier_verify_adb_installs 0')
// キーボードが出ると、画面の下のボタンが動く
for (const ime of shell('ime list -s').split('\n').map((s) => s.trim()).filter(Boolean)) shell(`ime disable ${ime}`)

step(`前の版（${fromCode}）を入れて開く`, () => {
  adb(['install', fromApk], 180_000)
  shell(`cmd notification allow_listener ${APP}/${APP}.NotificationCaptureService`)
  shell(`appops set ${APP} REQUEST_INSTALL_PACKAGES allow; pm grant ${APP} android.permission.POST_NOTIFICATIONS || true`)
  launch()
  waitFor('支出一覧', 90)
  return `版 ${installed().code}`
})

/** 前の版はデバッグ版なので、WebView の中身を読み書きできる（配布版ではできない。そちらは「書き出す」で見る） */
const inApp = (js) => {
  adb(['forward', 'tcp:9333', `localabstract:webview_devtools_remote_${shell(`pidof ${APP}`).trim()}`])
  return execFileSync(process.execPath, [`${import.meta.dirname}/cdp.mjs`, '9333'],
    { input: js, timeout: 30_000, maxBuffer: 1 << 26 }).toString()
}
/** 4 つのタブを開いて撮る。描けなかった画面があれば止める */
function lookAtTabs(prefix) {
  for (const [tab, id] of [['家計', 'kakeibo'], ['支出一覧', 'list'], ['給与', 'salary'], ['クレカ', 'card']]) {
    tap(tab)
    sleep(2500)
    const seen = texts(nodes()).join(' / ')
    shot(`${prefix}-${id}`)
    if (/表示できませんでした/.test(seen)) throw new Error(`${tab}: ${seen.slice(0, 600)}`)
    if (/NaN|undefined|Infinity|Invalid Date/.test(seen)) throw new Error(`${tab} におかしな値: ${seen.slice(0, 600)}`)
  }
}
/** 更新のあとの家計タブの項目名。前の言い方が 1 つでも残っていれば止める */
const FORMER = /入った|出た|残った|使った額|ヶ月ぶん|まだ書き出して|いつの値か|から消す|からやめる/
// 収支の行は、手取りが分かるとき（全種類の架空データ）だけ出る
const WORDS = SEED ? ['収入', '支出', '収支'] : ['収入', '支出']
const lookAtWording = () => step(`家計タブの項目名が「${WORDS.join('・')}」で、前の言い方が残っていない`, () => {
  tap('家計')
  sleep(1500)
  shot('6-wording')
  const seen = {}
  until(`「${WORDS.join('・')}」がそろわない`, (list) => {
    for (const t of texts(list)) seen[t] = true
    if (WORDS.every((w) => seen[w])) return true
    shell('input swipe 360 1100 360 850 250')
    return null
  })
  const left = Object.keys(seen).filter((t) => FORMER.test(t))
  if (left.length) throw new Error(left.join(' / '))
  tap('クレカ')
  sleep(800)
})
let old = null
if (SEED) step(`${fromCode} に、保存されうる全種類の架空データを入れる`, () => {
  // 前の版は、知らせがオンで厳密な時刻の許可が無いと、開くたびに端末の設定画面が前に出て先へ進めない
  shell(`appops set ${APP} SCHEDULE_EXACT_ALARM allow`)
  inApp(`localStorage.clear(); const s = ${JSON.stringify(SEED)}; for (const k in s) localStorage.setItem(k, s[k]); localStorage.length`)
  sleep(8000) // 書き込みは数秒まとめてから端末に残る
  shell(`am force-stop ${APP}`)
  launch()
  waitFor('支出一覧', 90)
  lookAtTabs('0-before')
  old = JSON.parse(inApp('JSON.stringify({ ...localStorage })'))
  const gone = Object.keys(SEED).filter((k) => !(k in old))
  if (gone.length) console.log(`前の版が自分で消したキー: ${gone.join(', ')}`)
  return `${Object.keys(old).length} 種類のキー、支出と固定費 ${records(old).length} 件`
})
else step('カード利用の通知から 1 件登録する', () => {
  home()
  notify('a1', 'テスト店', '1,840')
  sleep(2500)
  launch()
  // 86 までは、受け取りがつながるのが開いたあとになると、開き直すまで出ない（87 で直した）
  let again = ''
  try { waitFor('テスト店', 20) } catch {
    again = '前の版なので、開き直してから出た'
    home()
    launch()
    waitFor('テスト店')
  }
  tap('登録', (name) => name === '登録' || name.endsWith('を登録'))
  waitFor('通知から追加')
  sleep(1000)
  shot('1-dialog')
  // 前の版では、項目名が空だと保存できない
  const save = until('「保存」が無い', (list) => list.find((n) => n.button && n.name === '保存'))
  if (!save.enabled) {
    const label = until('「項目名」が無い', (list) => list.find((n) => n.name === '項目名'))
    shell(`input tap ${label.x} ${label.y}`)
    sleep(500)
    shell('input text lunch')
  }
  tap('保存')
  until('登録が終わらない', (list) =>
    shows('1,840')(list) && !shows('未確定の支出')(list) && !shows('通知から追加')(list))
  shot('2-registered')
  return again
})

const before = installed()
sleep(6000) // 書き込みは数秒まとめてから端末に残る

let byApp = false
if (!NOT_PUBLISHED) step(`アプリの「更新を確認」から ${toCode} に更新する`, () => {
  tap('設定を開く')
  tap('アプリ情報')
  // だめなら、使う人と同じように押し直す
  const failed = []
  let answer
  for (let i = 0; i < 3 && answer?.name !== '更新'; i++) {
    if (i > 0) sleep(15_000)
    tap('更新を確認')
    sleep(3000)
    answer = until('更新の答えが返らない', (list) =>
      list.find((n) => n.button && n.enabled && n.name === '更新')
        ?? list.find((n) => /できませんでした|最新です|最新版です/.test(n.name)))
    if (answer.name !== '更新') {
      failed.push(answer.name)
      console.log(`${now()} ${answer.name}\n   同じ回線から見ると ${seenFromHere()}\n   端末から見ると ${seenFromPhone()}`)
    }
    shot(`3-update-found-${i + 1}`)
  }
  if (answer.name !== '更新') throw new Error(failed.join(' → '))
  shell(`input tap ${answer.x} ${answer.y}`)
  until('インストールの画面が出ない', (list) =>
    list.some((n) => INSTALLER.test(n.pkg) && n.id === 'android:id/button1' && n.enabled), 150)
  shot('4-installer')
  tapId('android:id/button1', INSTALLER, 'インストールの画面に確定ボタンが無い')
  const end = Date.now() + 120_000
  while (installed().code !== toCode) {
    if (Date.now() > end) throw new Error(`版が ${installed().code} のまま`)
    sleep(1500)
  }
  byApp = true
  sleep(1500)
  shot('5-installed')
  return failed.length ? `${failed.length + 1} 回目で見つかった（${failed.join(' → ')}）` : ''
})
if (!byApp) {
  step(`${toCode} を上から入れる${NOT_PUBLISHED ? '' : '（アプリの中からは更新できなかった）'}`, () => {
    adb(['install', '-r', toApk], 180_000)
    // 許可の無い端末（Android 14 以降の既定）に戻す。それでも設定画面が前に出ないこと
    shell(`appops set ${APP} SCHEDULE_EXACT_ALARM default`)
  })
}

step('更新のあとも、同じアプリとして入っている', () => {
  const after = installed()
  if (after.code !== toCode) throw new Error(`版が ${after.code}`)
  if (after.first !== before.first) throw new Error(`入れ直しになっている（${before.first} → ${after.first}）`)
  if (after.debuggable) throw new Error('debuggable になっている')
  return `版 ${before.code} → ${after.code}、最初に入れた日時は同じ（${after.first}）`
})

if (SEED) {
  step('更新のあと、4 つのタブがどれも開く', () => {
    home()
    shell(`am force-stop ${APP}`)
    // 許可の無い端末（Android 14 以降の既定）に戻す。それでも設定画面が前に出ないこと
    shell(`appops set ${APP} SCHEDULE_EXACT_ALARM default`)
    launch()
    waitFor('支出一覧', 90)
    sleep(3000)
    shot('6-after-update')
    lookAtTabs('6-tab')
  })
  step('知らせがオンのままでも端末の設定画面は開かず、締め日・支払日の予定が登録されている', () => {
    const front = /mResumedActivity|topResumedActivity/.exec(shell('dumpsys activity activities')) && shell("dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' | head -2").trim()
    if (!front.includes(APP)) throw new Error(`前に出ているのは ${front}`)
    const alarms = shell("dumpsys alarm | grep -c 'localnotifications.TimedNotificationPublisher' || true").trim()
    if (!(Number(alarms) > 0)) throw new Error(`予定が無い（${alarms}）`)
    return `端末の予定に ${alarms} 行`
  })
  lookAtWording()
  step('更新のあと、設定の各画面が開く', () => {
    tap('設定を開く')
    for (const name of ['カード設定', '給与設定', '給与履歴', '通知の取り込み', 'アプリ情報']) {
      tap(name)
      sleep(1500)
      const seen = texts(nodes()).join(' / ')
      if (/表示できませんでした|NaN|undefined|Invalid Date/.test(seen)) throw new Error(`${name}: ${seen.slice(0, 600)}`)
      shell('input keyevent KEYCODE_BACK')
      sleep(1000)
    }
    shell('input keyevent KEYCODE_BACK')
    sleep(1000)
  })
  step('「書き出す」で保存したファイルに、更新前の中身が 1 つも欠けずに入っている', () => {
    tap('設定を開く')
    tap('データ管理')
    tap('書き出す')
    until('「ファイル」が開かない', (list) => list.some((n) => FILES.test(n.pkg)))
    tapId('android:id/button1', FILES, '「ファイル」に保存ボタンが無い')
    waitFor('保存しました')
    shot('9-saved')
    const name = shell('ls /sdcard/Download').split('\n').map((x) => x.trim())
      .find((x) => /^myforward_backup_.*\.json$/.test(x))
    if (!name) throw new Error('ダウンロードに無い')
    const file = JSON.parse(adb(['exec-out', `cat '/sdcard/Download/${name}'`]).toString())
    const d = diffData(old, file.data), r = diffRecords(old, file.data)
    console.log(`同じ ${d.same.length}、変わった ${d.changed.length}、無い ${d.missing.length}、増えた ${d.added.length}`)
    console.log(`無い: ${d.missing.join(', ') || 'なし'}`)
    console.log(`増えた: ${d.added.join(', ') || 'なし'}`)
    for (const x of d.changed) console.log(`変わった ${x.key}\n   ${x.diff.join('\n   ')}`)
    console.log(`記録 ${r.before} → ${r.after}。無くなった ${r.lost.length}、中身が変わった ${r.edited.length}、請求月が変わった ${r.moved.length}`)
    for (const k of ['lost', 'edited', 'moved']) for (const x of r[k]) console.log(`   ${k}: ${x}`)
    if (r.lost.length || r.edited.length) throw new Error(`支出の記録が欠けたか変わった: ${[...r.lost, ...r.edited].join(', ')}`)
    // 手元で確かめた結果と、キーごとに突き合わせる
    const pick = (data) => Object.fromEntries(Object.entries(data).filter(([k]) => !DEVICE_ONLY.includes(k)))
    const e = diffData(pick(EXPECTED), pick(file.data))
    for (const x of e.changed) console.log(`手元の結果と違う ${x.key}\n   ${x.diff.join('\n   ')}`)
    if (e.missing.length || e.added.length || e.changed.length) {
      throw new Error(`手元の結果と違う。無い: ${e.missing.join(', ') || 'なし'}、余分: ${e.added.join(', ') || 'なし'}、中身: ${e.changed.map((x) => x.key).join(', ') || 'なし'}`)
    }
    return `${name}。${Object.keys(pick(file.data)).length} 種類のキーが手元の結果と同じ。支出と固定費 ${r.before} → ${r.after} 件（欠け 0、請求月の置き直し ${r.moved.length} 件）`
  })
  step('前の版が自動で取った控えが、更新のあとの一覧に出る', () => {
    find('自動バックアップ（最新')
    shot('9-auto-backup')
    return texts(nodes()).find((t) => t.includes('自動バックアップ（最新'))
  })
} else {
step('更新のあとも、記録が残っている', () => {
  home()
  shell(`am force-stop ${APP}`)
  launch()
  const list = until('使用額に出ない', (l) => shows('使用額')(l) && shows('1,840')(l) && l, 90)
  if (shows('未確定の支出')(list)) throw new Error('登録した記録が消えて、未確定に戻っている')
  shot('6-after-update')
})

step('更新のあと、4 つのタブがどれも開く', () => {
  tap('支出一覧')
  find('テスト店')
  shot('6-tab-list')
  tap('家計')
  waitFor('収支サマリー')
  shot('6-tab-kakeibo')
  tap('給与')
  waitFor('手取り')
  shot('6-tab-salary')
  tap('クレカ')
  waitFor('使用額')
})

lookAtWording()

step('更新のあとも、通知の取り込みの許可が残っている', () => {
  home()
  notify('a2', '更新後の店', '2,500')
  sleep(2500)
  launch()
  waitFor('未確定の支出')
  waitFor('更新後の店')
  shot('7-inbox')
})

step('アプリを開いたまま届いた通知が、開き直さなくても出る', () => {
  notify('a3', '開いている間の店', '3,100')
  waitFor('開いている間の店', 30)
  shot('7-inbox-live')
})

step('「書き出す」で「ファイル」が開き、保存できる', () => {
  tap('設定を開く')
  tap('データ管理')
  tap('書き出す')
  until('「ファイル」が開かない', (list) => list.some((n) => FILES.test(n.pkg)))
  shot('8-files')
  tapId('android:id/button1', FILES, '「ファイル」に保存ボタンが無い')
  waitFor('保存しました')
  shot('9-saved')
  const name = shell('ls /sdcard/Download').split('\n').map((s) => s.trim())
    .find((s) => /^myforward_backup_.*\.json$/.test(s))
  if (!name) throw new Error('ダウンロードに無い')
  const body = adb(['exec-out', `cat '/sdcard/Download/${name}'`]).toString()
  JSON.parse(body)
  // 受信箱の控えではなく、登録した変動費として入っていること
  if (!/cc_var_jcb_\d{4}-\d{2}[^\]]{0,600}テスト店/.test(body)) throw new Error('前の版で登録した記録が入っていない')
  return `${name} ${Buffer.byteLength(body)} バイト。前の版で登録した記録が入っている`
})

step('前に書き出したファイルを選んで上書きすると、中身が新しくなる', () => {
  const files = () => shell('ls /sdcard/Download').split('\n').map((s) => s.trim())
    .filter((s) => /^myforward_backup_.*\.json$/.test(s))
  const read = (name) => adb(['exec-out', `cat '/sdcard/Download/${name}'`]).toString()
  const names = files()
  const old = read(names[0])
  // 1 回目の「保存しました」が消えてから押す。残っていると、2 回目の知らせと見分けられない
  until('前の知らせが消えない', (list) => list.length > 0 && !shows('保存しました')(list))
  tap('書き出す')
  // 下の名前の欄にも同じ形の名前が出るので、一覧のほうを押す
  const file = until('前に書き出したファイルが一覧に無い', (list) =>
    list.find((n) => FILES.test(n.pkg) && n.name === names[0] && n.y < 1300))
  shell(`input tap ${file.x} ${file.y}`)
  sleep(1000)
  shot('10-overwrite')
  tapId('android:id/button1', FILES, '「ファイル」に保存ボタンが無い')
  const ok = until('上書きの確認が出ない', (list) => list.find((n) => FILES.test(n.pkg) && n.name === 'OK'))
  shot('11-confirm')
  shell(`input tap ${ok.x} ${ok.y}`)
  waitFor('保存しました')
  shot('12-overwritten')
  const body = read(names[0])
  JSON.parse(body)
  if (files().length !== names.length) throw new Error(`別のファイルができている: ${files().join(' / ')}`)
  if (body === old) throw new Error('中身が前のまま')
  if (!/cc_var_jcb_\d{4}-\d{2}[^\]]{0,600}テスト店/.test(body)) throw new Error('登録した記録が入っていない')
  return `${names[0]} ${Buffer.byteLength(old)} → ${Buffer.byteLength(body)} バイト`
})

}

step('アプリが落ちていない', () => {
  const crash = shell('logcat -d -v raw -s AndroidRuntime:E')
  if (crash.includes(APP)) throw new Error(crash.trim().slice(0, 1500))
})

console.log('\n結果')
for (const r of results) console.log(`${r.ok ? 'OK' : 'NG'}\t${r.name}\t${r.note}`)
process.exit(results.every((r) => r.ok) ? 0 : 1)
