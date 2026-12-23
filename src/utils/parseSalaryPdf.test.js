import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { parseMultiplePdfs } from './parseSalaryPdf'

// pdf.js は偽物に差し替え、部品が取れないときの扱いだけを見る
const pdf = vi.hoisted(() => ({ open: null }))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: {},
  getDocument: (opts) => ({
    promise: Promise.resolve().then(() => pdf.open(opts)),
    destroy: async () => {},
  }),
}))

const items = [['2026年10月分 給与明細', 30, 20], ['差引支給額', 30, 60], ['200,000', 150, 60]]
  .map(([str, x, y]) => ({ str, transform: [1, 0, 0, 1, x, 800 - y], width: str.length * 9, height: 9 }))
const docOf = (getItems) => ({
  getPage: async () => ({
    getViewport: () => ({ height: 800 }),
    getTextContent: async () => ({ items: await getItems() }),
  }),
})
const files = (...names) => names.map((name) => ({ name, arrayBuffer: async () => new ArrayBuffer(1) }))

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('PDF を読む部品が取れないとき', () => {
  it('ワーカーが取れなければ、残りを試さず読み直しを求める', async () => {
    let opened = 0
    pdf.open = () => {
      opened += 1
      if (opened === 1) return docOf(async () => items)
      throw new Error('Setting up fake worker failed: "Failed to fetch dynamically imported module".')
    }
    const r = await parseMultiplePdfs(files('a.pdf', 'b.pdf', 'c.pdf'))
    expect(r).toMatchObject({ errors: [], needsReload: true })
    expect(r.salaries).toHaveLength(1)
    expect(opened).toBe(2)
  })

  it('文字コード表が取れなければ、「画像のみのPDF」と言わず読み直しを求める', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
    pdf.open = ({ BinaryDataFactory }) => docOf(async () => {
      // pdf.js は失敗しても文字を捨てて先へ進む
      await new BinaryDataFactory({}).fetch({ kind: 'cMapUrl', filename: '90ms-RKSJ-H.bcmap' }).catch(() => {})
      return []
    })
    expect(await parseMultiplePdfs(files('a.pdf'))).toMatchObject({ errors: [], needsReload: true })
  })
})

it('pdf.js の英語のエラーをそのまま見せない', async () => {
  pdf.open = () => { throw new Error('Bad end offset: 12') }
  expect(await parseMultiplePdfs(files('a.pdf'))).toMatchObject({ errors: ['a.pdf: 読み取れませんでした'], needsReload: false })
  pdf.open = () => docOf(async () => [])
  expect((await parseMultiplePdfs(files('a.pdf'))).errors[0]).toContain('画像のみのPDF')
})
