/**
 * 法令で決まる定数。年度で変わるので、ここに年度付きで置く。
 *
 * 画面や計算式の側に数字を書かない。改正のたびに直す場所が散らばる
 * （令和8年分のまま放置すると、2027年1月の給与から所得税が毎月ずれる）。
 *
 * 照合のしかた（確認日 2026-12-22）:
 *   国税庁・厚労省のサイトを直接開けなかったため、それらの表を引用している
 *   解説どうしを突き合わせ、計算例で検算した。「未照合」と書いたものは
 *   根拠から導いただけで、資料との突き合わせが済んでいない。
 */

// ─── 段階表の読み方 ──────────────────────────────────────

const INF = Infinity
const stepFor = (value, steps) => steps.find((s) => value <= s.upTo)
// 率は百分率の整数で持つ。小数だと 0.3 × 200,000 が端数を持って切り上がる
const amountOf = (value, step, round = Math.ceil) =>
  step.flat ?? round((value * step.pct) / 100 + step.add)

// ─── 給与の源泉徴収（月額表・甲欄・電算機計算の特例）───────

/**
 * 令和8年分（〜2026-12 に支払う給与）
 * 国税庁「月額表の甲欄を適用する給与等に対する源泉徴収税額の電算機計算の特例について」
 */
const WITHHOLDING_R8 = {
  salary: [
    { upTo: 158333, flat: 54167 },
    { upTo: 299999, pct: 30, add: 6667 },
    { upTo: 549999, pct: 20, add: 36667 },
    { upTo: 708330, pct: 10, add: 91667 },
    { upTo: INF, flat: 162500 },
  ],
  basic: [
    { upTo: 2120833, flat: 48334 },
    { upTo: 2162499, flat: 40000 },
    { upTo: 2204166, flat: 26667 },
    { upTo: 2245833, flat: 13334 },
    { upTo: INF, flat: 0 },
  ],
}

/**
 * 令和9年分（2027-01 以降に支払う給与）
 * https://www.nta.go.jp/publication/pamph/gensen/zeigakuhyo2027/data/denshi_01.pdf
 * 数値は次の解説で照合: https://www.issoh.co.jp/column/details/11711/
 * 検算: 社会保険料控除後 300,000 円・扶養 0 人 → 7,740 円
 *       https://jimuhyou.net/zeigakuhyo-r9/
 *
 * 基礎控除の 2,120,833 円超の 4 段は令和8年分と同じ額とした（未照合。区切りも
 * 額も年額 48 万・32 万・16 万円から決まり、今回の改正で変わっていないため）。
 */
const WITHHOLDING_R9 = {
  salary: [
    { upTo: 169444, flat: 57500 },
    { upTo: 299999, pct: 30, add: 6667 },
    { upTo: 549999, pct: 20, add: 36667 },
    { upTo: 708330, pct: 10, add: 91667 },
    { upTo: INF, flat: 162500 },
  ],
  basic: [
    { upTo: 2120833, flat: 51667 },
    ...WITHHOLDING_R8.basic.slice(1),
  ],
}

/** 令和9年分の表に切り替わる、給与を支払う月 */
export const NEW_WITHHOLDING_YM = '2027-01'

/** @param {string} payYm 給与を支払う月（YYYY-MM）。表は支払日の年で決まる */
const withholdingTable = (payYm) => (payYm >= NEW_WITHHOLDING_YM ? WITHHOLDING_R9 : WITHHOLDING_R8)

/** 月の給与所得控除（1 円未満切上げ） */
export const monthlySalaryDeduction = (a, payYm) =>
  amountOf(a, stepFor(a, withholdingTable(payYm).salary))

/** 月の基礎控除 */
export const monthlyBasicDeduction = (a, payYm) =>
  amountOf(a, stepFor(a, withholdingTable(payYm).basic))

/**
 * 別表第四（課税給与所得に対する税額。復興特別所得税を含む）。
 * 2027 年から防衛特別所得税 1% が加わるが、復興特別所得税が 2.1% → 1.1% に
 * 下がるので合計の 2.1% は変わらない（表の率もそのまま）。
 * https://www.hfj.jp/zeimu/bouei-tokubetsu-shotokuzei-gensen/
 */
const MONTHLY_TAX = [
  { upTo: 162500, rate: 0.05105, minus: 0 },
  { upTo: 275000, rate: 0.10210, minus: 8296 },
  { upTo: 579166, rate: 0.20420, minus: 36374 },
  { upTo: 750000, rate: 0.23483, minus: 54113 },
  { upTo: 1500000, rate: 0.33693, minus: 130688 },
  { upTo: 3333333, rate: 0.40840, minus: 237893 },
  { upTo: INF, rate: 0.45945, minus: 408061 },
]

/** 課税給与所得 b に対する月の源泉徴収税額（10 円未満四捨五入） */
export function monthlyWithholdingTax(b) {
  const s = stepFor(b, MONTHLY_TAX)
  return Math.round((b * s.rate - s.minus) / 10) * 10
}

