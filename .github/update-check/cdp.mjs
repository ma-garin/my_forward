// 前の版（デバッグ版）の WebView で式を 1 つ評価し、結果の文字列を出す。式は標準入力から読む
const port = process.argv[2]
let expression = ''
for await (const chunk of process.stdin) expression += chunk
const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const page = pages.find((p) => p.type === 'page' && p.url.startsWith('https://localhost'))
if (!page) throw new Error(`アプリの画面が見つからない: ${JSON.stringify(pages).slice(0, 300)}`)
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((ok, ng) => { ws.onopen = ok; ws.onerror = () => ng(new Error('WebView につながらない')) })
const answer = new Promise((ok) => { ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) ok(m) } })
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
const r = await answer
ws.close()
if (r.error || r.result.exceptionDetails) throw new Error(JSON.stringify(r).slice(0, 500))
process.stdout.write(String(r.result.result.value))
