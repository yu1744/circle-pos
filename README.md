# KRC FESTIVAL — 後払いオーダー＆決済

Next.js App Router / TypeScript / Tailwind CSS / Firebase Authentication・Firestore / Square POS App Switch。

## 画面と運用

| パス | 端末のrole | 操作 |
| --- | --- | --- |
| `/` | 不要 | 画面一覧 |
| `/kiosk` | `kiosk` | 商品選択・確認・注文・呼出番号表示（8秒後にリセット） |
| `/kitchen` | `kitchen` | 未受渡し注文の表示・調理完了・調理待ちへ戻す |
| `/monitor` | `monitor` | 調理中／お呼び出し中の2分割表示・音声案内・自動ページ送り |
| `/cashier` | `cashier` | 全注文確認・調理前の現金/Square会計・手渡し完了・未会計キャンセル |
| `/menu` | `cashier` | 商品追加・編集、カテゴリ・価格・表示順、売り切れ・販売停止 |
| `/sales` | `cashier` | 会計日別・商品別集計、現金/Square内訳、CSV出力 |
| `/register` | `cashier` | レジ開け・入出金・点検（中間点検）・精算（レジ締め）・精算履歴 |
| `/staff` | `cashier` | 担当者の登録・名前変更・無効化 |
| `/manual` | 不要 | 全画面の操作マニュアル。各画面の上部バー「使い方」からは、その画面の手順をダイアログで表示（お客様向けの `/kiosk` `/monitor` には出さない）。文面は `src/lib/manual.ts` |
| `/cashier/callback` | `cashier` | Squareから復帰・サーバー照合 |

調理・決済・受け渡しは独立した状態です。会計が済んでいても手渡しするまでは呼出表示が続きます。受付はスマートフォンで一覧/詳細切替、タブレットで2カラムになります。

`/` は用途ごとのカード一覧です。レジを先頭に置いていますが、区分は設けず同じ形式で並べています。配色は呼出表示を含む全画面で共通です。呼出表示は色ではなく、見出しと番号の寸法で遠くからの視認性を確保します。

### 画面スクロールの扱い

どの画面もウィンドウ自体はスクロールしません。上部バーと見出しは常に固定し、その下だけがスクロール範囲です。

- レジ・調理・注文（`/cashier` `/kitchen` `/kiosk`）は要素ごとにスクロールします。レジは注文一覧と明細パネルが別々に、調理は伝票グリッドが、注文は商品グリッドとカートが別々にスクロールします。スマートフォン幅の注文画面だけは商品一覧とカートを縦に並べ、本文のスクロールに戻します。
- 呼出表示（`/monitor`）は操作できないため、スクロールさせずに自動ページ送りにします。左右の枠それぞれで、収まる枚数を実寸から求め、あふれた分は8秒ごとに次のページへ切り替えます。新しい番号が出たときは、その番号があるページへ即座に移動します。1ページに収まる間は、枚数に合わせて番号を大きく表示します。
- メニュー管理・売上管理（`/menu` `/sales`）は入力欄と表が長いため、本文全体を1つのスクロール範囲にしています。

### 呼出表示の2分割

`/monitor` は左右に分かれています。注文すると左の「ただいま調理中」に番号が出て、調理完了で右の「お呼び出し中」へ移ります。お客様は自分の注文が入っていることを確認でき、右に移った番号だけを取りに来ます。

左右は独立してページ送りします。左は件数を見せたいので小さめのカードで詰め、右は遠くから読めるように大きく取ります。狭い画面では上下2段になります。

「調理中」の番号を出すために、`calls` に状態（`queued`/`ready`）を持たせ、注文時点で `calls/{orderId}` を作成しています。`monitor` のアカウントは `orders` を読めないため、注文の中身・金額・会計状況は呼出表示の端末に渡りません。`calls` に入るのは番号と状態と日時だけです。

**この変更より前に作られた注文の扱い:** 既存の `calls` には `status` と `queuedAt` がないため、呼出表示の並び替え対象から外れて表示されません。また調理待ちの注文には `calls` 自体がありません。いずれも「調理完了」を一度実行すれば正しいデータに書き換わります（`set` で作り直すため）。運用開始前であれば、`calls` を空にしてから始めるのが確実です。`calls` は `orders` から導出される表示用データなので、消しても注文・売上は失われません。

### 新しい番号の強調表示