// ─── 雇用保険 ────────────────────────────────────────────

/**
 * 雇用保険料率（一般の事業・本人の負担ぶん。千分率）。from は給与の締め日がある月。
 * 4 月 1 日以降に最初に来る締め日の給与から、その年度の率になる。
 * 令和7・8年度: https://www.mhlw.go.jp/content/001692566.pdf
 *               https://jsite.mhlw.go.jp/yamagata-roudoukyoku/koyouhoken-20260316.html
 * 令和9年度は確認日の時点で決まっていないので、令和8年度の率を続けて使う。
 * 令和6年度以前の月も令和7年度の率で計算する（この頃の見込みは使っていない）
 */
const EMPLOYMENT_INSURANCE = [
  { from: '2026-04', permille: 5 },
  { from: '', permille: 5.5 },
]

/** 雇用保険料。ym は給与タブの月 */
export const employmentInsuranceFor = (gross, ym) =>
  Math.floor((gross * EMPLOYMENT_INSURANCE.find((r) => ym >= r.from).permille) / 1000)

// ─── 年額: 給与所得控除・基礎控除・所得税率 ────────────────

/**
 * 給与所得控除（年額）。year は所得の年（2026 = 令和8年分）
 * 令和8・9年分: https://www.obc.co.jp/360/list/post183
 *               https://kaishain-keisan.com/column/kyuyo-shotoku-kojo/
 * 令和10年分以降は確定した資料を確認できていないので令和9年分を使う（未照合）
 */
const UPPER_SALARY_STEPS = [
  { upTo: 3600000, pct: 30, add: 80000 },
  { upTo: 6600000, pct: 20, add: 440000 },
  { upTo: 8500000, pct: 10, add: 1100000 },
  { upTo: INF, flat: 1950000 },
]
const SALARY_DEDUCTION = [
  { from: 2026, steps: [{ upTo: 2200000, flat: 740000 }, ...UPPER_SALARY_STEPS] },
  { from: 2025, steps: [{ upTo: 1900000, flat: 650000 }, ...UPPER_SALARY_STEPS] },
  {
    from: 0,
    steps: [
      { upTo: 1625000, flat: 550000 },
      { upTo: 1800000, pct: 40, add: -100000 },
      ...UPPER_SALARY_STEPS,
    ],
  },
]

/** 新しい年から順に並んだ年度表から、その年の行を取る */
const forYear = (table, year) => table.find((t) => year >= t.from)

export const salaryDeductionFor = (income, year) =>
  Math.min(income, amountOf(income, stepFor(income, forYear(SALARY_DEDUCTION, year).steps), Math.floor))

/** 給与所得（給与収入 − 給与所得控除） */
export const salaryIncomeFor = (income, year) =>
  Math.max(0, income - salaryDeductionFor(income, year))

/**
 * 所得税の基礎控除（年額・合計所得金額で決まる）
 * 令和7年分: https://www.nta.go.jp/users/gensen/2025kiso/index.htm
 * 令和8・9年分: https://kaishain-keisan.com/column/kiso-kojo-r9/
 * 令和10年分以降は 1 つの解説でしか確認できていない（未照合）
 */
const HIGH_INCOME_BASIC = [
  { upTo: 24000000, flat: 480000 },
  { upTo: 24500000, flat: 320000 },
  { upTo: 25000000, flat: 160000 },
  { upTo: INF, flat: 0 },
]
const INCOME_TAX_BASIC = [
  { from: 2028, steps: [{ upTo: 1320000, flat: 990000 }, { upTo: 23500000, flat: 620000 }, ...HIGH_INCOME_BASIC] },
  {
    from: 2026,
    steps: [
      { upTo: 4890000, flat: 1040000 },
      { upTo: 6550000, flat: 670000 },
      { upTo: 23500000, flat: 620000 },
      ...HIGH_INCOME_BASIC,
    ],
  },
  {
    from: 2025,
    steps: [
      { upTo: 1320000, flat: 950000 },
      { upTo: 3360000, flat: 880000 },
      { upTo: 4890000, flat: 680000 },
      { upTo: 6550000, flat: 630000 },
      { upTo: 23500000, flat: 580000 },
      ...HIGH_INCOME_BASIC,
    ],
  },
  { from: 0, steps: HIGH_INCOME_BASIC },
]

export const incomeTaxBasicFor = (totalIncome, year) =>
  stepFor(totalIncome, forYear(INCOME_TAX_BASIC, year).steps).flat

/** 所得税の税率（課税所得で決まる）。百分率の整数で返す */
const INCOME_TAX_RATES = [
  { upTo: 1949999, pct: 5 },
  { upTo: 3299999, pct: 10 },
  { upTo: 6949999, pct: 20 },
  { upTo: 8999999, pct: 23 },
  { upTo: 17999999, pct: 33 },
  { upTo: 39999999, pct: 40 },
  { upTo: INF, pct: 45 },
]
export const incomeTaxRateFor = (taxable) => stepFor(taxable, INCOME_TAX_RATES).pct

