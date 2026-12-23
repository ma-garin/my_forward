# my_forward — 個人資産管理アプリ

完全オフライン（localStorage のみ）。React 19 + Vite 8 + MUI v6。4タブ構成（クレカ/家計/支出一覧/給与）。

## Development Guidelines
- Think in English, generate responses in Japanese
- プロジェクト内 Markdown は spec.json.language の言語で書く
- ユーザーの指示に従い、必要なコンテキストを集めて end-to-end で完遂する

## 進め方（手戻りとトークンを減らす）
- **指示を受けたら、着手前にまず「何をやるか」の 1 行だけを先に出す。** 本文・見積・作業はその後に回す。
  1 行目に書いていても、長い本文と同じ応答にまとめると書き終えるまで画面に出ない（13:18 に実際に起きた）
- 結論を1行目に置く。理由・経緯は聞かれてから書く
- **「無い・できない・走らない」と言う前に実物を読む。** 回し方はワークフロー
  本体（`.github/workflows/*.yml` の `on:` と先頭コメント）に書いてある
- APK 配布は `git push origin origin/main:refs/heads/claude/apk-<PR番号>`、
  Web 版は `claude/pages-<PR番号>`（Actions API の dispatch は権限が無く 403）
- **リリース公開＝利用者に届いた、ではない。** アプリの更新確認は
  `settings/AppInfo.jsx` の手動ボタンのみ（起動時チェックも通知も無い）
- **報告の時刻は JST（UTC+9）で書く。** GitHub API・Actions の時刻（`published_at` 等、
  末尾 `Z`）は UTC なので +9 時間して日付もまたぐ（例: `2026-09-23T15:32Z` → 9/24 00:32 JST）

## 見積（全作業で適用。詳細は `doc/estimation.md`）
- 依頼を受けたら最初に `TZ=Asia/Tokyo date` を呼び、原文を見積の 1 行目に貼る
- 下限 = Σ 工程（数量 × 実測）。数量は指示文と対象の実数、実測は `doc/estimation.md` §6 の一致する行のみ。
  指示に無い工程を足さない。動詞が要求する工程（分析・調査・修正）は 0 にしない
- 上限 = 下限 × 係数（同じ成果物の直近 10 行の実績÷下限の中央値、1.0〜2.0。3 行未満は 1.5）。守るのは上限
- 工程表を必ず出す。上限 15 分以上は半分の時刻に 1 行で中間報告
- 予備の上乗せ禁止。指摘されて数字だけ動かさない（変える工程・根拠を書く）
- 完了時に `date` を取り、§5 ログに 1 行足す

## Reference Docs
詳細は必要なときだけ参照する（トークン節約のため常時読み込み不要）:
- アーキテクチャ・画面構成・コンポーネントツリー: @doc/architecture.md
- localStorage キー・データ型定義: @doc/storage.md
- ビルド手順・ブランチ・コミット規約: @doc/dev-workflow.md

Kiro Spec Driven Development を使う場合は `/kiro` skill を呼び出す。

## Quick Reference

### Key Utils（finance.js）
- `newId()` — ID生成 / `fmt(n)` — 金額フォーマット / `getCCTotal(cardId, ym)` — クレカ合計
- `salaryBreakdown(data, ym)` — 支給・控除・手取りの内訳。税額表が支給月で変わるので `ym` が要る

### Key Utils（date.js / storage.js / toast.js）
- `todayStr()` / `toDateStr(d)` / `ymStr(y,m)` / `addMonth(ym,n)` — 日付はここだけ。
  `toISOString()` で今日を作らない（UTC なので朝 9 時まで前日になる）
- `writeItem` / `writeJson` — localStorage への書き込みは必ずこれ。書けたかを返し、版数も上がる
- `toast(msg)` / `toastUndo(msg, undo)` — 画面の下の知らせ。画面ごとに Snackbar を置かない

### Key Utils（ccStorage.js）
- `billingYmForCard(date, cardId, fallbackYm)` — 日付+カード → 請求月。
  `getBillingYmForDate` の第2引数は締め日（数値）なので、カードIDを渡さないこと
