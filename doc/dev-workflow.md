# 開発ワークフロー

## ブランチ・PR

- マージ先: `main`
- マージ方法: squash merge
- **`main` への push では何も公開されない。** 配り方は「CI（GitHub Actions）」を参照

```bash
git add <files>
git commit -m "feat: 説明"
git push -u origin <作業ブランチ>
# → GitHub MCP で PR 作成 → merge_pull_request でマージ
```

PR を出すと CI（`ci.yml`）が lint・テスト・ビルドを自動で確かめる。
**マージは CI が通ってから。** 手元でも push の前に同じもの
（`npm run lint` / `npm test` / `npx vite build`）を通しておくと往復が減る。

作業ブランチ名は都度指示されたものを使う。

### squash マージ後の注意

squash マージすると `main` の履歴が付け替わるため、同じブランチで作業を続けると
push が fast-forward できずコンフリクト扱いになる。続きの作業は `main` から
作り直すこと。

```bash
git fetch origin main
git checkout -B <作業ブランチ> origin/main
```

## 着手前の前提確認（2026-09-09 の重大インシデント）

**起点を最新にしていない調査は、結論ごと誤る。**

実際に起きたこと。ローカル `main` が `origin/main` より 27 コミット古いまま
調査し、「カード利用通知から支出を登録する機能は存在しない」と断定して
同名の `src/utils/parseCardNotification.js` を新規に書いた。実物は
`utils/inbox.js` + `components/InboxCard.jsx` として既にあり、作業は丸ごと
無駄になった。さらにコミットも push もしていない状態で「実装しました」と
完了報告したため、利用者の端末には何も届いていなかった。

落ちたのは既存ルール 2 つ。新しいルールが要る話ではない。

| ルール | どこで落ちたか |
|--------|--------------|
| A-5 検証していないことを断定しない | 「存在しない」を古いローカルの検索結果だけで断定した |
| A-3「作った」を「終わった」と扱わない | 手元でビルドが通った時点を完了とみなし、配布までを完了に含めなかった |

手順。

1. **調査の最初のコマンドは `git fetch origin && git status -sb`。**
   behind と出たら、読む前に追随する。ローカルの HEAD を「現在のコード」と
   同一視しない
2. **「〜が存在しない」と書く前に `git grep <語> origin/main` で確かめる。**
   否定の結論はローカル検索だけでは出せない
3. **ブランチは `git switch -c <名前> origin/main` で origin から切る。**
   ローカル `main` を土台にしない
4. **完了報告は「利用者が触れる場所に届いた」時点でのみ行う。**
   手元の `npx vite build` 成功も、PR の CI が通ったことも完了ではない。
   配布用のワークフローを回すまで配布物は更新されない（次節）

## CI（GitHub Actions）

| ワークフロー | 走るとき | すること |
|---|---|---|
| `ci.yml` | PR（自動）・手動 | lint・テスト・ビルド。Android に関わる変更（書き出し・通知・更新の確認の JS を含む）があれば、release APK を組み立て、エミュレータに入れて実際に押す。公開はしない |
| `android.yml` | `claude/apk-*` への push・手動 | テスト → release APK → 署名の照合 → リリース公開 |
| `deploy.yml` | `claude/pages-*` への push・手動 | テスト → ビルド → Web 版（GitHub Pages）の公開 |

**確認は自動、公開は回すと決めたときだけ。** `main` への push ではどれも走らない。
アクションはコミットの SHA で固定する（タグは後から付け替えられる）。上げるときは
SHA と後ろのコメントの版を一緒に直す。

### APK を配る手順

```bash
git push origin origin/main:refs/heads/claude/apk-<PR番号>
```

`android.yml` は `workflow_dispatch` に加えて **`claude/apk-*` への push** でも
走る（`on:` にそう書いてある）。Actions の画面を開かずに git だけで完結する
ので、通常はこちらを使う。**API の `workflow_dispatch` は権限が無く 403 に
なる**ので試さない。回すと `android-<run_number>` のリリースが公開される。

配るのは **release ビルド**。debug ビルドは `debuggable=true` で、USB でつなげば
アプリのデータを取り出せるため配らない（CI が APK を見て、付いていれば落とす）。
**公開するファイル名は `app-debug.apk` のまま変えない。** 配布済みのアプリが
`releases/latest/download/app-debug.apk` を取りに来るので、変えると更新できなくなる。

**1 本ずつ進む。** 公開先（最新のリリース）が 1 つなので、並べて走らせない。待てるのは
1 本だけで、続けて回すと、待っていた古いほうが取り消される（失敗ではない）。

### Web 版（Pages）を配る手順

```bash
git push origin origin/main:refs/heads/claude/pages-<PR番号>
```

APK と同じ形。APK を回しても Web 版は変わらず、逆も同じ。

### リリースの公開は「届いた」ではない

アプリの更新確認は `settings/AppInfo.jsx` の**「更新を確認」ボタンを押した
ときだけ**走る。起動時チェックもプッシュ通知も無いので、リリースを公開しても
利用者の画面には何も出ない。完了を伝えるときは「押せば入る状態になった」と
言い、届いたと言わない。リリースの `download_count` が 0 なら、まだ誰も
取りにいっていない。