新しく出た番号のカードは、約10秒間（1.2秒周期で8回）背景色を反転させて点滅します。点滅が終わると通常表示に戻ります。強調するのは音声案内と同じ判定で、起動時にすでに並んでいた番号は点滅しません。

点滅は毎秒1回未満です。WCAG 2.3.1 の閃光基準（毎秒3回以下）を満たします。OSで「視差を減らす／アニメーションを減らす」を設定している端末では点滅せず、枠と背景色による固定の強調に切り替わります。

### 呼出表示の音声案内

`/monitor` の「音声案内」ボタンで、調理完了で新しく出た番号を読み上げます（ブラウザの Web Speech API を使用。例：「エー5番でお待ちのお客様、窓口までお越しください。」）。

- **設定は保存しません。読み込みのたびに必ずオフから始まります。** 開店前と、画面を再読み込みしたあとに、スタッフがボタンを1回押してください。オンにすると「音声案内を開始します。」と発話するので、音が出ているかをその場で確認できます。
- 保存しないのは、ブラウザが操作なしの自動再生を止めるためです。設定を復元すると「オン」と表示されているのに無音、という状態になります。オンにする操作の中で最初の発話を行うことで、「オン」ならば必ず鳴る状態にしています。
- 起動時にすでに並んでいる番号は読み上げません。読み上げるのは、起動後に調理完了になった番号だけです。
- 音声合成に対応していないブラウザではボタンを表示しません（表示は通常どおり動作します）。

## ローカルセットアップ

Node.js 24 LTS、npmを使用。依存パッケージはプロジェクト内にインストールしてください。

```sh
npm install
cp .env.example .env.local
```

`.env.local` に以下を設定します。秘密情報はGitに登録しないでください。

1. Firebase ConsoleでプロジェクトとWebアプリを用意。
2. Firestoreを作成し、Authenticationでメール/パスワード認証を有効化。
3. Webアプリ設定を `NEXT_PUBLIC_FIREBASE_*` に入力。
4. `FIREBASE_PROJECT_ID` にWebアプリと同じプロジェクトIDを入力。サーバーは以下のサービスアカウント秘密鍵JSONで認証します。
5. Firebase Authの承認済みドメインに実際のホストを追加。
6. `firestore.rules` と `firestore.indexes.json` を対象Firebaseプロジェクトに反映。ルールのデプロイが終わるまでは公開しないでください。

既存のFirebase CLIを使用する場合（CLIインストールやデプロイは別途実行承認が必要）：

```sh
firebase deploy --only firestore:rules,firestore:indexes --project YOUR_PROJECT_ID
```

## Admin SDKの秘密鍵認証

ローカルのアプリと `scripts/set-role.ts` は `cert()` でサービスアカウントJSONを読み込みます。App HostingではアプリがADCを使用します。gcloudログインやサービスアカウントの権限借用は不要です。

1. Firebase Console → プロジェクトの設定 → サービスアカウント → Firebase Admin SDKで発行したJSONを、プロジェクト直下に `service-account.local.json` として保存。
2. `.env.local` の `FIREBASE_PROJECT_ID` をJSONの `project_id` およびWebアプリと同じ値に設定。
3. 保存場所を変更する場合だけ `FIREBASE_SERVICE_ACCOUNT_PATH` を設定。

```dotenv
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_SERVICE_ACCOUNT_PATH=./service-account.local.json
```

`FIREBASE_SERVICE_ACCOUNT_PATH` 未設定時も `service-account.local.json` を読み込みます。相対パスは実行時の作業ディレクトリ基準なので、開発サーバーと権限設定コマンドはプロジェクト直下で実行してください。設定後は開発サーバーを再起動します。

JSONの内容を環境変数へ分解・転記する必要はありません。旧設定の `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY`、ADC用の `GOOGLE_APPLICATION_CREDENTIALS` は、この初期化処理では参照しません。既存の `.env.local` は自動変更しません。

`service-account*.json` は既存の `.gitignore` の対象です。秘密鍵は `public/` 以下に置かず、GitHub・チャットに送らないでください。App HostingにはJSONを配置しません。その他の環境でJSON認証を使う場合だけ、秘密情報としてファイルを配置します。リポジトリへの鍵の追加は不要です。

### 鍵の作成禁止ポリシーを戻す場合