- `fixedForYm(cardId, ym)` — その月の固定費を、その月の金額で返す。月を見せる画面はこれで読む
- `upsertFixedItem` / `upsertVarItem` / `removeFixedItem` / `removeVarItem` — 保存・カード移動・
  削除（`undo` つき）。画面ごとに手順を書かない

### 単一の事実は1箇所に置く
過去の不具合はどれも「1つの事実が2箇所にあり、片方だけ更新された」形だった
（署名鍵の在り処 / 配色の state / 週予算のキー）。書く前に
**「この事実の持ち主は1人か」**を問う。持ち主が2人になる形は作らない。

| 事実 | 唯一の出どころ |
|------|--------------|
| アプリのバージョン | `package.json` の `version`（Vite が `__APP_VERSION__` で注入、`build.gradle` も同じファイルを読む） |
| 週予算 | `cc_living_unit`（`loadLivingUnit` / `saveLivingUnit`） |
| 明暗の判定 | `utils/useColorMode.js`（スプラッシュは結果の色 `cc_theme_bg` を読むだけ） |
| 支払い元の一覧 | `cc_cards`（`loadCards` / `saveCards`。`CARDS` / `CARD_LIST` は中身を入れ替える） |
| 家計の月の区切り | `cc_cards` の `primary: true`（`primaryCard()` / `primaryCutoffDay()`）。`'jcb'` を直書きしない |
| 今どの請求月か | `finance.currentBillingYm(cutoffDay)` |
| 固定費のその月の金額 | `utils/fixedCost.js` の `fixedAmountFor(item, ym)`（`amount` は今の金額。過去は `amountHistory`） |
| 税率・控除・標準報酬月額の表 | `utils/taxTables.js`（年度つき・出典つき）。画面や計算の側に数字を書かない |
| 保存できたか | `utils/storage.js` の `writeItem` の戻り値。失敗の知らせは `ToastHost` が出す |
| データの書き出し・その知らせ・書き出した日 | `utils/exportBackup.js`（保存先を選ぶ・ほかのアプリに送る、の渡し方は `utils/saveFile.js`） |
| その月の手取り | `utils/income.js` の `takeHomeFor(ym)`（実績があれば実績・無ければ見込み） |
| 合計に足す額 | `finance.signedAmount(item)`（返金はマイナス・振替は 0）。行ごとに書かない |
| その月の収支 | `utils/monthly.js` の `monthlyBalance(ym)`（年次はこれを 12 ヶ月ぶん積む） |
| 生活費の週数 | `utils/monthly.js` の `livingWeeksFor(ym)`（今日ではなく請求サイクルで数える） |
| 記録と請求額の差 | `utils/statement.js` の `compare(recorded, statement)`（記録額は画面から渡す） |
| 通知から拾う文字 | extras 全体を歩く（`NotificationText`）。キーを数え上げない |
| 通知の項目（日時・利用先・金額・カード） | 項目名で拾う（`parseCardNotification` の `LABELS`）。カード会社ごとに読み方を書かない |
| 支払先ごとの前回の内容 | 登録済みの変動費（`utils/payeeMemory.js` の `suggestFromPayee`）。控えを別に持たない |
| 振替（チャージ）の判定とチャージ先 | `utils/transfer.js` の `TRANSFER_PATTERNS`（`looksLikeTransfer` / `transferTargetCard`） |
| チャージしたのに記録の無い額 | `utils/icGap.js` の `icGap(cardId)` |
| 引き落とし予定・未払い・不足額 | `utils/payability.js`（画面・純資産・支払日前日の通知が同じものを読む） |
| 「1日あたりの利用可能額」 | `utils/forecast.js` の `dailyAllowance` |
| 打ちかけの金額（`1000+500`）の値 | `utils/amount.js` の `parseAmount`。電卓の内側に別の数を持たない |
| 祝日・銀行の休み・翌営業日 | `utils/holidays.js`（`nextBusinessDay`） |
| 請求月の期間・締めが済んだか | `utils/cyclePeriod.js` の `cyclePeriodFor` / `utils/billingCycle.js` の `isCycleClosed` |
| 消費分類の額と割合 | `utils/expenseTotals.js` の `spendTypeShares` |
| カテゴリ別の月間予算 | `cc_category_budgets`。家計全体で 1 つ（カードごとの予算ではない） |
| 「2026年12月」の表記 | `utils/date.js` の `ymLabel` |
| 見えているタブの読み直し | `utils/reload.js` の `useReload`（`[rev, refresh]`）。タブを作り直して反映しない |

