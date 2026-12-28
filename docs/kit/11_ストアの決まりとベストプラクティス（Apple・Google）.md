# 11 ストアの決まりとベストプラクティス（Apple・Google・2026-12-27 調べ）

> 2026-12-28 決まり（お金・登録・外への送信は基本 NG）: **RevenueCat/purchases-capacitor は NG**。RevenueCat への登録が要る → mastermind は登録なしの `@capgo/native-purchases` に替えた

公式の決まり（守らないと出せない）と、公式が勧めるやり方（良いアプリになる）を分けて書く。日付は 2026-12-27 時点。**出す前に公式ページでもう一度確かめる**（毎年変わる）。iPhone アプリにする手順は `08`、課金と iOS の注意は `10`。

## Apple（App Store）
### 決まり
| 決まり | 中身 | 出典 |
|---|---|---|
| **Xcode 26・iOS 26 SDK で作る** | 2026-04-28 から、App Store Connect に上げるビルドは Xcode 26 以降・iOS 26 SDK が必須 | [Apple: SDK minimum requirements](https://developer.apple.com/news/upcoming-requirements/) |
| **新しい年齢区分（4+・9+・13+・16+・18+）の質問に答える** | 2026-01-31 までに新しい質問票に答えないと、アップデートが出せない。アプリ内の作った文・AI チャット・暴力表現・アプリ内の制御も聞かれる | [Age Rating Updates](https://developer.apple.com/support/upcoming-requirements/requirement-20260131a) |
| **Privacy Manifest（`PrivacyInfo.xcprivacy`）** | 「理由が要る API」（UserDefaults・起動からの時間・ディスク容量など）を使うなら理由を書く。2024-05-01 から無いと受け付けない。Apple の一覧に載る SDK（広告 SDK・Capacitor など）は SDK 側の manifest と署名が要る → **SDK は新しい版に上げる** | [Privacy updates](https://developer.apple.com/news/?id=r1henawx)・[Third-party SDK requirements](https://developer.apple.com/support/third-party-SDK-requirements) |
| **「購入を復元」**（3.1.1） | 買い切り（非消費型）があるなら必須 | App Review Guidelines |
| **最低限の機能**（4.2） | Web をそのまま包んだだけのアプリは落ちやすい。**アプリならではの価値**（オフライン・振動・ウィジェット・通知・Game Center・課金）を入れる。PENWorld のウィジェットは強い材料 | App Review Guidelines |
| **ATT**（トラッキングの許可） | 広告をパーソナライズするなら許可ダイアログ（`NSUserTrackingUsageDescription`）。しないなら出さない | App Review Guidelines 5.1.2 |
| **アカウントを作れるなら、アプリの中で削除できる**（5.1.1(v)） | 今の作品はアカウントなしなので対象外。オンライン対戦などで足すときに注意 | App Review Guidelines |
| 審査ガイドラインの改訂（2026-10） | 検索結果・製品ページの画像の決まり（2.3.14 で値引きの表示を禁止）など。**二次情報なので出す前に本文で確かめる** | [Apple の告知](https://developer.apple.com/news/?id=7j1f99yf)・[PPC Land](https://ppc.land/apples-rule-2-3-14-bans-discount-prices-in-app-store-creative-assets/) |

### ベストプラクティス（HIG など）
- さわる物は **44pt 以上**、上下は **safe area**、文字は Dynamic Type で大きくしても崩れない
- **「視差効果を減らす」（`prefers-reduced-motion`）** に合わせて揺れ・点滅を弱める
- 振動（Haptics）は「手応え」にだけ使う（押すたびではない）
- **レビューのお願いは `requestReview`（SKStoreReviewController）で**、気持ちよく勝った直後などに。Apple が 1 年に 3 回までに抑える。自前のダイアログで星を聞かない
- 課金: 中身を見せてから値段、結果はアラート、試せるなら試させる（`10` の 3 章）。**Xcode の StoreKit 設定ファイル（`.storekit`）で、Apple に上げずに買う・復元・返金を試す**
- 審査メモに「どこを見ればいいか」（ウィジェットの出し方・課金の場所）を英語で
- アクセシビリティ: VoiceOver で主なボタンが読める（`aria-label`）、色だけで区別しない

## Google（Google Play）
### 決まり
| 決まり | 中身 | 出典 |
|---|---|---|
| **Android 16（API 36）を対象に作る** | 2026-08-31 から、新しいアプリとアップデートは API 36 以上。既存のアプリは API 35 以上でないと新しい端末の人に見えなくなる | [Target API level requirements](https://support.google.com/googleplay/android-developer/answer/11926878) |
| **個人アカウントは 12 人・14 日のクローズドテスト** | 2023-11-13 以降に作った個人の開発者アカウントは、12 人以上が 14 日続けて参加したクローズドテストのあとでないと本番に出せない（内部テスト・オープンテストは数えない）→ **2 週間を最初から計画に入れる** | [App testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465) |
| **データセーフティの申告** | 集める情報（広告 SDK が集める物も）を Play Console で申告。アカウントがあるならアプリ内と Web の削除の入口 | [Account deletion](https://support.google.com/googleplay/android-developer/answer/13327111) |
| **16 KB ページサイズ** | ネイティブのコード（.so）を含むなら対応が必須（2025-11-01 から）。Web だけなら関係なし。広告 SDK は新しい版に | [Android Developers Blog](https://android-developers.googleblog.com/2025/05/prepare-play-apps-for-devices-with-16kb-page-size.html) |
| **Android vitals の「悪い振る舞い」の線** | ユーザーが感じるクラッシュ率 1.09%・ANR 率 0.47%（機種ごとは 8%）を超えると Play で見えにくくなり、警告も出る。2027-02-15 からメモリの線も | [Android vitals](https://developer.android.com/google/play/vitals) |
| Play Billing Library の版 | 古い版は毎年使えなくなる。Play Console の通知どおり新しい版へ | Play Console |

### ベストプラクティス
- **PWA をそのまま Play に出せる**（TWA）: Bubblewrap（GoogleChromeLabs/bubblewrap・Apache-2.0・★3.2k）か PWABuilder で Android アプリに包む。**必要なのは `manifest.webmanifest`・Service Worker・HTTPS・Digital Asset Links**。注意: `assetlinks.json` はドメインの根（`/.well-known/`）に置くので、`a-ayumi.github.io/リポジトリ名/` のままでは置けない → **自分のドメイン**か、ユーザーサイト用のリポジトリ（`a-ayumi.github.io`）が要る
- 子ども向けに見えるなら「ファミリー」ポリシー（広告の種類が限られる）。対象年齢は正直に
- 広告（AdMob）は EU・英国の同意画面（UMP）を出す。iOS でも同じ SDK で出せる
- レビューは In-App Review API で（回数は Google が抑える）

## 道具（GitHub・2026-12-27 に確かめた）
利用者の決まり: お金・登録・外への送信が要る物は基本 NG（hub の CLAUDE.md）。
| 道具 | 何に | ライセンス・★ |
|---|---|---|
| fastlane/fastlane | スクショ・メタデータ・TestFlight / Play への提出をコマンドで（「操作は全部 Claude Code で」と相性がよい） | MIT・★42.7k |
| **Cap-go/capacitor-native-purchases**（`@capgo/native-purchases`） | Capacitor のアプリに StoreKit 2 / Play Billing の課金を**直接**つなぐ。登録・サーバーなし（iOS 側のコードに通信が無いことを読んで確かめた）。mastermind で使用中 | MPL-2.0・★51 |
| ~~RevenueCat/purchases-capacitor~~ | RevenueCat への登録が要るので **NG**（2026-12-28 に mastermind から外した） | MIT |
| j3k0/cordova-plugin-purchase | サーバーなしで課金をつなぐ別案 | ライセンスを GitHub が判別できない・★1.4k |
| capacitor-community/admob | 広告（UMP の同意・ATT も扱える）。mastermind で使用中 | MIT・★304 |
| capacitor-community/in-app-review | `requestReview` / In-App Review を Web から呼ぶ | MIT・★240 |
| GoogleChromeLabs/bubblewrap・pwa-builder/PWABuilder | PWA → Play 用の Android アプリ | Apache-2.0・★3.2k ／ ★3.9k |
