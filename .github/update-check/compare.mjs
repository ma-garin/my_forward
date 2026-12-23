// 前の版の中身と、新しい版の中身を比べる（どちらも { キー: 文字列 }）
const parse = (s) => { try { return JSON.parse(s) } catch { return s } }
const short = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? '（無し）' : s.length > 60 ? `${s.slice(0, 60)}…` : s }
const idOf = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x.id : undefined)

function describe(a, b, path, out) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out
  if (Array.isArray(a) && Array.isArray(b)) {
    if ([...a, ...b].every((x) => idOf(x) !== undefined)) {
      const A = new Map(a.map((x) => [x.id, x])), B = new Map(b.map((x) => [x.id, x]))
      const gone = [...A.keys()].filter((k) => !B.has(k)), more = [...B.keys()].filter((k) => !A.has(k))
      if (gone.length) out.push(`${path} 無くなった id: ${gone.join(',')}`)
      if (more.length) out.push(`${path} 増えた id: ${more.join(',')}`)
      for (const [k, x] of A) if (B.has(k)) describe(x, B.get(k), `${path}[${k}]`, out)
      if (!gone.length && !more.length && [...A.keys()].join() !== [...B.keys()].join()) out.push(`${path} 並びが変わった`)
      return out
    }
    if (a.length !== b.length) out.push(`${path} 件数 ${a.length} → ${b.length}`)
    a.forEach((x, i) => { if (i < b.length) describe(x, b[i], `${path}[${i}]`, out) })
    return out
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) describe(a[k], b[k], `${path}.${k}`, out)
    return out
  }
  out.push(`${path} ${short(a)} → ${short(b)}`)
  return out
}

export function diffData(before, after) {
  const out = { same: [], changed: [], missing: [], added: [] }
  for (const k of Object.keys(before).sort()) {
    if (!(k in after)) out.missing.push(k)
    else {
      const d = describe(parse(before[k]), parse(after[k]), '', [])
      if (d.length) out.changed.push({ key: k, diff: d })
      else out.same.push(k)
    }
  }
  out.added = Object.keys(after).filter((k) => !(k in before)).sort()
  return out
}

/** 支出の記録を、どの月・どのカードに入っているかと一緒に並べる */
export function records(data) {
  const list = []
  for (const [k, raw] of Object.entries(data)) {
    const m = /^cc_(var)_(.+)_(\d{4}-\d{2})$/.exec(k) ?? (/^cc_(fixed)_(.+)$/.exec(k)?.[2] !== 'price_log' ? /^cc_(fixed)_(.+)$/.exec(k) : null)
    if (!m) continue
    const v = parse(raw)
    if (Array.isArray(v)) v.forEach((x) => list.push({ kind: m[1], card: m[2], ym: m[3] ?? '', ...x }))
  }
  return list
}

/** 1 件も欠けず、中身も同じかを記録ごとに見る。月が変わったものは別に返す */
export function diffRecords(before, after) {
  const key = (x) => `${x.kind}|${x.card}|${x.id}`
  // 29〜31 日締めは月末締めに読み替わり、記録が 1 ヶ月先へ動く。固定費の年月も同じだけ動くのが正しい
  const read = new Set((parse(before.cc_cards ?? '[]') ?? []).filter((x) => x.cutoffDay >= 29).map((x) => x.id))
  const next = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}` }
  const YM = ['startYm', 'endYm', 'baseYm', 'targetYm']
  const shifted = (x) => (x.kind === 'fixed' && read.has(x.card)
    ? { ...x, ...Object.fromEntries(YM.filter((k) => x[k]).map((k) => [k, next(x[k])])) } : x)
  const A = records(before).map(shifted), B = records(after)
  const byKey = new Map()
  B.forEach((x) => byKey.set(key(x), [...(byKey.get(key(x)) ?? []), x]))
  const lost = [], edited = [], moved = []
  for (const x of A) {
    const hits = byKey.get(key(x)) ?? []
    const { ym, ...rest } = x
    const hit = hits.find((y) => y.ym === ym) ?? hits[0]
    if (!hit) { lost.push(`${key(x)} ${ym}`); continue }
    const { ym: to, ...now } = hit
    const d = describe(rest, now, '', [])
    if (d.length) edited.push(`${key(x)}: ${d.join(' / ')}`)
    if (to !== ym) moved.push(`${key(x)} ${x.date ?? '日付なし'}: ${ym} → ${to}`)
  }
  return { before: A.length, after: B.length, lost, edited, moved }
}