### 一本化しているもの（分岐実装を作らない）
- 支出の行: `components/CCExpenseViews.jsx` の `ExpenseRow`（行タップで編集・左スワイプで削除）
- 編集フォーム: `components/ExpenseDialog.jsx`
- 行の編集・削除・元に戻す: `components/useExpenseEditor.jsx`（クレカ・支出一覧・検索・カテゴリの内訳）
- 開閉できる見出し: `components/CollapsibleHeader.jsx`（操作ボタンは `actions` に渡す）
- 金額入力: `components/AmountField.jsx`（`CalcPad` の値は ref で渡す）
- 支払い元の選択チップ: `components/CardChips.jsx`（折り返し・選択色・隠したカードの扱いを持つ）
- 月の移動: `components/MonthNav.jsx`（「今月へ」と期間の添え書きを持つ）
- 固定費のやめ方: `components/FixedDeleteDialog.jsx`（◯月以降を削除 / 過去の月も含めて削除）
- 固定費をいつから変えるか: `components/ScopeChoice.jsx`（カードの固定費でも家賃などでも同じ聞き方）
- 戻るボタン: 画面は `pushScreen` / `leaveScreen`（`utils/useAndroidBack.js`）。ダイアログ・メニューは
  テーマが渡す部品（`components/backStep.jsx`）が受け持つので何も書かない。`window.history` を直接触らない
- 消す操作: 確認を挟まず、消してから `toastUndo` で戻せるようにする（戻せないものだけ確認）

### 仕様メモ
- 消費分類（消費/投資/浪費）は変動費のみ。固定費は持たない
- **画面の文言は一般的な家計の用語で書く。** 項目名は名詞にする（収入・支出・収支・残額・使用額・超過額）。
  「入った／出た／残った」「使った額」のような話し言葉を項目名にしない。操作は 入力・登録・変更・削除・表示、
  案内は「です・ます」で書く
- **画面に色を直書きしない。** 面と淡色は theme が配る CSS 変数を使う
  （`--bg-paper` / `--surface-subtle` / `--surface-muted` / `--surface-line` /
  `--surface-header` / `--divider` / `--tint-*`）。ライト/ダークの両方に効く。
  白文字が乗る帯に `primary.main` は使わない（暗い側で明るくなる）
- 高さを % で指定する棒グラフは、親に高さを持たせる
  （中身なりの親だと 0 になって棒が消える）

### 入力の形に依存するもの（通知パーサなど）の判断ルール
- **1 サンプルで設計判断しない。** 実機の記録が 1 件（や画面写真）しか無いなら、それは仮説。
  読み方を変える前に 設定 → 通知の取り込み → 各記録のコピー で実記録を取る
- **トレードオフを勝手に決めない。** 「A を取ると B を落とす」形の変更は、選択肢と失うものを
  書いて利用者に選んでもらう
- **実記録をテストに固定する。** `parseCardNotification.test.js` に記録を**そのまま**貼り、
  `toEqual` で固定する。文面を整えない。仮説で書いた文面には `// 仮` を付け、実記録が取れたら
  差し替える

### Reading Rules
- 大ファイルは全読みしない — `Grep` で行番号特定 → `Read` で周辺のみ
- 構造把握は `Glob` + `Grep` 優先

### Editing Rules
- 既存ファイルは `Edit` 優先（`Write` は新規のみ）
- フルrewriteはファイルが完全に別物になる場合のみ

### Validation
- 実装後は必ず `npx vite build` でビルド確認
- `npm run preview` の URL は `http://localhost:4173/my_forward/`（base 付き）
- レイアウトは見切れが再発しやすい: `Card` は overflow:hidden、負マージン禁止。
  高さは固定値でなく `minHeight`。FAB は内容の上に浮くので行端にボタンを置かない

### Context Management
- 無関係なタスク間では `/clear` でリセット
- 調査にはサブエージェントを活用しメインコンテキストを節約
