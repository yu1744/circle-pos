# Circle POS — 後払いオーダー＆決済

学園祭・模擬店向けの POS（販売管理）システムです。お客様がタブレットで注文し、厨房が調理し、店頭モニターで呼び出し、受付で現金または Square で会計するまでを、1つの Web アプリで扱います。

Next.js（App Router）/ TypeScript / Firebase Authentication・Firestore / Firebase App Hosting / Square POS API（App Switch）/ Epson レシートプリンタ（Server Direct Print）。

## 主な機能

- **セルフ注文**: タブレットで商品を選んで注文。呼出番号の番号札をレシートプリンタで印刷し、QR からお客様のスマートフォンで待ち状況を確認できる
- **調理管理・呼出表示**: 厨房の伝票表示と調理完了、店頭モニターの「調理中／お呼び出し中」の2分割表示とチャイム
- **受付・会計**: 現金（お預かり・お釣り）と Square（スマートフォンの Square POS アプリ。PC からスマートフォンへ決済を送ることもできる）、割引・クーポン、注文の編集、レシート・領収書
- **レジ点検・精算**: レジ開け・入出金・点検・精算（金種の入力・過不足・Square の売上との照合・精算レポート）
- **管理**: 売上の集計と CSV、担当者（ID とパス・QR の担当者カード）、操作ごとの権限、操作ログ、アンケートの集計
- **商品・販促**: 商品（税込／税抜・軽減税率・セール価格・画像・オプション・残数）、クーポンの発行と購入時の自動発券
- **店舗の設定**: レシートに印字する店舗の情報とロゴ、内税・外税、利用できる決済のマーク、dev / 本番の表示
- **端末ごとのアプリ**: ホーム画面に追加すると、セルフ注文・調理管理・呼出表示などを端末ごとに全画面で使える（PWA）
- **使い方**: 各画面の「使い方」と ⓘ から、画面の画像付きの操作マニュアルを開ける

## 画面

端末ごとに Firebase Authentication のアカウントでログインし、アカウントの役割（role）で使える画面が決まります。

| パス | 役割 | 内容 |
| --- | --- | --- |
| `/` | — | 端末メニュー |
| `/kiosk` | `kiosk` | セルフ注文（お客様用タブレット） |
| `/kitchen` | `kitchen` | 調理管理 |
| `/monitor` | `monitor` | 呼出表示（店頭モニター） |
| `/cashier` | `cashier` | 受付・会計 |
| `/pay` | `payment` | 決済待機（Square POS アプリを入れたスマートフォン） |
| `/customer-display` | `customerDisplay` | お客様表示（合計・お釣りをお客様に見せる） |
| `/receipts` `/register` | `cashier` | 領収書、レジ点検・精算 |
| `/menu` `/coupons` | `cashier` | メニュー管理、クーポン |
| `/sales` `/staff` `/permissions` `/audit` `/surveys` | `cashier` | 売上管理、担当者管理、権限、操作ログ、アンケート |
| `/store` `/devices` | `cashier` | 店舗情報、機器設定 |
| `/wait/<番号札>` `/survey` | — | お客様の待ち状況、アンケート（ログイン不要） |
| `/manual` | — | 全画面の操作マニュアル（印刷用） |

`admin` の役割は、開発・運営用にすべての画面を使えます。画面ごとの詳しい動きは [仕様](docs/specification.md) を参照してください。

## 必要なもの

- Node.js 24、npm
- Firebase プロジェクト（Authentication のメール／パスワード、Firestore。公開には Blaze プランの App Hosting）
- 任意：Square アカウントと Square POS アプリ（カード・電子マネー決済）、Server Direct Print に対応した Epson のレシートプリンタ、キーボードとして入力する QR リーダー

## クイックスタート

```sh
npm install
cp .env.example .env.local   # Firebase の Web アプリの設定と、サービスアカウントの場所を書く
npm run dev
```

1. Firebase Console で Web アプリを作り、`.env.local` の `NEXT_PUBLIC_FIREBASE_*` と `FIREBASE_PROJECT_ID` を埋めます。
2. Admin SDK のサービスアカウントの秘密鍵 JSON を `service-account.local.json` としてプロジェクト直下に置きます（`.gitignore` の対象。commit しないこと）。
3. `firebase.example.json` を `firebase.json` にコピーし、Firestore のルールとインデックスを反映します：`firebase deploy --only firestore:rules,firestore:indexes --project <プロジェクトID>`
4. ログイン用のアカウントを作ります：`npm run create-user`（対話形式。役割も設定する）
5. `http://localhost:3000` を開いてログインし、運営用 `admin` アカウントの「担当者管理」で最初の責任者を登録します。

Firebase を設定していないときは、設定の案内を表示します（架空の決済を成功扱いにはしません）。詳しい手順・App Hosting への公開・Square とプリンタの接続は [導入の手順](docs/setup.md) を参照してください。

## 環境変数

`.env.example` を `.env.local` にコピーして使います。App Hosting では `apphosting.yaml`（`apphosting.example.yaml` をコピーして作る）と Firebase Console のバックエンドの設定、秘密の値は Secret Manager に置きます。