発行後に `iam.disableServiceAccountKeyCreation` を再適用しても、既存キーの利用は停止されません。今回のプロジェクトの例外を「親のポリシーを継承する」に戻すと、親の作成禁止を再び適用できます。再発行・ローテーション時には作成許可が必要です。キー自体の無効化・削除やサービスアカウントの権限変更は別操作で、既存キーの利用に影響します。

参考：[Firebase Admin SDKの設定](https://firebase.google.com/docs/admin/setup)、[作成禁止と既存キーへの影響](https://docs.cloud.google.com/iam/docs/migrate-from-service-account-keys)。

## 端末アカウントと権限

Firebase ConsoleのAuthenticationで端末またはスタッフごとのアカウントを作成し、UIDを確認します。以下のスクリプトは対象Firebaseアカウントのカスタムクレームを変更します。対象を確認してから実行してください。

```sh
npm run set-role -- USER_UID kiosk
npm run set-role -- USER_UID kitchen
npm run set-role -- USER_UID monitor
npm run set-role -- USER_UID cashier
npm run set-role -- USER_UID admin
```

同じUIDに複数コマンドを実行すると最後のroleに置き換わります。役割ごとに別アカウントを用意してください。変更後は再ログインが必要です。各端末のブラウザにログインが保存されます。権限はFirebaseのIDトークンとFirestore Security Rulesで検証され、URLから他の画面を開いても操作できません。

### admin（開発・運営用の全権ロール）

`admin` は4画面すべてと全APIを操作できます。開発中にアカウントを切り替えずに `/kiosk` `/kitchen` `/monitor` `/cashier` `/menu` `/sales` を行き来するためのロールです。

- 画面側は `RoleGate` が、サーバー側は `authorize()` が `admin` を全roleとして扱います。Firestoreのルールでは既存の読み取り許可に `admin` を加えています。書き込みはどのroleでも直接できず、サーバー経由のままです。
- `firestore.rules` を変更しているため、`admin` を使う前に対象プロジェクトへルールを反映してください（未反映だと画面は開けてもFirestoreの購読が権限エラーになります）。
- 当日の常設端末には割り当てないでください。誤操作の影響範囲が全画面に広がります。

Kiosk/MonitorはスタッフがログインしてからOSのキオスクモード/アクセスガイドで固定してください。ブラウザからOSのロックは行いません。一般客向けのアカウント作成画面はありません。

### 上部バーの操作

ログイン中はどの画面でも上部バー右端に「ログアウト」があります。誤操作を防ぐため確認ダイアログをはさみます。

お客様が触る `/kiosk` `/monitor` には端末メニュー（`/`）へのリンクを出しません。お客様が他の画面へ移動できないようにするためです。この2画面で端末メニューに戻るときは、ログアウトしてログイン画面の「画面一覧へ」から移動してください。

## 商品登録

`/menu` に受付・会計（`cashier`）アカウントでログインし、商品を追加・編集します。税込価格、カテゴリ、表示順、HTTPS画像URL、販売状態を保存できます。売り切れは注文画面に残り、販売停止は非表示になります。商品は削除せず、再開できます。同時編集時は競合を通知するので商品を選び直してください。

既存の `products/{任意の英数字ID}` も編集できます。追加フィールドのない既存商品は未分類・表示中として扱います。データ例：

```json
{
  "name": "焼きそば",
  "price": 400,
  "isAvailable": true,
  "sortOrder": 1
}
```

`imageUrl` は任意のHTTPS画像URL。未設定ならプレースホルダーを表示します。価格は税込・整数円（1〜100,000）。1注文につき1商品20点、最大30種類。売り切れは `isAvailable: false` に変更します。商品価格はサーバーで再計算され、注文に商品名・価格のスナップショットを保存します。

## 起動・検証

```sh
npm run dev
npm run typecheck
npm test
npm run build
```

開発サーバーは終了するまで動作します。`Ctrl+C` で停止してください。Firebase未設定時は設定案内が表示され、架空の決済を成功扱いにはしません。

## Squareリーダーの設定

1. Squareの本番アカウントでアプリを作成し、Application ID・Location ID・Access Tokenを `.env.local` に設定。
2. HTTPSで利用するアプリのオリジンを `APP_ORIGIN` に設定。
3. Square Developer Console > Point of Sale API > Web Callback URL に **`https://実際のホスト/cashier/callback`** を登録。末尾スラッシュを含め送信先と一致させます。
4. iOS/Android端末にSquare POSアプリをインストールし、指定Locationの店舗にログイン。
5. SquareリーダーをSquare POSアプリからペアリング。
6. Square側の税・サービス料・チップ・割引は、このアプリの税込金額を変えないよう設定。特にAndroidではiOSの `clear_default_fees` 相当を送っていません。
7. オフライン決済は無効にしてオンラインで運用。App Switchの実決済にはSandboxを使えないため、実機での少額決済・返金テストは別途承認して実施します。

受付で「Square決済を準備」→「Square POSアプリを開く」を押します。準備と遷移を分け、非同期通信後でもユーザーのタップから確実にURLを開けるようにしています。iOSは `square-commerce-v1://`、Androidは `intent:#Intent;`。Kioskには決済機能がありません。

### 決済の確定と復旧

- コールバックの `state` に注文・試行・ランダムトークンを含め、サーバーにハッシュを保存。
- 戻りURL自体は署名されていないため、成功パラメータだけでは会計済みにしません。
- 取引IDからSquare Orders APIで注文を取得し、tenderのIDからPayments APIで決済を取得。店舗・JPY・合計金額・完了・返金なし・試行より新しい日時を確認します。
- `squareReceipts` で同じ取引の別注文への使い回しをFirestoreトランザクションで防ぎます。
- 照合失敗・キャンセル・アプリ未起動・ネットワーク切断時は `processing` を維持し、現金やSquareの重複会計を禁止。
- 戻り結果を取得済みなら「決済結果を再確認」で再照合。戻れなかった場合はSquareの取引IDを入力して照合できます。
- 決済していない場合はSquareアプリの操作を終了し、取引履歴とオフライン未送信決済がないことをスタッフが確認してから「未会計に戻す」。操作したUIDと理由を記録します。
- 支払結果の自動Webhook同期・返金・取消は今回の実装には含みません。会計完了後の返金はSquare側で管理し、別途運用記録を残してください。

## Firestore構造

| コレクション | 内容・アクセス |
| --- | --- |
| `products` | 商品。kiosk/kitchen/cashierが読取可能 |
| `orders` | 商品明細・合計・調理/支払/受取状態。kitchen/cashierのみ読取 |
| `orders/{id}/paymentAttempts` | Square試行・照合トークンのハッシュ・監査情報。サーバーのみ |
| `dailyCounters` | 日本時間の営業日別採番。サーバーのみ |
| `calls` | 呼出番号・状態（`queued`/`ready`）・受付/調理完了日時のみ。monitor/kitchen/cashier/kioskが読取（kioskは調理待ちの件数を数えるため） |
| `squareReceipts` | Square取引の二重消込防止。サーバーのみ |
| `registerState/current` | 今の営業のID（`sessionId`、精算後は `null`）・レジ開け日時・前回の繰越準備金。kiosk/kitchen/monitor/cashierが読取 |
| `staff` | 担当者（名前・ID・パス設定済みか・有効/無効・並び順）。cashierのみ読取 |
| `staffSecrets` `staffCodes` `staffSessions` | パスのハッシュと失敗回数／IDの重複防止／切り替えトークンのハッシュ。サーバーのみ |
| `waitStats/current` | 待ち時間の目安に使う、直近20件の「注文から調理完了まで」の所要時間。kioskのみ読取 |
| `registerSessions` | レジ開けから精算までの1回分。釣銭準備金・現金売上・Square売上・入出金・返金の累計と精算結果。cashierのみ読取 |
| `registerSessions/{id}/events` | レジ開け・入出金・点検・精算・会計取消の記録。cashierのみ読取 |

クライアントからの直接書込は全コレクションで禁止。変更は認証済みAPIから実行します。日時はサーバー生成のUNIXミリ秒。APIはNode.jsランタイムで動作するため静的エクスポートはできません。

注文IDは端末UIDとリクエストUUIDから生成。同じ注文要求の再送は同じ呼出番号を返します。未確認の要求をsessionStorageに保存し、通信失敗やリロードで二重注文にならないようにしています。未確認のままタブを閉じたりブラウザの保存領域を消さないでください。

呼出番号は営業日ごとに `A-01` から始まり、100件目は `A-100`。前日の未完了注文が残ると翌日の番号と重なるため、営業終了時に受け渡し漏れを確認してください。Kitchen/Cashierには営業日も表示します。

## ディレクトリ

```text
src/app/                  4画面・Square復帰・APIルート
src/components/           各画面・認証・共通UI
src/hooks/                Firestoreリアルタイム購読・接続状態
src/lib/firebase/         Client/Admin SDK初期化
src/lib/orders/           注文計算・状態遷移・トランザクション
src/lib/square/           App Switch・結果照合・復旧
src/types/                型定義
scripts/set-role.ts       権限設定（手動実行）
tests/                    金額・状態遷移・Squareプロトコルのテスト
docs/acceptance.md        実環境の受入チェック
```

GitHubのリポジトリ作成・remote登録・commit・push・デプロイは別途対象を確認して実行します。

## 公式仕様

- [Next.jsセットアップ](https://nextjs.org/docs/app/getting-started/installation)
- [Firestoreリアルタイム購読](https://firebase.google.com/docs/firestore/query-data/listen)
- [Firebaseカスタムクレーム](https://firebase.google.com/docs/auth/admin/custom-claims)
- [Square Mobile Web](https://developer.squareup.com/docs/pos-api/web-technical-reference)
- [Square POSとPayments APIの連携](https://developer.squareup.com/docs/pos-api/payments-integration)

## 売上管理

`/sales` は `cashier` アカウントで利用します。開始日・終了日を選び「売上を集計・更新」を押すと、会計完了（`paid`）の注文を `paidAt` の日本時間で集計します。注文受付日ではなく、会計完了日が基準です。受け渡し済みの注文も含み、未会計・Square確認待ちは除外します。売上は税込、Square手数料控除前です。Square側で行った返金は同期されず、集計から控除されません。

合計・会計件数・現金/Square内訳、日別・商品別の販売数と売上を確認し、表示中の集計をUTF-8 BOM付きCSVに保存できます。商品別は商品IDで合算し、期間内の最新会計時の商品名を表示します。金額は注文に保存された価格を使い、商品編集の影響を受けません。売上のない日は日別表から省略されます。結果は取得時点の値で、再集計すると更新されます。10,000件を超える期間はエラーを表示するので期間を短くしてください。

追加の権限設定・Firestoreルール変更・複合インデックスは不要です。管理APIは既存のcashier権限をサーバーで確認し、クライアントのFirestore直接書き込みは禁止のままです。

## Firebase App Hostingへの公開

Next.jsの画面とAPIをApp Hostingで実行します。Cloud Functionsへの移植は不要です。`apphosting.yaml` は公開用Firebase Web設定とサーバーのプロジェクトID、ADC認証を定義しています。秘密情報は含みません。Node.jsは24.xを指定しているため、バックエンドのランタイムも `nodejs24` に合わせてください。

### 認証

- App Hosting（Cloud Runの `K_SERVICE` がある環境）では必ずADCを使い、ローカルの秘密鍵JSONを読みません。
- `FIREBASE_ADMIN_AUTH_MODE=adc` でもADCを指定できます。ローカルで未指定なら従来のJSON認証です。
- `scripts/set-role.ts` は引き続きローカルのJSONを使う手動の権限設定ツールです。
- App Hostingの実行サービスアカウントについて、Firestoreの読み書き（`roles/datastore.user`）とユーザー情報の読み取り（`roles/firebaseauth.viewer`、失効確認に必要）の権限を確認してください。ロール付与はこのコード変更では実行しません。

### 初回のクラウド設定（手動）

1. BlazeプランでApp Hostingバックエンドを用意します。ローカルソースの場合、`firebase init apphosting` で対象バックエンドとアプリルート `.` を選択します。既存ファイルは上書きしないでください。
初期化後、`firebase.json` の `apphosting` エントリの `ignore` に `node_modules`、`.git`、`.next`、`.env*`、`service-account*.json`、`.test-tmp`、`.npm-cache`、`.cache`、`*.log` を含めてください。既存の `.gitignore` でも秘密鍵・環境ファイル・キャッシュを除外しています。バックエンドIDは実際のIDを使い、仮のIDのままデプロイしないでください。

2. 環境変数は `apphosting.yaml` を使用します。Consoleに同名変数がある場合はConsoleの値が優先されるため、対象プロジェクトとADC設定が一致していることを確認します。`.env.local` や秘密鍵JSONをアップロードしないでください。
3. Firebase Authenticationの承認済みドメインに公開ホスト名を追加します。
4. Squareを使う場合はバックエンドに `APP_ORIGIN`（公開HTTPSオリジン）、`SQUARE_APPLICATION_ID`、`SQUARE_LOCATION_ID`、`SQUARE_API_VERSION=2026-01-22` を設定します。`SQUARE_ACCESS_TOKEN` はSecret Managerへ登録し、`apphosting.yaml` のenvに以下を追加して、実行サービスアカウントへそのシークレットへのアクセスを許可します。秘密値をYAMLへ直接書かないでください。

```yaml
  - variable: SQUARE_ACCESS_TOKEN
    secret: square-access-token
    availability: [RUNTIME]
```

5. Square Developer ConsoleのWeb Callback URLを `https://公開ホスト/cashier/callback` に合わせます。Square設定がない場合、現金会計は利用できますがSquare決済準備は設定エラーになります。
6. 既存のFirestoreルール・インデックスを反映し、インデックス構築完了を確認します。

```sh
firebase deploy --only firestore:rules,firestore:indexes
firebase deploy --only apphosting
```

`.firebaserc` に既定プロジェクトを設定しているため `--project` は不要です。デプロイ・バックエンド作成・シークレット登録・権限変更は外部環境を変更する操作です。この対応では実行していません。

公開後、ログイン、商品保存、注文、調理完了、現金会計、売上集計を確認してください。ローカルのビルド成功はApp Hosting上での成功を保証しません。現在のNext.js 16は公式対応表に掲載されていないため、App Hostingのアダプターによるビルドは初回ロールアウトで確認が必要です。ダウングレードは行っていません。

公式資料：[App Hosting設定](https://firebase.google.com/docs/app-hosting/configure)、[ローカルソースのデプロイ](https://firebase.google.com/docs/app-hosting/alt-deploy)、[対応ランタイム](https://firebase.google.com/docs/app-hosting/frameworks-tooling)。

## レジ点検・精算

`/register` は `cashier` アカウントで使います。一般的なPOS（スマレジ・Airレジ・Square POS）のレジ業務に合わせ、1回の営業を「レジ開け → 入出金・点検 → 精算」で区切ります。

- **レジ開け**: ドロアに入れた釣銭準備金を入力して営業を始めます。前回の精算で残した繰越準備金が初期値です。
- **営業していない間（レジ開け前・精算後）は、会計（現金・Square）とセルフ注文を受け付けません。** セルフ注文は「ただいま準備中です」と表示します。調理・呼出・受け渡し・未会計注文のキャンセルは止めません。
- **入出金**: 売上以外の現金の出し入れを、金額と理由付きで記録します。
- **点検**: 金種ごとの枚数を入力し、理論在高との過不足を記録します。売上は締めません。
- **精算**: 金種ごとの枚数と繰越準備金を入力すると、過不足と銀行預入金を計算して営業を締めます。精算後の金額は修正できません。Squareの決済確認待ちの注文が残っていると精算できません。
- 理論在高 = 釣銭準備金 + 現金売上 + 入金 − 出金 − 現金返金。金額は会計・入出金と同じトランザクションで営業ごとに積み上げます。
- 会計は会計した時点の営業に入ります。Square決済は、決済を始めた時点の営業に入ります。

**会計の取消（現金のみ）**: 受付・会計の明細で、現金で会計済みの注文は「会計を取り消す（現金返金）」で取り消せます。受け渡し後でも取り消せます。返金額は今の営業の現金返金として理論在高から引かれ、注文は `paymentStatus: "refunded"`・`fulfillmentStatus: "cancelled"` になります。売上管理の集計からは除外されます。返金はドロアから行うので、レジ開け中だけ操作できます。Square決済の取消・返金はこれまで通りSquare側で行ってください。

**レジ開けの釣銭準備金**は金種ごとの枚数で入力し、合計を自動で計算します。前回の繰越準備金と違うときは差額と注意を表示します（レジ開け自体は止めません）。

## 担当者

`/staff` で担当者を名前・ID（数字1〜8桁）・パス（数字4〜8桁）で登録します。受付・会計とレジ点検・精算の画面上部でIDとパスを入力して切り替えます。**担当者を設定していない間は、会計（現金・Square）・会計の取消・注文のキャンセル・レジ開け・入出金・点検・精算ができません。**

- 切り替え時にサーバーがIDとパスを照合し、担当者用のトークンを発行します。端末はトークンを localStorage に保存し、お金を扱う操作のたびに送ります。サーバーはトークンから担当者を特定し、有効かを確認します（担当者IDを送るだけでは他人として操作できないようにするため）。トークンは12時間で失効し、「担当を外れる」・別の担当者への切り替えで破棄します。
- パスはソルト付きの scrypt ハッシュで `staffSecrets` に保存し、クライアントからは読めません。パスを5回続けて間違えると、そのIDを5分間使えなくします。IDの重複は `staffCodes` で防ぎます。
- 注文（`paidStaffName` `cancelStaffName` `refundStaffName`）・営業（`openedStaffName` `closedStaffName`）・営業の記録（`staffName`）に、操作した時点の名前を保存します。担当者は削除せず無効にします。

## 残数

メニュー管理で商品ごとに残数を登録できます（空欄は制限なし）。注文の確定と同じトランザクションで減らし、0になると販売状態にかかわらず売り切れとして扱います。セルフ注文では残り10個以下になると「残りN」を表示し、残数より多くはカートに入れられません。未会計の注文をキャンセルすると残数を戻します。会計の取消（返品）では再販売しないため戻しません。編集画面を開いている間に注文で減った分を古い値で上書きしないよう、残数は編集画面で値を変えたときだけ保存します。

## 待ち時間の目安

セルフ注文の画面と注文完了画面に「調理完了まで 約N分」を表示します。調理待ちが3件以上で、直近1時間に調理完了が3件以上あるときだけ出します。注文から「調理完了」までの時間を使い、受け渡しまでの時間は使いません（取りに来ないお客様の分で長く出るため）。材料切れでの仕込み直しなどの外れ値は、四分位範囲の1.5倍を超えるものとして除外し、残りの中央値を使います。「調理待ちに戻す」をした注文の記録は除外します。

## 上部バーの営業状態

ログイン中のスタッフ画面では、上部バーに「営業中（営業日・レジ開け時刻）」または「準備中」を表示します。お客様向けの `/kiosk` `/monitor` には出しません。

**導入時の注意**: `firestore.rules` に `registerState` `registerSessions` `staff` `waitStats` の読み取り許可と、kiosk の `calls` 読み取りを追加しています。デプロイしないと、レジ点検・精算画面とセルフ注文がレジの状態を読めず、セルフ注文は「準備中」のままになります。この機能より前に作られた注文には営業IDがないため、どの営業の集計にも入りません。

## 操作ミスへの対応

- 注文端末は商品選択→内容確認→注文確定の順で送信します。内容確認から戻って修正できます。送信結果が不明な場合は同じ要求で確認し、二重注文を防止します。
- 商品カードはカード全体が1つの「追加」ボタンです。タッチ操作で小さなボタンを狙わずに済むよう、画像・商品名・価格のどこを押しても1点追加します。選択済みの点数はカード右上に表示します。売り切れ・オフライン・同期待ち・1商品20点到達のときはカードごと押せなくなります。数量を減らす操作は右のカート内で行います。
- 厨房は調理待ちを先頭に、調理完了を緑色で後方に表示し、受け渡しまで残します。「調理待ちに戻す」は画面内の確認ダイアログ（`window.confirm` ではなく `<dialog>` で自作）で確認してから、調理状態と呼出表示を戻します。確認中に別端末で状態が変わった場合はダイアログを閉じます。受け渡し済み・キャンセル済みは変更できません。
- レジは過去の受け渡し済み・キャンセル済みも含む全注文を受付日時の新しい順で表示します。調理前にも現金/Square会計ができます。商品受け渡しは調理完了かつ会計済みの場合だけ可能で、最終確認を画面内ダイアログで表示します。確認中に別端末が受け渡し・調理取り消しをした場合はダイアログを閉じます。
- 未会計の注文は理由を入力しキャンセルを確定できます。注文履歴・理由・実行者・日時を保存し、厨房・呼出表示から外します。注文データの削除は行いません。
- 現金で会計済みの注文は「会計を取り消す（現金返金）」で取り消せます（「レジ点検・精算」の節を参照）。Square決済の返金・取消は未対応です。Square確認待ちは結果を照合し、未請求を確認して未会計に戻した場合のみキャンセルできます。
- レジの全注文購読は履歴全体を読み込むため、長期運用で履歴が増えると初回の読み取り件数も増えます。
