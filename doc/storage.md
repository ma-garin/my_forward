# localStorage キー完全リファレンス

書き込みは必ず `utils/storage.js` の `writeItem` / `writeJson` / `removeItem` を通す
（`localStorage.setItem` を直接呼ばない）。書けたかを bool で返し、書けたときだけ
データ版数を上げる。書けなかったときの知らせは `ToastHost` が出すので、画面ごとに
書かない。

## クレジットカード

| キー | 型 | 内容 | 読み書き関数 |
|------|---|------|------------|
| `cc_fixed_{cardId}` | `FixedItem[]` | カード固定費リスト。月を見せる画面は `fixedForYm(cardId, ym)`（その月に効いているものを、その月の金額で返す）で読む | `loadFixed(cardId)` / `upsertFixedItem` / `removeFixedItem` |
| `cc_var_{cardId}_{ym}` | `VarItem[]` | カード変動費（月別）。**日付の古い順**（`saveVar` が保存のたびにそろえる。呼ぶ側に任せると末尾に足すだけの経路ができ、一覧の日付がばらける）。請求月は日付とカードから毎回決め直す | `loadVar(cardId, ym)` / `upsertVarItem` / `removeVarItem` |
| `cc_billed_{cardId}_{ym}` | `string[]` | 引き落とし済みID | `loadBilled(cardId, ym)` / `saveBilled(cardId, ym, ids)` |
| `cc_limit_{cardId}` | `number` | 月間利用上限額 | `loadLimit(cardId)` / `saveLimit(cardId, v)` |
| `cc_cards` | `Card[]` | 支払い元（カード・電子マネー・現金）の**唯一の出どころ**。初回に `DEFAULT_CARD_LIST` を書く。`primary: true` の 1 枚が家計の月の区切り（`primaryCard()`）、`accountId` が引き落とし口座 | `loadCards()` / `saveCards(list)`（ccStorage.js） |
| `cc_cards_seeded_v2` | `'1'` | 既定の支払い元を入れた記録。これが立ったあとは既定を足し直さない（消したカードを復活させない） | 自動管理 |
| `cc_var_placed_v1` | `'1'` | 日付と違う請求月に入っていた変動費を、起動時に置き直した記録（1 回だけ） | 自動管理（`placeVarByDate`、ccStorage.js） |
| `cc_categories` | `string[]` | カテゴリ一覧 | `loadCategories()` / `saveCategories(list)` |
| `cc_statement_{cardId}_{ym}` | `number` | カード明細の請求額（突合に使う）。キーが無い＝未入力で、`0` 円の請求と区別する | `loadStatement(cardId, ym)` / `saveStatement(cardId, ym, v)`（statement.js） |
| `cc_category_budgets` | `{ [category: string]: number }` | カテゴリ別の月間予算 | `loadCategoryBudgets()` / `saveCategoryBudgets(map)` |
| `cc_salary_override` | `number` | 旧形式: 家計タブ・給与手動入力値 | 初回のみ月別キーへ移行 |
| `cc_salary_override_by_ym` | `{ [ym: string]: string }` | 月別の**手取り実績**（実際に振り込まれた額）。空文字は未記録で、`0` の実績と区別する | `loadSalaryOverride(ym)` / `saveSalaryOverride(v, ym)` |
| `cc_salary_override_migrated_v1` | `string` | 旧給与手動入力値の移行済みフラグ | 自動管理 |
| `cc_other_income_by_ym` | `{ [ym: string]: string }` | 月別のその他収入 | `loadOtherIncome(ym)` / `saveOtherIncome(v, ym)` |
| `cc_mf_income` | `{ [ym: string]: { salary?: { [mfId]: number }, other?: { [mfId]: number } } }` | マネーフォワードから取り込んだ収入の内訳。続きの月を足したときに合計し直すのに使う。手で直した額は上書きしない | `planIncome` / `applyImport`（mfImport.js） |
| `cc_summary_fixed` | `SummaryItem[]` | 家計タブ固定費内訳（家賃など、カード以外の固定費）。既定は空。カードの固定費と同じ「いつから・いつまで」を持つ。月を見せる画面は `summaryFixedForYm(ym)` で読む | `loadSummaryFixed()` / `upsertSummaryItem` / `removeSummaryItem` |
| `cc_summary_fixed_dropped` | `'0' \| '1'` | 以前の版が既定で入れていた固定費内訳を、一度も編集していない端末から外した印。`'1'` の間は家計タブで入れ直しを案内する | `summaryFixedDropped()` / `dismissSummaryFixedDropped()` |
| `cc_month_label_note` | `'0' \| string` | 家計タブの見出しを請求月に合わせた版へ、前の版から上げた月（YYYY-MM）。その月を例に、前の版の「12月」の手取りが「11月」に出ることを家計タブで知らせる。`'0'` は閉じたか、新しく使い始めた端末 | `monthLabelNoteYm()` / `dismissMonthLabelNote()` |
| `cc_living_unit` | `number` | 週予算（円）。**唯一の出どころ**。旧 `life_weekly_budget` は初回読み込みで引き継ぎ、保存時に消す | `loadLivingUnit()` / `saveLivingUnit(v)` |
| `cc_living_override_jcb_{ym}` | `number` | その請求月の生活費予算の上書き。家計全体で 1 つ。キーの `jcb` は昔の名残で、カードの意味は無い（選び直すたびに読めなくなるので、名前は固定のまま使う） | `loadLivingOverride(ym)` / `saveLivingOverride(ym, v)` |
| `life_weekly_budget` | `number` | 旧形式: 週予算。`cc_living_unit` に統合済み（読み込み時に自動で引き継ぐ） | 自動移行 |
| `cc_payee_history` / `cc_name_history` | `string[]` | 旧形式: 手入力した支払先・項目名の控え。**読まない。** 候補は登録済みの変動費から出す（`utils/payeeMemory.js`）。通知から登録した相手も候補に出る | — |
| `cc_payee_meta` | `{ [payee: string]: { category: string, spendType: string } }` | 旧形式: 支払先ごとに前回選んだ分類・消費分類の控え。**読まない。** 同じ事実が変動費本体と控えの 2 箇所にあり、控えは手動入力の画面からしか書かれていなかった（通知から登録しても何も覚えない）。今は過去の変動費から直接思い出す（`utils/payeeMemory.js`） | — |
| `cc_var_sort` | `'date_asc' \| 'date_desc' \| 'amount_desc' \| 'amount_asc'` | 変動費リストの並び順。表示の好みのみで集計に影響しないため `bumpDataVersion()` は呼ばない | `loadVarSort` / `pickSort`（CreditCard.jsx 内） |
| `cc_var_sort_desc` | `'0' \| '1'` | 旧形式: 日付の昇順/降順のみだった頃の並び順。`cc_var_sort` が無いときだけ読む | 自動移行 |
| `cc_init_v4` | `string` | 初期データ投入済みフラグ | 自動管理 |
| `cc_accounts` | `{ id, name, balance, updatedAt? }[]` | 口座残高（純資産・引き落とし予定）。`updatedAt` は残高を直した時刻（ISO） | `loadAccounts()` / `saveAccounts(list)` |
| `cc_ic_balance_{cardId}` | `{ balance: number, at: string, chargedToday?: number }` | 交通系 IC・電子マネーの今の残高と、入れた時刻（ISO）、入れた時点で記録のあったその日のチャージの合計（あとから増えたら入れ直しを促す）。チャージと記録の差に使う。キーが無い＝未入力で、残高 `0` 円と区別する | `loadIcBalance` / `saveIcBalance` / `clearIcBalance`（icGap.js） |
| `cc_tax_profile` | `{ otherDeductions?: number, perCapitaExtra?: number }` | 税の概算に使う本人の設定（年額）。`otherDeductions` = 源泉徴収票に出てこない所得控除（扶養・iDeCo など。ふるさと納税の上限に使う）、`perCapitaExtra` = 住民税の均等割に自治体が上乗せしている額。書くときはほかの項目を残す | `loadProfileAmount(field)` / `saveProfileAmount(field, v)`（taxProfile.js） |
| `cc_subs_dismissed` | `string[]` | サブスク提案で「非表示」にした識別子 | `dismissSubscription` / `restoreSubscription`（subscriptions.js） |
| `cc_reminders_enabled` | `'0' \| '1'` | 締め日・支払日通知の有効/無効 | `loadRemindersEnabled` / `saveRemindersEnabled`（reminders.js） |
| `cc_auto_backup_at` | `string` | 自動バックアップを最後に取った時刻（ISO）。端末ごとの記録なので、書き出しにも復元にも含めない | 自動管理（autoBackup.js） |
| `cc_last_export_at` | `string` | 手動で最後に書き出した時刻（ISO）。同上 | 自動管理（backup.js） |
| `cc_fixed_price_log` | `{ id, name, from, to, ym }[]` | 旧形式: 固定費の金額が変わった記録。**もう書かない。** 前の金額は固定費そのもの（`amountHistory`）が持つ。古い記録だけ `priceChanges` が合わせて読む | `priceChanges` / `recentIncreases`（priceLog.js） |
| `cc_networth_history` | `{ ym: string, value: number }[]` | 純資産の月次スナップショット（月1点・最大60ヶ月） | `recordNetWorth` / `loadNetWorthHistory`（accounts.js） |
| `cc_inbox` | `Draft[]` | カード利用通知から作った未確定の支出 | `loadInbox` / `ingestNotifications`（inbox.js） |
| `cc_inbox_handled` | `{ cardId, amount, at, keys? }[]` | 承認・無視した通知の記録（再取り込みで復活させない。最大400件）。`keys` は元の通知の鍵で、カードの設定を変えて読み方が変わっても同じ通知だと分かる | 自動管理（inbox.js） |
| `cc_theme_bg` | `string` | 起動スプラッシュ用に、解決済みの地の色を控える。判定は持たない（useColorMode の結果を写すだけ） | 自動管理（App.jsx） |
| `cc_hidden_cards` | `string[]` | 隠しているカードの id。画面のカード（`kk.diagnosis` 等）と支払い元（`card.paypay` 等）を同じ場所に持つ。表示が既定なので、増やしたカードは必ず出る | `loadHiddenCards` / `setCardVisible`（cardVisibility.js） |
| `cc_theme_mode` | `'system' \| 'light' \| 'dark'` | 外観（既定は system＝端末追従） | `loadThemeMode` / `saveThemeMode`（useColorMode.js） |
| `app_update_checked_at` | `string` | 更新を最後に確かめた時刻（ISO）。家計のデータではないので `cc_` を付けず、バックアップにも入れない | `lastUpdateCheckAt` / `isUpdateCheckDue`（appUpdate.js） |

