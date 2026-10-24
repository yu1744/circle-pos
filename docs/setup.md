# 導入の手順

ローカルで動かす準備から、Firebase App Hosting への公開、Square・レシートプリンタの接続までの手順です。画面と業務の動きは [仕様](specification.md) を参照してください。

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

Firebase CLI で反映する場合：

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

JSONの内容を環境変数へ分解・転記する必要はありません。`FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY`、ADC用の `GOOGLE_APPLICATION_CREDENTIALS` は、この初期化処理では参照しません。

`service-account*.json` は既存の `.gitignore` の対象です。秘密鍵は `public/` 以下に置かず、GitHub・チャットに送らないでください。App HostingにはJSONを配置しません。その他の環境でJSON認証を使う場合だけ、秘密情報としてファイルを配置します。リポジトリへの鍵の追加は不要です。

## 端末アカウントと権限

### CLIで初期ログインユーザーを作る

Firebase Authentication のメール／パスワード認証を有効にしたうえで、プロジェクト直下で実行します。既存のAdmin SDKを使うため、Firebase CLIへのログインや `.env.local` は不要です。対象プロジェクトのサービスアカウントJSONと、ユーザー作成・権限設定を実行できる権限が必要です。

引数なしで起動すると対話形式で進みます。

```sh
npm run create-user
```

プロジェクトID → 秘密鍵JSONのパス → メールアドレス → 権限（番号または名前）→ パスワード・確認（両方非表示）→ 作成内容の最終確認の順です。入力を間違えた項目は再入力でき、最後に `y` と入力するまでユーザーは作成しません。

引数を指定する従来の使い方も利用できます。

```sh
npm run create-user -- \
  --project YOUR_PROJECT_ID \
  --service-account ./service-account.local.json \
  --email admin@example.com \
  --role admin
```

パスワードは端末で非表示入力します。`--password` で直接指定することもできますが、シェル履歴やプロセス一覧に残り得るため、通常は非表示入力を使ってください。自動化用には `--password-stdin`（標準入力をEOFまで読み、末尾の改行1つだけを除く）も使えます。詳細は `npm run create-user -- --help`。

- 非対話実行では `--project` は必須です。対話形式では入力します。秘密鍵の `project_id` と一致しない場合は何も作成しません。`firebase use` や `.env.local` のプロジェクトは自動では参照しません。
- `--role` は `admin` / `cashier` / `kiosk` / `kitchen` / `monitor` のいずれかを指定します。`admin` は初期設定・運営用です。
- ユーザー作成、端末権限の付与、有効化を順に行い、UIDを表示します。メールアドレスが登録済みの場合は既存ユーザーを変更せず終了します。
- 権限付与または有効化に失敗した場合は、表示されたUIDをFirebase Consoleで確認してください。自動で削除・上書きはしません。
- アプリ内の「担当者」とは別です。運営用 `admin` ユーザーでログイン後、「担当者管理」で最初の責任者を登録してください。
- スクリプトに固定のメールアドレス・パスワード・プロジェクトIDは含めません。秘密鍵や実際の認証情報はGitに追加しないでください（`service-account*.json` は既存の除外対象）。

### CLIでログインユーザーを削除する

```sh
npm run delete-user
```

プロジェクトID、秘密鍵JSON、対象メールアドレスを順に入力します。対象のUID・メール・roleを表示し、`DELETE 対象UID` をそのまま入力した場合だけ削除します。空欄や異なる入力では削除しません。

`--project`・`--service-account`・`--email`（または `--uid`）も指定できます。非対話実行では `--confirm 'DELETE 対象UID'` も必要です。詳細は `npm run delete-user -- --help`。

削除するのはFirebase Authenticationのログインユーザーのみです。操作は元に戻せません。アプリ内の担当者・注文・売上履歴は削除しません。

### Firebase Consoleで作成する場合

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

## Firebase App Hostingへの公開