| 変数 | 内容 |
| --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY` `_AUTH_DOMAIN` `_PROJECT_ID` `_APP_ID` | Firebase の Web アプリの設定（ブラウザに配る公開の値） |
| `FIREBASE_PROJECT_ID` | サーバー（Admin SDK）が使うプロジェクト ID |
| `FIREBASE_ADMIN_AUTH_MODE` | `service-account`（ローカル。既定）または `adc`（App Hosting） |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | サービスアカウントの秘密鍵 JSON の場所（既定は `./service-account.local.json`） |
| `APP_ORIGIN` | 公開する HTTPS のオリジン（Square の戻り先・番号札の QR に使う） |
| `SQUARE_APPLICATION_ID` `SQUARE_LOCATION_ID` `SQUARE_API_VERSION` | Square の設定 |
| `SQUARE_ACCESS_TOKEN` | Square のアクセストークン（**秘密**。App Hosting では Secret Manager） |
| `EPSON_SDP_SECRET` | レシートプリンタの接続 URL に付ける合言葉（**秘密**。設定したときだけ印刷する） |
| `EPSON_PAPER_MM` `EPSON_LOGO_KEY` | 任意。58mm 紙を使うとき・プリンタに登録したロゴを使うとき |

店名・住所・登録番号などの店舗の情報は、環境変数ではなく画面（「店舗情報」）から Firestore に入れます。リポジトリに店舗の情報を置かないためです。

## 開発

```sh
npm run dev            # 開発サーバー
npm run typecheck      # 型チェック
npm test               # 単体テスト（node:test）
npm run test:ui        # 画面テスト（Playwright Component Testing。PC・iPad・スマートフォン幅）
npm run build          # 本番ビルド
npm run manual:images  # 使い方の画面の画像（public/manual）を撮り直す
npm run receipt-images # assets/ の画像を、レシートに印字する白黒の点に変換する
npm run app-icons      # ホーム画面のアイコンを作る
```

画面テストのブラウザはプロジェクト内の `.playwright-browsers/` に入れます（`PLAYWRIGHT_BROWSERS_PATH=.playwright-browsers npx playwright install chromium`）。

## ディレクトリ構成

```text
src/app/              画面（App Router）と API ルート（src/app/api）
src/components/       画面の部品
src/hooks/            Firestore のリアルタイム購読・端末の状態
src/lib/              業務のロジック（orders・register・coupons・printer・square・staff など。domain.ts は純粋な計算、service.ts はサーバーの処理）
src/types/            型定義
scripts/              アカウント・担当者の作成、画像の変換などのコマンド
tests/                単体テスト
ui/                   画面テスト（ui/mocks は Firebase などの置き換え）
public/manual/        使い方の画面の画像
assets/               レシートに印字するロゴ・決済のマークの元画像
docs/                 導入の手順・仕様・受入確認
firestore.rules       Firestore のセキュリティルール（クライアントからの書き込みはすべて禁止し、API 経由にする）
```

## ドキュメント

- [導入の手順](docs/setup.md) — ローカル、Firebase、アカウント、App Hosting、Square、レシートプリンタ、PWA
- [仕様](docs/specification.md) — 画面と業務の流れ、税・割引、レジ点検・精算、担当者と権限、クーポン、印刷、Firestore の構造
- [受入確認](docs/acceptance.md) — 実環境での手動確認のチェックリスト

## セキュリティ

- 秘密の値（`.env.local`、サービスアカウントの JSON、Square のアクセストークン、`EPSON_SDP_SECRET`）は commit しないでください。`.gitignore` で除外しています。
- Firestore へのクライアントからの書き込みはルールですべて禁止し、変更は認証済みの API がサーバーで検証してから行います。お金を扱う操作は担当者のトークンも確かめ、操作ログに残します。
- 脆弱性を見つけたときは、公開の Issue ではなくリポジトリの所有者に直接知らせてください。

## ライセンス

[MIT License](LICENSE)

`assets/square-payments.png` と、それから作った `src/lib/printer/payments.ts` の決済のマーク（Square・Visa・Suica など）は、それぞれの権利者の商標です。MIT License の対象外で、使うときは各社の利用条件に従ってください。`assets/solalabs-logo.png`（SoLaLabs のロゴ）も同様です。

## 参考

- [Next.js](https://nextjs.org/docs)
- [Firebase App Hosting](https://firebase.google.com/docs/app-hosting)、[Firestore のリアルタイム購読](https://firebase.google.com/docs/firestore/query-data/listen)、[カスタムクレーム](https://firebase.google.com/docs/auth/admin/custom-claims)
- [Square POS API（Mobile Web）](https://developer.squareup.com/docs/pos-api/web-technical-reference)、[POS API と Payments API の連携](https://developer.squareup.com/docs/pos-api/payments-integration)

## セキュリティ更新後の端末設定

- お客様表示には `customerDisplay`、決済待機には `payment` の専用アカウントを作成します。`npm run create-user` の対話形式で選択できます。既存の `cashier` アカウントを流用していた端末は、専用アカウントでログインし直してください。
- アプリと `firestore.rules` はセットで反映してください。旧ルールでは専用ロールの読み取りが拒否されます。運営用 `admin` はお客様が触る端末には使いません。
- 担当者のパス変更・再設定や無効化を行うと、その担当者の既存セッションは失効します。再度担当登録してください。
- アンケートは実在する番号札の注文ごとに1回だけ回答できます。番号札なしの `/survey` ではQRから開く案内を表示します。番号札を共有した場合も、注文全体で1回答です。