## 給与

| キー | 型 | 内容 |
|------|---|------|
| `salary_simulation` | `SimData` | 旧形式: 給与固定項目・残業時間・カスタム支給/控除項目 |
| `salary_simulation_monthly` | `{ version: 1, migratedLegacy: boolean, months: { [ym: string]: SimData } }` | 月別給与シミュレーション |
| `salary_base_data` | `BaseItem[]` | 月別給与ベースデータ（SalaryHistory） |
| `salary_base_withholding` | `WHItem[]` | 源泉徴収票データ（SalaryHistory） |
| `salary_extra_data` | `ExtraItem[]` | 画面から取り込んだ給与・賞与の明細（SalaryHistory）。同じ月を取り込み直すと置き換わる。`reader` は読み取りの版で、あれば `salary_base_data` より優先する。無いもの（隣の欄の金額を拾うことがあった前の版で取り込んだもの）は `salary_base_data` のほうを使う。どちらでも、無い項目はもう一方の金額で埋める（`salaryHistory.js` の `combine`）。前の版が年か月の無いまま保存した明細は計算に入れず、給与履歴の下に「年月が不明な明細」として出す。`mismatch` は内訳の合計が明細の合計と合わなかった項目（画面で確かめてもらう） |
| `salary_extra_withholding` | `WHItem[]` | 画面から取り込んだ源泉徴収票。同じ年を取り込み直すと置き換わる |
| `salary_bonus_cycle_settings` | `object` | 賞与サイクル設定（`finance.js` の `BONUS_CYCLE_KEY`） |
| `cc_salary_pay_month_offset` | `0 \| 1` | 給与タブの月と支給月のずれ（1 = 翌月に受け取る）。源泉徴収の税額表と社会保険料の予告に使う（`loadPayMonthOffset` / `savePayMonthOffset` / `payYmFor`） |