Next.jsの画面とAPIをApp Hostingで実行します。Cloud Functionsへの移植は不要です。`apphosting.yaml` に公開用Firebase Web設定とサーバーのプロジェクトID、ADC認証を書きます。リポジトリには見本の `apphosting.example.yaml` だけを置いているので、コピーして自分のプロジェクトの値に置き換えてください（`apphosting.yaml` は `.gitignore` の対象）。秘密情報は書きません。Node.jsは24.xを指定しているため、バックエンドのランタイムも `nodejs24` に合わせてください。

### 認証

- App Hosting（Cloud Runの `K_SERVICE` がある環境）では必ずADCを使い、ローカルの秘密鍵JSONを読みません。
- `FIREBASE_ADMIN_AUTH_MODE=adc` でもADCを指定できます。ローカルで未指定なら従来のJSON認証です。
- `scripts/set-role.ts` は引き続きローカルのJSONを使う手動の権限設定ツールです。
- App Hostingの実行サービスアカウントについて、Firestoreの読み書き（`roles/datastore.user`）とユーザー情報の読み取り（`roles/firebaseauth.viewer`、失効確認に必要）の権限を確認してください。

### 初回のクラウド設定（手動）

1. BlazeプランでApp Hostingバックエンドを用意します。`firebase.example.json` を `firebase.json` にコピーし、`apphosting.backendId` を実際のバックエンド ID に書き換えます（`firebase.json` は `.gitignore` の対象）。`firebase init apphosting` で作る場合は、既存ファイルを上書きしないでください。
`firebase.json` の `apphosting` エントリの `ignore` には `node_modules`、`.git`、`.next`、`.env*`、`service-account*.json`、`.test-tmp`、`.npm-cache`、`.cache`、`*.log` を含めてください。既存の `.gitignore` でも秘密鍵・環境ファイル・キャッシュを除外しています。バックエンドIDは実際のIDを使い、仮のIDのままデプロイしないでください。

2. 環境変数は `apphosting.yaml`（`apphosting.example.yaml` をコピーして作る）を使用します。dev と本番を別の Firebase プロジェクトにするときは、共通の設定だけを `apphosting.yaml` に置き、プロジェクトごとの接続先（`NEXT_PUBLIC_FIREBASE_*`・`FIREBASE_PROJECT_ID`）を `apphosting.dev.yaml`・`apphosting.prod.yaml` に分けて書き、各バックエンドの設定で「環境名」を `dev`・`prod` にします（App Hosting は環境名と同じ名前のファイルを `apphosting.yaml` に重ねて使う）。`firebase use prod` で変わるのはデプロイ先だけで、つながる先はこれらのファイルの値で決まります。`NEXT_PUBLIC_` の値はビルドのときに画面に埋め込まれるので、変えたら再デプロイしてください。Consoleに同名変数がある場合はConsoleの値が優先されるため、対象プロジェクトとADC設定が一致していることを確認します。`.env.local` や秘密鍵JSONをアップロードしないでください。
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

`.firebaserc.example` を `.firebaserc` にコピーして既定のプロジェクト（と dev・prod の別名）を書くと、`--project` を省けます（`.firebaserc` は `.gitignore` の対象）。

公開後、ログイン、商品保存、注文、調理完了、現金会計、売上集計を確認してください。ローカルのビルド成功はApp Hosting上での成功を保証しません。現在のNext.js 16は公式対応表に掲載されていないため、App Hostingのアダプターによるビルドは初回ロールアウトで確認してください。

