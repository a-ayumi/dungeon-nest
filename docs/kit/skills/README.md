# ゲームのリポジトリに入れるスキル（正本）
2026-12-29 に入れた。Claude Code（`.claude/skills/`）と Antigravity（`.agents/skills/`）の両方に同じ物を置く。直すときはここ（hub）を直して配り直す。

| スキル | 元 | いつ効く |
|---|---|---|
| spec-driven-development | addyosmani/agent-skills（MIT・702dac3） | 作る前に仕様を書く（新しいゲーム・大きな機能） |
| planning-and-task-breakdown | 同上 | 仕様を小さな作業に分ける |
| incremental-implementation | 同上 | 薄く作って確かめてから広げる（100 行書く前に試す） |
| debugging-and-error-recovery | 同上 | 動かない・落ちるとき（再試行は 3 回まで＝hub の決まりが優先） |
| code-review-and-quality | 同上 | 出す前の見直し |
| performance-optimization | 同上 | 重い・カクつく（ゲームのフレーム） |
| security-and-hardening | 同上 | 鍵・外の文字・課金まわり |
| shipping-and-launch | 同上 | 出す前の確かめ（kit の 11・12 と合わせて） |
| gemini-api-dev | google-gemini/gemini-skills（Apache-2.0・f4f25e3） | Gemini API を使うコードを書くとき（キーは `.env.local`・コードに書かない） |
| ui-ux-pro-max | nextlevelbuilder/ui-ux-pro-max-skill（MIT・c5bf3c9・tests は除いた） | 画面・メニュー・HUD・ボタンの見た目と使いやすさ（触る所 44px 以上・コントラスト 4.5:1・安全な余白・動きを減らす設定）。`python3 scripts/search.py "<言葉>" --domain ux` などで手元のデータを引く（外に送らない）。作りは Web のページ寄りなので、ゲームでは**メニュー・設定・結果画面・ストアの紹介ページ**に使う |

- 選んだ理由と、入れなかった物: `resources/ai-tools/20261229_Antigravityの第2の脳（7つのリポジトリ）.md`
- 各スキルのフォルダに元のライセンス（LICENSE）を入れてある。中身は英語のまま（翻訳すると元と食い違うため）
- 決まりがぶつかったら、そのリポジトリの AGENTS.md（PENWorld は CLAUDE.md）と hub の CLAUDE.md が優先