`salary_base_*` は個人の PC から取り込んでいた頃のデータ。もう書かないが、
入っている端末では読む（`utils/salaryHistory.js`）。

## データ版数（メモリ上のみ）

`utils/dataVersion.js` が、保存が起きるたびに増える版数をメモリに持つ。
localStorage には書かない。`App.jsx` が「前回描画時から変わったタブだけ作り直す」
ために使う。

```js
getDataVersion()   // 現在の版数
bumpDataVersion()  // storage.js の writeItem が、書けたときだけ呼ぶ
```

新しく保存関数を足すときは `writeItem` / `writeJson` を使えば版数も上がる。
集計に関係ない表示の好み（並び順など）だけ `{ bump: false }` を付ける。

## データ型定義

```ts
// クレカ固定費アイテム
// 消費分類（spendType）は持たない。固定費は分類の対象外。
FixedItem = {
  id: string
  name: string
  payee?: string
  amount: number
  category: string
  day?: number              // 支払日
  recurrence?: 'monthly' | 'interval' | 'once'  // デフォルト: monthly
  startYm?: string          // recurrence=monthly: 開始年月 (YYYY-MM)
  endYm?: string            // 最後に払った月（解約したもの）。無ければ続いている
  amountHistory?: { until: string, amount: number }[]
                            // 過去の金額。until の月までこの額だった（古い順）。
                            // amount は「今の金額」。月の金額は
                            // fixedAmountFor(item, ym) で取る
  intervalMonths?: number   // recurrence=interval: 間隔ヶ月数
  baseYm?: string           // recurrence=interval: 基準月 (YYYY-MM)
  targetYm?: string         // recurrence=once: 対象月 (YYYY-MM)
  seriesId?: string         // 途中の月で 2 件に分けた固定費が同じ契約だと分かる印
                            // （元の id）。分けていなければ持たない
}

// クレカ変動費アイテム
VarItem = {
  id: string
  name: string
  payee?: string
  amount: number
  category: string
  spendType: '消費' | '投資' | '浪費'
  date: string              // YYYY-MM-DD
  sign?: 0 | 1              // 1=返金（マイナス扱い）
  transfer?: boolean        // true=振替（チャージ等）。合計にも分析にも入れない
  mfId?: string             // マネーフォワードから取り込んだ明細の ID。二度目の取り込みを防ぐ
}

// 通知から作った支出の下書き（受信箱）
Draft = {
  id: string
  source: 'vpass' | 'googlepay' | 'card'
  cardId: string
  amount: number
  at: number                // 取引時刻(ms)。二重通知の判定に使う
  date: string              // YYYY-MM-DD
  payee: string             // 利用先（Google ウォレットは空）
  atFromText?: boolean      // at を文面の利用日時から読めた。二重通知をまとめる
                            // とき、届いた時刻しか知らない方に上書きさせない
  keys?: string[]           // 元の通知の鍵（送り主|投稿時刻）。まとめた通知のぶんも入る
}

// 家計タブ固定費内訳（カード以外の固定費）。月の金額は fixedAmountFor(item, ym)
SummaryItem = {
  id: string
  label: string
  amount: number
  startYm?: string          // FixedItem と同じ意味
  endYm?: string
  amountHistory?: { until: string, amount: number }[]
}

// 給与シミュレーション保存データ
SimData = {
  fixed: {
    shokunokyuu: number     // 基本給
    jyuutakuteate: number   // 住宅手当
    tsuukinteate: number    // 通勤手当
    shinyateate: number     // 深夜手当
    tokumei: number         // 特命手当
    kenkouhoken: number     // 健康保険
    kouseinenkin: number    // 厚生年金保険
    jyuuminzei: number      // 住民税
    kumiaifi: number        // 組合費
    shokuhi: number         // 食事補助
    koyouOverride?: number  // 雇用保険（手動上書き）
    shotokuOverride?: number // 所得税（手動上書き）
  }
  overtime: number          // 残業時間（h）
  customUnit: string        // 残業単価 自由入力
  payItems: CustomItem[]    // カスタム支給項目
  dedItems: CustomItem[]    // カスタム控除項目
  bonusTakeHome?: string    // 賞与の手取り。5・6・11・12 月だけが持つ（`isBonusMonth`）
  own?: string[]            // その月に自分で変えた項目。前の月を直したとき、ここに
                            // ある項目には引き継がない
}

CustomItem = {
  id: string; label: string; amount: number
  taxable?: boolean         // 支給項目のみ。true = 所得税・雇用保険の計算に入れる。
                            // 印の無い前からの項目は手取りの計算には入れず、ふるさと納税の
                            // 年収には入れる（年収から除くのは false と答えたものだけ）
}
```