公式資料：[App Hosting設定](https://firebase.google.com/docs/app-hosting/configure)、[ローカルソースのデプロイ](https://firebase.google.com/docs/app-hosting/alt-deploy)、[対応ランタイム](https://firebase.google.com/docs/app-hosting/frameworks-tooling)。

## Squareリーダーの設定

1. Squareの本番アカウントでアプリを作成し、Application ID・Location ID・Access Tokenを `.env.local` に設定。
2. HTTPSで利用するアプリのオリジンを `APP_ORIGIN` に設定。
3. Square Developer Console > Point of Sale API > Web Callback URL に **`https://実際のホスト/cashier/callback`** を登録。末尾スラッシュを含め送信先と一致させます。
4. iOS/Android端末にSquare POSアプリをインストールし、指定Locationの店舗にログイン。
5. SquareリーダーをSquare POSアプリからペアリング。
6. Square側の税・サービス料・チップ・割引は、このアプリの税込金額を変えないよう設定。特にAndroidではiOSの `clear_default_fees` 相当を送っていません。
7. オフライン決済は無効にしてオンラインで運用。App Switchの実決済にはSandboxを使えないため、実機での少額決済・返金で動作を確認してください（実際に請求が発生します）。

## レシートプリンタ（Epson）

セルフ注文で注文が確定すると、Epson のレシートプリンタから呼出番号の番号札（店舗名・大きな呼出番号・日時・品目・待ち時間の目安・注意書き）を印刷します。接続は **Server Direct Print**（プリンタがこのアプリに数秒おきに印刷するものを問い合わせる方式）です。iPad 側の設定は不要で、HTTPS のアプリからプリンタの証明書を信頼させる必要もありません。

- **対応機種**: Server Direct Print に対応した LAN 接続の機種（TM-m30III など）。購入前に機種の仕様で対応を確認してください。
- **有効にする**: 環境変数 `EPSON_SDP_SECRET` に推測されにくい長い文字列を設定します（App Hosting では Secret Manager）。未設定のときは印刷予約を作りません。
- **プリンタの設定**: プリンタの設定画面（Web Config / EpsonNet Config）で Server Direct Print を有効にし、URL に `https://<公開URL>/api/printer/epson?key=<EPSON_SDP_SECRET>`、問い合わせ間隔を3〜5秒に設定します（1秒に設定しても、サーバーはプリンタごとに3秒に1回だけ印刷予約を調べ、それより短い問い合わせには「印刷なし」を返します。最終問い合わせ時刻の記録も、印刷待ちの枚数が変わらない限り15秒に1回にまとめ、Firestore の読み書きの回数を抑えます）。プリンタの ID は任意（複数台なら別々の ID にすると、画面に分けて表示されます）。

印刷の中身と動きは [仕様の「番号札プリンタ（Epson）」](specification.md#番号札プリンタepson) を参照してください。

## ホーム画面に追加して使う（PWA）

各端末でその画面を開き、ホーム画面に追加すると、アイコンからその画面が直接・全画面（ブラウザのアドレスバーなし）で開きます。端末ごとに別のアプリとして追加できます（`/manifests/<端末>` を各ページで指定）。

| 開く画面 | 追加されるアプリ | 向き |
| --- | --- | --- |
| `/kiosk` | セルフ注文 | 指定なし |
| `/kitchen` | 調理管理 | 指定なし |
| `/monitor` | 呼出表示 | 横 |
| `/customer-display` | お客様表示 | 横 |
| `/cashier` | 受付・会計 | 指定なし |
| ほかの画面 | POS（端末メニュー） | 指定なし |

- **追加のしかた**: iPad・iPhone は Safari の共有ボタン →「ホーム画面に追加」。Android・PC の Chrome はアドレスバーの「インストール」またはメニューの「アプリをインストール」「ホーム画面に追加」。
- **ログイン**: ホーム画面から開いたアプリは、ブラウザとログインが別になることがあります（iPad・iPhone）。追加したら、アプリの中でその端末のアカウントで1回ログインしてください。
- **お客様が触る端末**: セルフ注文はピンチ・ダブルタップで拡大しません。ほかのアプリに切り替えられないよう、iPad は「アクセスガイド」（設定 → アクセシビリティ → アクセスガイド）、Android は「アプリ固定」で、このアプリだけを使う状態にしてください。
- **アイコン**: 藍の地に山吹の番号札（`npm run app-icons` で `public/icons/` と `src/app/icon.png`・`apple-icon.png` を作る）。札は中央の8割に収め、丸く切り抜かれても欠けません。
- **オフライン**: Service Worker は入れていません。注文・在庫・会計は常に最新でなければならないため、通信が切れたときに古い画面を出すことはせず、今までどおり「接続が切れています」と知らせて操作を止めます。
