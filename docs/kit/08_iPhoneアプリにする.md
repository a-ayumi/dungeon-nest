# 08 iPhone アプリにする（Web ゲーム → App Store）

作ったゲームはどれも Vite + TypeScript の Web ゲーム（Three.js / matter-js / Canvas）。iPhone アプリにする方法は 2 つ実際に使った。

| 方法 | 使った作品 | 向き | 手間 |
|---|---|---|---|
| **A. Capacitor で包む** | mastermind（CODE GAMBIT） | Web ゲームをそのままアプリに。触覚・広告（AdMob）・課金をプラグインで足す | 小 |
| **B. Swift のアプリに WKWebView で入れる** | PENWorld（PULSAR） | ホーム画面ウィジェット・Dynamic Island・StoreKit 2 など **iPhone だけの機能が主役**のとき | 大 |

迷ったら **A**。ウィジェットや Live Activity が要るときだけ B。Unity で作り直す必要はない（Unity は新しく 3D を本格的に作るときの選択肢。`../20261218_ゲームエンジン比較（iPhone×AI）.md`）。

## A. Capacitor（mastermind の手順。詳しくは `a-ayumi/mastermind` の `docs/IOS_RELEASE.md`）
1. `npm i @capacitor/core @capacitor/ios` と `@capacitor/cli`、`capacitor.config.ts`（`appId`・`appName`・`webDir: 'dist'`）
2. `package.json` に `ios:sync`（`npm run build && npx cap sync ios`）と `ios:open`（`npx cap open ios`）
3. Mac で `npm ci && npm run ios:sync && npm run ios:open` → Xcode の Signing & Capabilities で Team を選び、実機かシミュレータで ▶
4. Product → Archive → Distribute App → App Store Connect → Upload → TestFlight で自分の iPhone に入れて確かめる
- プラグイン: `@capacitor/haptics`（触覚）、`@capacitor-community/admob`（広告＋ATT の許可ダイアログ）
- ゲームの中身（`src/core/`）は DOM に直接さわらない形にしておくと、アプリの橋渡し（`src/native/iosBridge.ts`）だけ足せばよい

## B. Swift ＋ WKWebView（PENWorld の形。`a-ayumi/PENWorld` の `ios/`）
- Xcode のプロジェクトは手で作らず **XcodeGen の `ios/project.yml`** から作る（AI が読み書きしやすい・差分が見やすい）
- `ios/scripts/build-web.sh`: Web を `VITE_NO_SW=1 npm run build`（Service Worker を切る）→ `dist/` を `App/Resources/WebDist/` へ写す
- Web は独自スキーム（`WKURLSchemeHandler`）で読む。ゲームの数の計算を Swift 側にも持つときは SwiftPM のパッケージに分けて `swift test`
- `ios/scripts/game-qa.sh`: 出す前の関所。Swift のテスト・WebDist の大きさ（合計 3MB・JS 1.2MB まで）などを PASS / WARN / FAIL で出す

## 出す前のチェック（両方に共通）
- **アイコン** 1024×1024・透過なし。スプラッシュ
- **Privacy Manifest**（`PrivacyInfo.xcprivacy`）: UserDefaults・広告・ATT を申告。Xcode の Copy Bundle Resources に入っているか確かめる
- **プライバシーポリシーとサポートの URL**: GitHub Pages に `privacy.html`・`support.html` を置けば足りる
- **広告**: TestFlight までは Google のテスト用 ID のまま。本番 ID に替えるのは出す直前（Info.plist の `GADApplicationIdentifier` と広告ユニット ID）
- **課金**: 「購入を復元」ボタンは必須。買えたか・変わったかが一目でわかる画面にする（Apple の HIG の In-App Purchase に合わせる。PENWorld で「買えたかわからない」と言われて直した）
- **説明文・キーワードに他社の商品名を入れない**（審査ガイドライン 2.3.7 で止められる）
- **審査メモ**（英語）に、ウィジェットの出し方など審査する人が迷う所を書く
- スクリーンショットは 6.9 インチ（1290×2796・透過なし）。ウィジェットは**実機で撮る**
- 説明文などのコピペ素材は 1 枚にまとめておく（PENWorld の `ios/AppStoreAssets/APP_STORE_METADATA.md` が見本）

## スマホで実際に起きたこと
| 起きたこと | 直し方 |
|---|---|
| 小さいボタンが押しにくい（mastermind のコイン・スロット） | 当たりの範囲を見た目より広げる。目安は Apple の 44pt 以上。393×852 で実際に押して確かめる |
| 画面の比率でステージが崩れる | ステージの比率を固定（mastermind は 480:448）して、余白で合わせる |
| 音が鳴らない（iPhone） | Web Audio は**最初のタップ**で鳴らし始める（ironuridaso） |
| 上下が切れる（ノッチ・ホームバー） | `env(safe-area-inset-*)` の余白を入れる |
| スマホが熱い | 1 秒の描く回数をしばる・さわらないと半分・重い効果は低画質で切る |