### 着手前に `on:` を読む

「自動では走らない」とだけ覚えていて Actions の API を叩き、403 を食ってから
ワークフローを読み直した（実際にやった手戻り）。**回し方はワークフロー本体に
書いてある。** 推測で叩く前に `.github/workflows/*.yml` の `on:` と先頭の
コメントを読む。

## ビルド・確認

```bash
npm ci             # 初回（依存を足す・上げるときだけ npm install）
npx vite build     # ビルド確認（必須）
npm run lint       # ESLint（エラー 0。残っていると CI が落ちる）
npm test           # Vitest
npm run preview    # ビルド結果の確認
```

ビルド成功の確認ポイント: `✓ built in X.XXs` が出ること。error が出たら修正してから commit。

`vite.config.js` の `base` が `/my_forward/` なので、preview の URL は
`http://localhost:4173/my_forward/`。末尾のパスを省くと 404 になる。

## ファイル編集の原則

- **既存ファイルは `Edit` ツール優先**（`Write` は新規ファイル作成のみ）
- 大ファイルは全読みしない → `Grep` で行番号特定 → `Read` で周辺のみ
- 1ファイルへの複数箇所変更は複数の `Edit` で対応

## コミットメッセージ規約

```
feat: 新機能
fix: バグ修正
perf: 性能改善
refactor: リファクタリング
docs: ドキュメント
chore: その他
```

## 実装時の注意点

- localStorage のみ使用（外部API通信なし）
- `finance.js` の計算ロジックは給与計算・クレカ合計など複数箇所で共用されるため、
  変更時は影響範囲を確認する
- `isActiveForYm(item, ym)` は固定費フィルタの共通関数。新たにフィルタが必要な
  箇所ではこれを使う
- **請求月の計算は `billingYmForCard(date, cardId, fallbackYm)` を使う。**
  `getBillingYmForDate(dateStr, cutoffDay)` の第 2 引数は締め日（数値）で、
  カード ID を渡すと判定が効かない（過去に実際に混入したバグ）
- **カード移動を伴う保存は `upsertFixedItem` / `upsertVarItem` を通す。**
  画面ごとに移動手順を書くと挙動が食い違う
- 新しい保存関数を足したら `bumpDataVersion()` を呼ぶ。忘れるとタブをまたいだ
  変更が反映されない
- 行の見せ方は `ExpenseRow` に一本化する。画面ごとに行を書かない
- 編集フォームは `ExpenseDialog` に一本化する
- デフォルト表示月は、クレカタブが選んでいるカードの締め日、家計タブが
  `primaryCutoffDay()` 基準。`jcb` や 15 日を直書きしない

## レイアウトの落とし穴

見切れ（要素が親からはみ出して切れる）が過去に複数回発生している。

- `Card` は `overflow: hidden`。その中で負マージン（`mx: -2`）を使うと
  カード幅をはみ出して端が切れる
- 高さを固定値で決めると、中身（グラフの金額ラベル等）が入りきらず上で切れる。
  `minHeight` にして中身で決まるようにする
- 右下の FAB は内容の上に浮く。行の端に小さなボタンを置くと重なって押せない
- **アプリ版はキーボードが出ると WebView が縮む**（Capacitor が IME 分の余白を
  足す）。全画面のレイアウトはそのままだと潰れるので、高さを
  `calc(100% + var(--kb-inset, 0px))` にして元の高さを保つ。
  `--kb-inset` は `utils/useKeyboardInset.js` が縮んだ分を実測して入れる

## APK の署名

署名が変わると上書きインストールが失敗し、インストーラは理由を出さず
「アプリがインストールされていません」とだけ言う。

鍵はリポジトリシークレット `ANDROID_KEYSTORE_BASE64` に入れて固定し、CI が
ファイルに書き出して `ANDROID_KEYSTORE_PATH` で `build.gradle` の
signingConfig（ciDebug。release ビルドもこれで署名する）に**明示的に**渡す。AGP 既定の
`~/.android/debug.keystore` に置いて任せる方式は、ランナーでは参照先がずれて
使われず、毎回別の鍵が生成されていた（ビルド 28〜39 が全部別署名だった実害）。

**ビルド後に CI が APK の署名を実測し、固定鍵（証明書 SHA-256 が workflow の
`EXPECTED_CERT_SHA256`）と一致しなければ落とす。** 鍵の置き場や AGP の挙動が
変わっても、壊れた APK は配布まで到達しない。

- 別名 `androiddebugkey` / パスワード `android` / PKCS12
- 鍵が無いとき（手元・PR の CI・シークレット未設定）は、その場で作る debug 鍵で署名する。
  ビルドは通るが配布済みのアプリには上書きできないので、`android.yml` は公開を飛ばす
- 鍵を作り直すと、既に入っているアプリには**上書きできなくなる**（入れ直しが要る）

`versionCode` は CI が `ANDROID_VERSION_CODE`（run_number）で渡す。1 に固定
していると OS からは常に同じ版に見え、更新として扱われない。

## Android のネイティブ側を直すとき