/** 復興特別所得税（2027 年分からは防衛特別所得税との合計）を掛けた倍率 */
export const SURTAX_MULTIPLIER = 1.021

// ─── 住民税 ─────────────────────────────────────────────

/** 所得割の率（市区町村 6% + 都道府県 4%）。百分率の整数 */
export const RESIDENT_TAX_PCT = 10

/**
 * 均等割 4,000（市区町村 3,000 + 都道府県 1,000）と森林環境税 1,000。
 * 令和6年度から。復興特別税の上乗せ 1,000 は令和5年度で終わっている
 * https://www.city.fuchu.tokyo.jp/kurashi/zekin/shiminze/shinrinkankyouzei.html
 */
export const RESIDENT_TAX_PER_CAPITA = 4000
export const FOREST_TAX = 1000

/**
 * 住民税がかからない合計所得金額の上限（扶養なし。均等割も所得割も 0 円）。
 * https://www.city.edogawa.tokyo.jp/e013/kurashi/zeikin/juminzei/r9kaisei.html
 * （確認日 2026-12-22。令和8〜10年度とも所得 45 万円で変わらない）
 * 均等割の線は市区町村の級地で少し下がる（2 級地 41.5 万・3 級地 38 万円。
 * 記憶による値で未確認）。住んでいる級地は分からないので 1 級地の 45 万円で見る。
 */
export const RESIDENT_TAX_EXEMPT_INCOME = 450000

/** 住民税の基礎控除（合計所得金額で決まる）。所得税の引き上げ後も据え置き */
const RESIDENT_BASIC = [
  { upTo: 24000000, flat: 430000 },
  { upTo: 24500000, flat: 290000 },
  { upTo: 25000000, flat: 150000 },
  { upTo: INF, flat: 0 },
]
export const residentBasicFor = (totalIncome) => stepFor(totalIncome, RESIDENT_BASIC).flat

/**
 * 調整控除（所得税と住民税の人的控除の差を埋める税額控除）。
 * 人的控除差は基礎控除ぶんの 5 万円だけを見る（扶養などは対象外）。
 */
export const PERSONAL_DEDUCTION_GAP = 50000
export function adjustmentCredit(taxable, gap = PERSONAL_DEDUCTION_GAP) {
  if (taxable <= 0) return 0
  if (taxable <= 2000000) return Math.floor((Math.min(gap, taxable) * 5) / 100)
  return Math.max(2500, Math.floor(((gap - (taxable - 2000000)) * 5) / 100))
}

// ─── 社会保険（標準報酬月額）─────────────────────────────

/**
 * 健康保険の標準報酬月額 50 等級（千円）。[標準報酬月額, 報酬月額の下限]
 * 上限は次の等級の下限（未満）。
 * https://www.kenpo.gr.jp/opckenpo/contents/shikumi/h_ryou/hyou.html
 * https://keiri-tools.com/column/hyojun-hoshu-gakuhyo/
 */
const REWARD_ROWS = [
  [58, 0], [68, 63], [78, 73], [88, 83], [98, 93], [104, 101], [110, 107], [118, 114],
  [126, 122], [134, 130], [142, 138], [150, 146], [160, 155], [170, 165], [180, 175],
  [190, 185], [200, 195], [220, 210], [240, 230], [260, 250], [280, 270], [300, 290],
  [320, 310], [340, 330], [360, 350], [380, 370], [410, 395], [440, 425], [470, 455],
  [500, 485], [530, 515], [560, 545], [590, 575], [620, 605], [650, 635], [680, 665],
  [710, 695], [750, 730], [790, 770], [830, 810], [880, 855], [930, 905], [980, 955],
  [1030, 1005], [1090, 1055], [1150, 1115], [1210, 1175], [1270, 1235], [1330, 1295],
  [1390, 1355],
]

/** @type {{ grade: number, standard: number, lower: number, upper: number }[]} */
export const STANDARD_REWARD_GRADES = REWARD_ROWS.map(([standard, lower], i) => ({
  grade: i + 1,
  standard: standard * 1000,
  lower: lower * 1000,
  upper: REWARD_ROWS[i + 1] ? REWARD_ROWS[i + 1][1] * 1000 : INF,
}))

/** 厚生年金は健康保険の 4 等級を 1 等級として読む */
export const PENSION_GRADE_OFFSET = 3

/**
 * 厚生年金の上限等級（健康保険の等級で表す）。2027-09 から 3 段階で上がる
 * https://dosai.jp/news/kosei-nenkin-hyojun-hoshu-jogen-2027/
 */
const PENSION_CAPS = [
  { from: '2029-09', grade: 38 }, // 750,000
  { from: '2028-09', grade: 37 }, // 710,000
  { from: '2027-09', grade: 36 }, // 680,000
  { from: '', grade: 35 },        // 650,000
]
export const pensionCapGrade = (ym) => PENSION_CAPS.find((c) => ym >= c.from).grade

/** 厚生年金の本人負担（18.3% の折半） */
export const PENSION_RATE = 0.0915