- Java のテストは `android/app/src/test/` に置く。CI は
  `./gradlew :app:testReleaseUnitTest :app:assembleRelease` を回す。Android の部品に触らない
  クラスに決まりを切り出すと端末なしで確かめられる（例: `NotificationRetention`）
- **アプリの外の画面（保存先を選ぶ「ファイル」・戻るボタン・共有・通知）は、端末で押して確かめる。**
  ブラウザのテストでは「呼んだ」ところまでしか見えず、共有シートを開くだけの書き出しを
  「保存できる」と思い込んでいた。試験は `android/app/src/androidTest/`、画面の探し方は `AppDriver`。
  CI がエミュレータ（Android 15・360dp 幅）で回し、押したときの画面は成果物
  `emulator-screenshots` とログ（base64）に残る。手元のエミュレータでは
  `./gradlew :app:connectedReleaseAndroidTest`。**使っているスマホでは回さない。** 記録を消すところから
  始め、終わるとアプリごと消える（エミュレータ以外がつながっていると止まるようにしてある）。
  エミュレータには Google ドライブのアカウントが無いので、クラウドの保存先は `CloudLikeProvider`
  （試験の APK にだけ入る）が代わりをする。本物のドライブの動きまでは確かめられない
- 起動 Intent（ショートカット・共有シート）は `MainActivity` が 1 回だけ流す。
  プラグインから `getActivity().getIntent()` を読まない（中身は空にしてある）
- Capacitor を上げたら `android/variables.gradle`・AGP・Gradle の版を
  `node_modules/@capacitor/android/capacitor/build.gradle` と見比べる

## バックアップ

設定（右上の歯車）→ データ管理 で、全部の記録を 1 つのファイルに書き出し、読み込める。
localStorage がクリアされるとデータが消えるため、定期的なバックアップを推奨。

| 操作 | アプリ版 | Web 版 |
|---|---|---|
| 書き出す | Android の「ファイル」で保存先を選ぶ（端末の中・SD カード・Google ドライブなど。`SaveFilePlugin` の `ACTION_CREATE_DOCUMENT`。許可は要らない） | 保存先を選ぶ画面（`showSaveFilePicker`）。無いブラウザはダウンロード |
| ほかのアプリに送る | 共有シート | — |
| 読み込む | Android の「ファイル」で選ぶ | ファイルを選ぶ画面 |

共有シートは書き出しの代わりにならない。「端末に保存」が無く、並ぶのは受け取れるアプリだけ。
保存先を選んでいる間に端末がアプリを落とすことがあるので、`SaveFilePlugin` には中身ではなく
ファイル名だけを渡す（引数は OS の控えに載る。大きいと落ちる）。書き込みはネイティブ側が続きを
やり、結果は開き直したあとに `useRestoredExport` が知らせる。

書いたあとは読み返して、同じ中身だと確かめてから「保存しました」と出す（`SafeWriter`）。今ある
ファイルを選んで上書きすると、開いた時点で前の中身は消える。唯一の控えかもしれないので、先に
アプリの中の控えと同じ場所（`files/backups/myforward_kept_*`）へ退避する。**退避した中身を消すのは、
新しい中身か前の中身がその場所にあると確かめられたときだけ。** 書き戻しに失敗したときや途中で
アプリが落とされたときは、「自動バックアップ」の一覧に残り、そこから復元できる（90 日で消す。
数では消さない。失敗が続くと、2 回目からは書きかけの中身を退避するので、数で消すと最初の本物から
消える）。途中で落とされたことは、次に開いたときに `tidy` が知らせる。

読み返せない保存先や、閉じたあともしばらく前の中身が見える保存先（クラウドなど）では「保存しました」と
言わず、保存先を見て確かめてもらう。ほかのアプリへ送るときに作るファイルは、1 日たったら `tidy` が
消す（送った先があとから読むので、すぐには消せない）。

アプリ版は Android の自動バックアップ（Google アカウント）と機種変更の移行にも載る。

| | クラウド | 機種変更（端末間の移行） |
|---|---|---|
| 家計データ（WebView の localStorage） | 端末で暗号化できるときだけ | 含める |
| 取り込んだ通知（`notification_capture`） | 含めない | 含めない |

- 範囲は `res/xml/data_extraction_rules.xml`（Android 12 以上）と
  `res/xml/full_backup_content.xml`（9〜11）の 2 つ。**片方だけ直さない**
- Android 8.1 以下は暗号化を条件にできないので、自動バックアップごと止めている
  （`res/values/bools.xml`）。機種変更は書き出したファイルで移す
- 取り込んだ通知は 30 日まで。数字のある通知が 300 件、数字の無い通知（本文は保存しない）が
  50 件（`NotificationRetention`）。通知から家計に登録した内容は家計データなので残る

書き出したファイルは形式の版（`version`）を持つ（今は 2）。形を変えたら版を上げ、古い版も
読めるままにする。読めない行があっても丸ごと断らず、読める行だけを戻して件数を知らせる。
復元の手順（今のデータを控える → 置き換える → 読み直す）は `utils/restoreFlow.js`、
確認の画面は `components/RestoreDialog.jsx` の 1 つだけ。
