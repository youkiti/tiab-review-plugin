# TiAb Review Plugin

Chrome拡張機能 - Systematic Reviewのタイトル・抄録スクリーニングを効率化するツール

[Chrome store](https://chromewebstore.google.com/detail/tiab-review-plugin/alejlnlfflogpnabpbplmnojgoeeabij?hl=ja)で公開されてます。

Cochrane Colloquium 2026 で発表したポスター: [PDF](https://youkiti.github.io/tiab-review-plugin/poster/tiab-review-plugin-colloquium2026-poster.pdf)（[発表 / Presentations](#発表--presentations) に概要）

## 必要条件

- **Node.js** 22 系（`.nvmrc` と `package.json` の `engines` で指定。CI も同じファイルを参照）
- **npm** >= 10（Node 22 同梱）
- **Google Cloud CLI** (`gcloud`) - OAuth設定に使用

## セットアップ

### 1. 依存関係のインストール

```bash
npm install
```

### 2. Google Cloud CLI のインストール

```bash
# Ubuntu/Debian
sudo snap install google-cloud-cli --classic

# macOS
brew install google-cloud-sdk

# Windows (PowerShell)
(New-Object Net.WebClient).DownloadFile("https://dl.google.com/dl/cloudsdk/channels/rapid/GoogleCloudSDKInstaller.exe", "$env:Temp\GoogleCloudSDKInstaller.exe")
& $env:Temp\GoogleCloudSDKInstaller.exe
```

### 3. Google Cloud プロジェクトのセットアップ

```bash
# ログイン
gcloud auth login

# 新しいプロジェクトを作成（または既存のプロジェクトを使用）
gcloud projects create tiab-review-plugin --name="TiAb Review Plugin"
gcloud config set project tiab-review-plugin

# 必要なAPIを有効化
gcloud services enable sheets.googleapis.com
gcloud services enable drive.googleapis.com
```

### 4. OAuth 2.0 クライアントIDの作成

拡張機能は `chrome.identity.launchWebAuthFlow` でOAuth認可を行うため、クライアントの種類は「ウェブ アプリケーション」を使用します（「Chrome拡張機能」種別ではありません）。

1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials) を開く
2. 「認証情報を作成」→「OAuthクライアントID」
3. アプリケーションの種類: **ウェブ アプリケーション**
4. 承認済みリダイレクトURIに次の2件を登録（末尾スラッシュ必須）:
   - `https://alejlnlfflogpnabpbplmnojgoeeabij.chromiumapp.org/`（ストア版）
   - `https://ifnejjicfekmighagknaacliiiliodgf.chromiumapp.org/`（dev版、`manifest.json` の `key` 保持時のID）
5. 作成されたクライアントIDを `.env` の `WEBAUTH_CLIENT_ID` に設定（下記参照）

### 5. 環境変数の設定

`.env.example` を `.env` にコピーして値を設定します。

| 変数名                 | 用途                                 | 必須                  |
| ---------------------- | ------------------------------------ | --------------------- |
| `WEBAUTH_CLIENT_ID`    | 拡張版 launchWebAuthFlow用 OAuth Client ID | 本番ビルド時     |
| `WEB_OAUTH_CLIENT_ID`  | GitHub Pages Web版 / Pickerページ用 OAuth Client ID | `build:web` 本番ビルド時 |
| `PICKER_API_KEY`      | Google Picker API key（HTTPリファラーとPicker APIに制限） | `build:web` 本番ビルド時 |
| `GCP_PROJECT_NUMBER`  | Picker `setAppId` に渡すGCPプロジェクト番号 | `build:web` 本番ビルド時 |
| `CLI_OAUTH_CLIENT_ID` / `CLI_OAUTH_CLIENT_SECRET` | コマンドラインからのプロジェクト作成用 OAuth クライアント（デスクトップ アプリ型） | `scripts/create-project.mjs` 実行時 |
| `GEMINI_API_KEY`       | Gemini API キー                      | Gemini モデル使用時   |
| `OPENROUTER_API_KEY`   | OpenRouter API キー（実験用CLIのみ） | 実験スクリプト実行時  |
| `TYPE_SAFE_API_KEY`    | TypeSafe API キー（実験用CLIのみ） | 実験スクリプト実行時  |

> **LLM プロバイダ**: Gemini / OpenRouter / OpenAI / Anthropic / TypeSafe / ローカル LLM に対応。v0.19.0 から Gemini に加えて OpenRouter モデル (`qwen/qwen3-235b-a22b-2507`, `deepseek/deepseek-v4-flash`) が選択可能。OpenRouter キーは https://openrouter.ai/keys で発行し、サイドパネルの「AI の接続」で「プロバイダ」を OpenRouter にして登録します。モデル欄には選んだプロバイダの候補だけが表示されます（環境変数は実験ランナー用途のみ）。

> **ローカル LLM**: Chrome 拡張のタイトル・抄録の一括判定と基準の最適化に使えます。Ollama はチャット用モデルを取得し、環境変数 `OLLAMA_ORIGINS=chrome-extension://*` を設定して再起動します。LM Studio はチャット用モデルを読み込み、Developer のローカルサーバーを起動します。「AI の接続」で「ローカル LLM」を選び、「Ollama」（ポート11434）または「LM Studio」（1234）で `/v1/chat/completions` の URL を入れ、「保存して接続テスト」を押して接続権限を許可します。初回はモデルの読み込みで数分かかります。URL は localhost・127.0.0.1・[::1] のみで、API キーは不要です。URL と取得したモデル一覧は端末内に暗号化せず保存します。AI データはこの PC のサーバーに送り、レビューと判定の保存には Google Sheets を使います。並列1・待機0・5件ごと保存で、Gemini の tier に依存しません。クラウド API より大幅に遅く、ベンチマーク結果はないためレビュー内検証で精度を確認してください。Web 版とフルテキスト AI 判定には対応しません。[詳しい設定](docs/help.html#ai-local-llm)。

> **TypeSafe**（2026-10 更新）: `jev-1.14.0` を選べます。キーは https://console.typesafe.ai/settings/keys で発行し、サイドパネルの「AI の接続」で「プロバイダ」を TypeSafe にして貼り付け、「確認して保存」を押します（環境変数 `TYPE_SAFE_API_KEY` は実験ランナー用途のみ）。判定理由の文章は返らず、基準の要素ごとの合致確率を記録します。基準の最適化には使えません。
> OpenRouter のキーだけでも `typesafe/jev-1.14`（OpenRouter 経由）を選べます。単価は入力 $0.042/100万トークン・出力無料（2026-09-18 時点の OpenRouter 表示）。

> **Gemini Decision 1**: 既存の Gemini API キーで `gemini-decision-1` を選べます。
> タイトル・抄録の一括判定では、文章の理由に代えて要素別の確率を記録します。全文 AI 判定では PDF をそのまま送り、凍結閾値 0.2305 で組入・除外を判定します。根拠のハイライト・基準の最適化は非対応です。
> タイトル・抄録の新しい Run は閾値 0.15 から始まり、確定してもプロジェクト共通の既定値は変わりません。

> **`WEBAUTH_CLIENT_ID` は dev/ストア共通の単一クライアントです。**
> リダイレクトURIが拡張機能IDから実行時に導出されるため、同じクライアントIDのまま2件のリダイレクトURI（上記手順4）を登録しておけば dev ビルド・ストアビルドの双方で動作します。

### Google Picker API の設定

共有された既存スプレッドシートは、最小権限の `drive.file` スコープで扱うため、ユーザーが Google Picker で明示的に選択したファイルのみアクセス対象になります。

1. Google Cloud Console で **Google Picker API** を有効化します。
2. API key を発行し、HTTPリファラーを `https://youkiti.github.io/*` と `https://docs.google.com/*`（ローカル検証時は `http://localhost:8080/*` も追加）に制限します。Picker は `docs.google.com` の iframe で描画されるため、`https://docs.google.com/*` が無いと Picker 内に「API デベロッパー キーが無効です」と表示されることがあります。
3. API制限は **Google Picker API のみ** にします。
4. GitHub Pages のWebビルド用に repository variables へ `PICKER_API_KEY` と `GCP_PROJECT_NUMBER` を設定します。
5. ローカル `.env` にも同じ値を設定します。


### 6. ビルド

```bash
# 開発ビルド（key 保持。WEBAUTH_CLIENT_ID 必須。認証を使わないローカル作業やCIでは
# ALLOW_NO_AUTH=1 npm run dev で警告のみに格下げできる）
npm run dev

# 本番ビルド（WEBAUTH_CLIENT_ID 必須 + key 削除）
npm run build

# ウォッチモード（開発中）
npm run watch
```

### 7. Chrome への読み込み

1. `chrome://extensions` を開く
2. 「デベロッパーモード」をON
3. 「パッケージ化されていない拡張機能を読み込む」→ `dist` フォルダを選択

## 開発コマンド

| コマンド              | 説明               |
| --------------------- | ------------------ |
| `npm run build`     | 本番用ビルド       |
| `npm run dev`       | 開発用ビルド       |
| `npm run watch`     | ホットリロード開発 |
| `npm run lint`      | ESLint実行（`.tmp/eslint/` にキャッシュ） |
| `npm run typecheck` | 型チェック         |
| `npm test`          | 全テスト実行（`npm test -- doi` でファイル名の部分一致に絞り込み） |
| `npm run create-project -- --title ... --ris ...` | コマンドラインからプロジェクトを作成（下記） |

## コマンドラインからプロジェクトを作る

プロジェクトの新規作成（スプレッドシート作成 → RIS 取り込み → 招待）を、拡張機能の画面を開かずにコマンド1回で実行できます。判定を依頼する側がプロジェクトを作って判定者を招待する運用で、RIS をスクリプトで生成している場合に使います。

```bash
# まず解釈結果だけを確認する（Google には接続しない）
node scripts/create-project.mjs --title "プロジェクト名" --ris path/to/records.ris --dry-run

# 作成と取り込み
node scripts/create-project.mjs --title "プロジェクト名" --ris path/to/records.ris

# 作成・取り込み・招待（指定した相手に Google から招待メールが届く）
node scripts/create-project.mjs --title "プロジェクト名" --ris path/to/records.ris --share a@example.com,b@example.com
```

初回のみ、Google Cloud Console で OAuth クライアントを作ります。

1. 「API とサービス」→「ライブラリ」で **Google Sheets API** と **Google Drive API** を有効にする（「セットアップ」の手順3を済ませていれば不要）
2. 「API とサービス」→「認証情報」→「認証情報を作成」→「OAuth クライアント ID」
3. アプリケーションの種類: **デスクトップ アプリ**（リダイレクト URI の登録は不要）
4. 作成されたクライアント ID とクライアント シークレットを `.env` の `CLI_OAUTH_CLIENT_ID` / `CLI_OAUTH_CLIENT_SECRET` に設定する

拡張機能・Web版と同じ Google Cloud プロジェクトに作ってください（同じプロジェクトなら、作ったプロジェクトを拡張機能でそのまま開けます。招待された判定者は、初回に「Googleで許可する」からシートを1回選びます）。ログイン情報（リフレッシュトークン）はリポジトリの外の `~/.tiab-review-plugin/cli-credentials.json` に保存されます。

オプションの一覧、同意画面の設定、うまくいかないときの対処、**自分の Google Cloud プロジェクトでこのコマンドを使いたい人向けの手順（AI アシスタントに手伝わせるときの進め方を含む）**は [scripts/create-project/README.md](scripts/create-project/README.md) にあります。

## 最短手順

起動は `npm ci` → `.env.example` を参考に `.env` に認証設定 → `npm run dev` →
`chrome://extensions` から `dist/` を読み込む。設定値の取得は上の「セットアップ」を参照。
開発中は `npm run watch`（Web版は `npm run watch:web`）を使う。
依存共有済みの worktree ではインストールを省き、認証不要のコンパイル確認には
`ALLOW_NO_AUTH=1 npm run dev` を使える。認証設定のない成果物は配布しない。

| 目的 | 最短コマンド |
| --- | --- |
| 対象テスト | `npm test -- doi`（ファイル名の部分一致） |
| 全品質検査 | `npm run typecheck && npm run lint && npm test && npm run check:structure` |
| 拡張 production 検証 | `WEBAUTH_CLIENT_ID=placeholder npm run build` |
| Web production 検証 | `WEB_OAUTH_CLIENT_ID=placeholder PICKER_API_KEY=placeholder GCP_PROJECT_NUMBER=000000000000 npm run build:web` |
| 実測時間・通信量 | `npm run bench`（準備・条件は [性能計測手順](scripts/bench/README.md)） |
| バンドル量の計測 | `npm run bench:bundle` |
| バンドル予算検査 | `npm run check:bundle`（両版を計測して比較） |

プレースホルダーによる両productionビルドはコンパイル検証専用で、配布・アップロードしない。
`src/sidepanel/` の変更は両版に入るため、両ビルドを通す。

### どこに何を足すか

| 変更内容 | 追加・変更先 |
| --- | --- |
| 新しい画面機能・処理の調整 | `src/sidepanel/features/`（フルテキスト画面は `src/fulltext/`、Web専用は `src/webapp/`） |
| LLM機能 | `src/sidepanel/features/llm/`。外部からは軽い入口 `lazy.ts` のみ参照（AIタブ初回選択時に本体を読み込む） |
| フルテキストタブ機能 | `src/sidepanel/features/fulltext/`。外部からは軽い入口 `lazy.ts` のみ参照（フルテキストタブ初回選択時に本体を読み込む。担当セット選択の初期化のみプロジェクト読み込み時に必須のため `features/fulltext-assignment-selection.ts` に分離） |
| ドメイン純関数・保存 API | `src/lib/` / `src/lib/sheets/` |
| ブラウザ間の platform 差分 | `src/platform/` |
| 設定の既定値 | 該当機能のモジュール。シート設定は `src/lib/sheets/config-schema.ts`、ML停止基準は `src/lib/ml/cmh-defaults.ts`、列定義は `src/lib/sheets/schema.ts` |
| テスト | `tests/<name>.test.ts`（`node:test` + `node:assert/strict`） |
| CI | `.github/workflows/build-check.yml` |
| 構造検査の基準値 | `scripts/structure-baseline.json` |
| バンドル予算 | `scripts/bundle-budget.json` |

依存方向は「画面 → 処理の調整 → ドメイン純関数 / 保存API → platform」。
型・既定値からUIや通信を参照しない。新規ファイルは200〜500行を目安に、変更理由とテスト境界が
共通の処理をまとめる。800行超の新規ファイルは設計レビュー対象で、構造検査が失敗する。
既存の超過は改善対象として増減を表示し、コメントを削って行数を合わせない。

構造検査は相対import（型・動的importを含む）の新規違反・循環を検出する。
基準値の更新は `node scripts/check-structure.mjs --update-baseline`。
予算の更新は `npm run bench:bundle` 後に `node scripts/check-bundle-budget.mjs --update-budget` で行う
（実測初期JS量の101%、バイト単位で切り上げ）。既存の統計を使う場合は
`node scripts/check-bundle-budget.mjs --stats .tmp/bench/bundle-stats-<日時>.json`。
基準値・予算を更新するときは、設計上の理由をコミットに書く。検査を通すだけの引き上げはしない。
重要な契約の参照先は [AGENTS.mdの参照先索引](AGENTS.md#参照先索引)、詳細は同ファイルの
「開発規約（依存方向・ファイル規模・CI 回帰条件）」を参照。

## Codex PR自動レビュー

このリポジトリでは GitHub Actions の `Codex PRレビュー` ワークフローで、PR作成・更新・再オープン時に Codex が自動レビューコメントを投稿します。

有効化に必要なリポジトリ設定:

- GitHub Secrets に `OPENAI_API_KEY` を登録してください。
- Actions の `GITHUB_TOKEN` に Pull requests と Issues への書き込み権限を許可してください。
- fork 由来のPRでは Secrets 保護のため、このワークフローは実行されません。外部コントリビューターPRも自動レビューしたい場合は、OpenAI Codex のCode review設定側でAutomatic reviewsを有効化する運用を検討してください。

レビュー指示は [.github/codex/prompts/pr-review.md](.github/codex/prompts/pr-review.md) にあります。

## Chrome Web Store への提出（リリース手順）

- リリースは `npm run release`（修正・小変更）または `npm run release:major`（機能追加）。1回の実行で、リリース用ブランチと PR の作成、CI の必須チェック待ち、マージ、ストア用ビルドと審査提出、版タグと GitHub Release の作成まで進みます（過去の版にはタグを打ちません）。版上げは `package.json`・`package-lock.json`・`src/manifest.json`・`src/sidepanel/sidepanel.html` に加えて `CITATION.cff` の5ファイルを書き換えます。途中で止まったら同じコマンドを再実行すると続きから進みます。前提: Windows の PowerShell、`gh` CLI のログイン、`.env` のストア API 認証。zip だけ作るときは `npm run build:release`（生成される **`dist.zip`** をデベロッパーダッシュボードにアップロードします。ファイル名は `dist.zip` 固定で、バージョン付きの名前ではアップロードできません）。
- `gh` CLI の導入（リリースを行う Windows の PC で1回）: PowerShell で `gh --version` を実行し、版が出なければ `winget install --id GitHub.cli` で入れて PowerShell を開き直します。次に `gh auth login` を実行し、「GitHub.com」「HTTPS」「Login with a web browser」を選んで、表示されたコードをブラウザに入れます。`gh auth status` でログインを確かめます。
- Chrome Web Store では `manifest.json` の `key` フィールドが禁止のため、本リポジトリでは **本番ビルド（production）時のみ** `dist/manifest.json` から `key` を自動的に除去します。
- `chrome.identity.launchWebAuthFlow` の認可には、ウェブ アプリケーション種別のOAuthクライアントをGCP側で作成し、承認済みリダイレクトURIにストア版・dev版それぞれの `https://<拡張機能ID>.chromiumapp.org/` を登録した上で、`.env` の `WEBAUTH_CLIENT_ID` に設定してください（詳細は上記「OAuth 2.0 クライアントIDの作成」参照）。
- `WEBAUTH_CLIENT_ID` が未設定の状態で本番ビルドすると、誤った `client_id` 混入防止のためビルドを失敗させます。
- 旧テスター配布（zip を Google Drive へコピーする `build:zip` / `build:zip:tester`）は正式リリースに伴い廃止しました（最終配布は v0.24.0）。

## 担当セット（複数人レビュー）

- 管理者は、文献取り込み後に「全員用キャリブレーション」と「残りのグループ分割」を一度だけ作成できます。
- 分割後は `References` シートの `screening_set` 列に `calibration` / `group-n` を保存します。
- 管理者は設定画面から各グループの担当者メールを編集できます。
- 一般ユーザーには、自分に割り当てられたセットと `calibration` のみ表示されます。
- 管理者（シートの編集者以上）も担当表に名前があれば、最初は自分の担当セット（キャリブレーションと未割当を含む）だけを表示します。他のセットはチェックを入れると表示できます。
- ウィザードで「今回は分割しない」を選ぶと再表示されませんが、管理者は設定画面から再表示できます。
- グループを検証用に使って AI の精度を先に確かめる手順は、ヘルプの[レビュー内検証（SWAR）の進め方の例](docs/help.html#ai-swar)にあります。

## AI一括判定の対象を限定する

- AIタブの「一括実行」から、AIに判定させる文献を限定できます（既定は従来どおり全件）。
- 担当セット（`calibration` / `group-n`）単位の一括選択と、個別チェックボックスの両方が使えます。
- 「人間がお試しスクリーニングした集合と同じものをAIに判定させて一致度を比較する」用途を想定しています。
- 選択内容はプロジェクト（スプレッドシート）に保存され、共同研究者にも共有されます。
- 選択できるのは最大1,000件です。選択中は実行上限（10/50/100/500/すべて）の指定が無効になり、選んだ分を全件実行します。

## フルテキストPDFの取り込み

- フルテキストPDFはプロジェクトのDriveフォルダ（`TiAb Review Plugin/{プロジェクト名}/fulltext/`）に保存し、Referencesシートの `fulltext_url` に記録することで初めて「入手済み」として扱われます。
- **Driveフォルダへ直接PDFを置くだけではアプリに登録されません**（`drive.file` スコープではアプリ外で保存されたファイルが見えないため）。フルテキストタブの「Driveに直接置かれたPDFを取り込む」ボタンから対象PDFをGoogle Pickerで選択し、対応する文献に対応付けて取り込んでください。
- Driveに直接置かれたPDFを取り込むと、取り込み元PDFのIDがReferencesシートの `fulltext_drive_source_id` / `fulltext_drive_copy_id` 列に記録されます。これにより、他のメンバーが同じPDFを取り込み済みかどうかが全員から分かるようになりました（以前は取り込んだ本人以外には「未取り込み」に見えることがありました）。
- 取り込み時は元ファイルをコピーしてfulltextフォルダへ複製します。元ファイルは自動削除されず、取り込み完了後の画面で明示的にゴミ箱へ移動できます（30日間復元可能）。

## オフライン同期

- 判定保存に失敗した場合はキューに退避し、オンライン復帰時や次回保存時に再送します
- 100件未満は `chrome.storage.local`、100件以上は IndexedDB に保存します

## LLMモデル履歴

- 既定のLLMモデルは `gemini-3.1-flash-lite` (GA, Temp 0) です。下記ベンチマークで速度・コスト効率に優れることを確認した上で、既定として採用しています。
- UI で選べる同梱モデルは以下の 11 つ（OpenRouter 経由の Jev を含む）。プロバイダごとに別の API キーが必要です:
  - **Gemini**: `gemini-3.1-flash-lite` (既定 / depression Recall 93.6%) / `gemini-3-flash-preview` (Recall 96.1%)
    / `gemini-decision-1`（タイトル・抄録では閾値0.15で Recall 96.1%、全文 AI 判定にも対応）
  - **OpenRouter** (v0.19.0+): `qwen/qwen3-235b-a22b-2507` (Recall 93.9% / Specificity 92.2% / 約 $0.135/1K件) / `deepseek/deepseek-v4-flash` (Recall 91.1% / Specificity 90.5% / 約 $0.756/1K件)
  - **OpenAI**: `gpt-5.6-terra` / `gpt-5.6-luna`
  - **Anthropic** (2026-11 評価): `claude-haiku-5-5` (depression Recall 95.7% / Specificity 65.3% / 約 $0.29/1K件。CQ1〜5 合算 90.0%) / `claude-sonnet-5-5` (depression Recall 87.5%（同梱の採用基準 Recall ≥ 0.90 を満たさない） / Specificity 92.5% / 約 $5.5/1K件)
  - **TypeSafe** (2026-10 更新): `jev-1.14.0`（OpenRouter 経由は `typesafe/jev-1.14`。拡張の既定閾値0.3で depression Recall 96.8% / CQ1〜5 合算 97.3%（252/259）。判定理由の文章は返らず、基準の要素別確率を記録）
- OpenRouter モデルは [experiments/openrouter-bench/](experiments/openrouter-bench/) の depression データセット全件 (N=1,993) ベンチで採用基準 (Recall ≥ 0.90) を満たした 2 モデルのみを同梱しています。
- TypeSafe `jev-1.14.0` は [experiments/typesafe-jev/](experiments/typesafe-jev/) で拡張の既定閾値0.3に固定して depression（Recall 96.8%）と CQ1〜5（合算 97.3%）を全件評価し、上と同じ同梱の採用基準 (Recall ≥ 0.90) を満たすため採用しています。アプリの一括判定では、TypeSafe は直 API・OpenRouter 経由とも手動 tier の設定に関係なく並列64で動作します。
- **OpenRouter カスタムモデル**: 上記同梱モデル以外の OpenRouter モデル（例: `anthropic/claude-3.7-sonnet`、`openai/gpt-4o-mini` 等）も、サイドパネルの「AI の接続」で OpenRouter を選び、「＋ 一覧にないモデルを追加」からモデル ID を手入力できます。「テストして保存」を押すと実 API を 1 回叩き、スクリーニング用 JSON 出力が返ったモデルだけがブラウザに保存され、以降モデル選択肢に出現します（最大 20 件）。カスタムモデルは当ツールのベンチマーク対象外のため、組入精度は各自で必ず検証してください。
- `gemini-decision-1` は [全件評価](experiments/gemini-decision-1/report.md)で閾値0.3でも Recall 92.5% と同梱基準を満たします。
  新規 Run の閾値は0.15（Recall 96.1%）とし、既定モデルは変えません。
  並列数は free / tier1 / tier2 / tier3 で1 / 4 / 16 / 40です（[算出と実測](experiments/gemini-decision-1-concurrency/report.md)）。
- **2026-05 以降は `latest` エイリアス (`gemini-flash-lite-latest` / `gemini-flash-latest`) ではなく、ベンチマーク済みの固定バージョン ID を採用しています**。Google がエイリアス実体を更新した際の挙動変化 (Recall・コスト) を防ぐためです。例として `gemini-3.5-flash` (depression Recall 93.2%) が将来 `gemini-flash-latest` の実体になった場合でも、UI 上のユーザー設定は影響を受けません。
- 既存ユーザーの設定 (`llm_model = gemini-flash-lite-latest` 等) は、Config シート読み込み時に自動で固定 ID へマイグレーションされます ([src/lib/gemini-api.ts](src/lib/gemini-api.ts) の `MODEL_ID_MIGRATIONS`)。
- Run の集約は、呼び出しに指定したモデルID（`requested_model` / 既存の `model`）で行います。
- Gemini API応答に含まれる実モデルバージョンは、`model_version` として `LLM_Executions` / `LLM_Runs` / 判定noteに保存します。
- 各モデルのスクリーニング精度比較は下の「LLMスクリーニング精度ベンチマーク」を参照してください。

## LLMスクリーニング精度ベンチマーク

`experiments/` 配下で複数モデルを 7 データセット (depression / cq1–cq5 / wilson、計約 22,000 件) で評価しています。
threshold=0.5 固定（TypeSafe `jev-1.14.0` は0.3を主とし0.5を併記、`gemini-decision-1` は0.15を主とし0.3を併記）、主指標は Recall (Sensitivity)。

評価の生の結果とレポートは Zenodo で公開しています（https://doi.org/10.5281/zenodo.24156256）。題名・抄録と、再配布を確かめられなかった元データは含みません。 / Raw evaluation results and reports are archived on Zenodo (https://doi.org/10.5281/zenodo.24156256); titles, abstracts and source data whose redistribution could not be confirmed are not included.

### depression データセットでの代表的結果 (n=1,993, 陽性 280 件)

| モデル | 条件 | Recall | Precision | Fβ(7) | ms/件 | $/1K件 (推定) |
|---|---|---|---|---|---|---|
| **`gemini-3-flash-preview` (B4)** | Temp 1.0 / TopP 0.95 / Think LOW | **96.1%** | 53.4% | 95.0% | ≈300 | 約 $1.70 |
| `gemini-3.1-flash-lite` (GA) | Temp 0 | 93.6% | 61.6% | 92.6% | 9 | 約 $0.30 |
| `gemini-3.1-flash-lite-preview` | Temp 0 | 92.9% | 62.4% | 92.0% | 15 | 約 $0.30 |
| `gemini-3.5-flash` (参考・採用見送り) | Temp 1.0 / TopP 0.95 / Think MINIMAL | 93.2% | 54.6% | 91.9% | 31 | $1.93 |
| `gemini-3.6-flash` (参考・採用見送り) | Temp 1.0 / TopP 0.95 / Think LOW | 94.6% | 49.6% | 93.0% | 31 | $1.70 |
| `gemini-3.5-flash-lite` (参考・採用見送り) | Temp 1.0 / TopP 0.95 / Think LOW | 91.8% | 64.4% | 91.0% | 5 | $0.41 |
| `gemini-3.7-flash` (参考・採用見送り) | Temp 1.0 / TopP 0.95 / Think MEDIUM | 91.1% | 65.6% | 90.4% | 57 | $3.27 |
| `gemini-3.8-flash` (参考・採用見送り) | サンプリング未指定 / Think LOW | 88.9% | 72.2% | 88.5% | 41 | $0.98 |
| `jev-1.14.0` (TypeSafe, 採用) | 総合 Noul 1問 / **閾値0.3**（他の行は0.5） | 96.8% | 36.6% | 93.7% | ≈70 | 約 $0.03（OpenRouter） |
| `claude-haiku-5-5` (Anthropic, 採用) | effort low（アプリの設定） | 95.7% | 31.1% | 91.9% | 258 | 約 $0.29 |
| `claude-sonnet-5-5` (Anthropic, 同梱の基準未達・注記して同梱) | effort low（アプリの設定） | 87.5% | 65.5% | 86.9% | 392 | 約 $5.53 |
| `gemini-decision-1`（採用） | 総合 Noul 1問 / **閾値0.15**（括弧内0.3） | 96.1%（92.5%） | 46.1%（56.9%） | 94.0%（91.4%） | ≈280 | 約 $0.05 |
| `gemini-decision-2`（参考・採用見送り） | 総合 Noul 1問 / **閾値0.15**（括弧内0.3） | 95.4%（94.3%） | 48.3%（57.1%） | 93.5%（93.1%） | ≈260 | 約 $0.05 |

**所見**:
- `gemini-decision-1` は閾値0.15で Recall 96.1% / Specificity 81.7% / Precision 46.1%、見落とし11件。
  閾値0.3では92.5% / 88.6% / 56.9%、見落とし21件、Fβ(7) 91.4%です。ROC AUC は0.958。
  入力約470トークン/件・出力0、depression 1,993件で $0.094（約 $0.05/1K件）。
  評価は総合1問で、アプリは要素別の問いも送るため入力コストは増えます。
  [評価・実装・元データへのリンク](experiments/gemini-decision-1/report.md)を参照してください。
- `gemini-decision-2`（2026-12-16）は Decision 1 と同じ条件で評価し、採用しないと決めた。閾値0.15で Recall 95.4% / Specificity 83.3% / Precision 48.3%、見落とし13件（Decision 1 は11件）。
  閾値0.3では94.3% / 88.4% / 57.1%、見落とし16件。ROC AUC は0.963。同じ閾値では Decision 1 より除外寄りで、誤って残す件数は減るが、アプリの初期値0.15での見落としは増える。
  単価は Decision 1 と同じで、depression 1,993件で $0.090。詳細は [experiments/gemini-decision-2/README.md](experiments/gemini-decision-2/README.md)。
- `gemini-3.7-flash` は入力/出力単価が前世代比半額（2026-12-31まで、以降は同額に改定予定）だが、Recall は 91.1%（最良条件）に留まり前世代・現行デフォルトのいずれにも届かず却下。thinking を上げても Recall はほぼ動かずコストだけ増える。詳細は [experiments/gemini-3.7-flash/report.md](experiments/gemini-3.7-flash/report.md)。
- `gemini-3.8-flash` は $0.98/1K件と B4 の 0.58 倍まで安くなった（思考トークンが 3.7 LOW の約1/5）が、Recall は 88.9% と 4 世代で最低。「Recall↓・Precision↑（除外方向へ寄る）」の傾向が最も強く出ており却下。threshold を 0.05 まで下げれば Recall 97.5% に届くが Precision が 38.9% まで落ち、同 Recall 帯の B4（96.1% / 53.4%）に劣る。詳細は [experiments/gemini-3.8-flash/report.md](experiments/gemini-3.8-flash/report.md)。
- `jev-1.14.0`（TypeSafe、2026-10）は、確率を直接返す System One API に「組み入れるべきか」の Noul 1問を投げ、拡張の既定閾値 **0.3 で固定**して評価した（過去モデルとの比較のため 0.5 も併記）。depression では Recall 96.8% / Specificity 72.6% / Precision 36.6% / Fβ(7) 93.7%。Precision は B4（53.4%）に劣る。閾値0.5なら Recall 92.9% / Specificity 85.6% / Precision 51.3% / Fβ(7) 91.4%。確率は0〜1に広く分布し、ROC AUC は0.959（1.13.0は0.956）、陽性280件中219件が0.9以上（1.13.0は208件）。Recall 95%を保つ最大閾値は0.4（Precision 44.6%、WSS@95 65.0%）。CQ1〜5 の結果は下の「全データセット Recall」を参照。1件あたり出力20トークン、入力平均は depression 723・CQ 947〜1,214トークン。応答時間の中央値は並列64で約150〜180ms（149〜183ms、depression 165ms）、全6データセット18,638件で失敗0件。OpenRouter 経由の単価（入力 $0.042/100万トークン、出力無料）で換算すると depression 約 $0.03/1K件、CQ 約 $0.04〜0.05/1K件。詳細は [experiments/typesafe-jev/report.md](experiments/typesafe-jev/report.md)。1.13.0 の評価記録は [experiments/typesafe-jev/report-jev-1.13.0.md](experiments/typesafe-jev/report-jev-1.13.0.md) に残してある。
- Anthropic の2モデル（2026-11-12）は、アプリが送る設定（effort `low`、max_tokens 20000、温度などは送らない）のまま閾値0.5で評価した。`claude-haiku-5-5` は Recall 95.7%（見落とし12件）で同梱の採用基準と既定モデルの置き換え基準（Recall ≥ 95%）の両方を満たすが、Specificity は 65.3% と低く、除外できる件が少ない。拒否（stop_reason=refusal）が3件（0.15%）あった。CQ1〜5 合算は 90.0%（233/259）で、cq1 が 79.6% と低い。`claude-sonnet-5-5` は Recall 87.5%（見落とし35件）で同梱の採用基準に届かないが、Specificity 92.5%・Precision 65.5% と除外寄りで、オーナーの判断で注記を付けて同梱を続ける。閾値を0.3まで下げれば Recall 92.9%、0.10 なら 95.4% になる（追加費用なしのスイープ）。両モデルとも失敗（API エラー）0件、`max_tokens` の打ち切り0件。費用は Haiku が depression と CQ1〜5 で計 $5.91、Sonnet が depression で $11.01。詳細は [experiments/anthropic-bench/report.md](experiments/anthropic-bench/report.md)。

### OpenRouter モデル評価 (2026-05, depression 全1,993件)

OpenRouter 経由で利用できる主要 LLM をベースラインと同一プロンプト・同一データセット (depression) で評価しました。`response_format: json_object` モードで JSON 出力を強制しています。

| モデル | 条件 | Recall | Precision | Fβ(7) | ms/件 | コスト ($/全1,993件) | 推定 $/1K件 |
|---|---|---|---|---|---|---|---|
| **`gemini-3-flash-preview` (B4, 既存記録)** | Temp 1.0 / TopP 0.95 / Think LOW | **96.1%** | 53.4% | 95.0% | ≈300 | - | 約 $1.70 |
| `qwen/qwen3-235b-a22b-2507` (Instruct) | Temp 0 | 93.9% | 47.9% | 92.2% | 650 | $0.135 | 約 $0.07 |
| `deepseek/deepseek-v4-flash` | Temp 0 (内部 reasoning あり) | 91.1% | 68.0% | 90.5% | 1,319 | $0.756 | 約 $0.38 |
| `qwen/qwen3.8-27b` (2026-08, 不採用) | Temp 0 / 非thinking | 85.0% | 73.7% | 84.7% | 870 | $1.844 | 約 $0.93 |

**所見**:
- 2026-05 時点で OpenRouter 経由の最新 Kimi / Qwen / DeepSeek / Grok 系を試したが、**Recall ≥ 95% (既定モデルの置き換え基準) を全件 1,993 で満たすモデルは無し**。既存 B4 (`gemini-3-flash-preview`) を上回るモデルは確認できなかった。
- `qwen3-235b-a22b-2507` (Instruct) は B4 比 **コスト約 1/24** で Recall 93.9%。Recall を 2pp 譲っても圧倒的な低コストで一次スクリーニングしたい場合の「予算オプション」として有望。
- `deepseek-v4-flash` は Recall 91.1% で既定モデルの置き換え基準未達。内部 reasoning でレイテンシ・コストとも `qwen` Instruct の数倍。
- Thinking 系 (`qwen3-thinking-2507`, `kimi-k2-thinking`, `grok-4.3`) は 50〜300件サンプルでは Recall 100% を出すが、レイテンシ 16〜48 秒/件・コスト数倍〜十数倍で本番スケール非現実的。詳細は [experiments/openrouter-bench/report.md](experiments/openrouter-bench/report.md)。
- `qwen/qwen3.8-27b`（2026-08-14リリース、同Qwen系列の小型27B版）は Recall 85.0%で235B Instruct（93.9%）を8.9pp下回り不採用。レイテンシも235Bの約18倍（870ms/件）。詳細は [experiments/qwen3.8-27b/report.md](experiments/qwen3.8-27b/report.md)。

### OpenAI gpt-5.6 モデル評価 (2026-07, depression 全1,993件)

`gpt-5.6-luna` (3 ティア中の高速・低コスト層) を reasoning_effort 別に評価しました。gpt-5.6 は temperature / top_p を送信できない (HTTP 400) ため探索軸は reasoning_effort のみ (verbosity=low 固定)。Responses API + strict json_schema で JSON 出力を強制しています。

| モデル | 条件 | Recall | Precision | Fβ(7) | ms/件 | コスト ($/全1,993件) | 推定 $/1K件 |
|---|---|---|---|---|---|---|---|
| **`gemini-3-flash-preview` (B4, 既存記録)** | Temp 1.0 / TopP 0.95 / Think LOW | **96.1%** | 53.4% | 95.0% | ≈300 | - | 約 $1.70 |
| `gpt-5.6-luna` | reasoning=none | 92.9% | 49.1% | 91.2% | 258 | $3.73 | 約 $1.87 |
| `gpt-5.6-luna` | reasoning=low | 91.4% | 58.0% | 90.4% | 323 | $4.55 | 約 $2.28 |
| `gpt-5.6-luna` | reasoning=medium | 91.4% | 64.3% | 90.7% | 572 | $7.68 | 約 $3.85 |

**所見**:
- 全 reasoning_effort で **Recall < 95% (既定モデルの置き換え基準未達)**、B4 (96.1%) を下回る。**reasoning_effort を上げても Recall は改善せず** (none 92.9% → low/medium 91.4%)、Precision のみ改善 (49→64%)。reasoning は判断を除外方向に寄せるため、感度最優先のスクリーニングとは相性が悪い。
- threshold を 0.05 まで下げれば none / low は Recall 95% を超える (95.7% / 95.4%) が、Precision が 38〜48% に低下し、同 Recall 帯の B4 に劣る。
- `reasoning=high` は未実行 (疎通で全件換算 ≈ $22)。単調な傾向から Recall 改善は期待薄。
- 詳細は [experiments/gpt-5.6/report.md](experiments/gpt-5.6/report.md)。

### 全データセット Recall (最良条件比較)

| データセット | n | 陽性率 | `gemini-3-flash-preview` (B4) | `gemini-3.1-flash-lite` (GA) | `jev-1.14.0` (TypeSafe, 閾値0.3) | `claude-haiku-5-5` (Anthropic) | `gemini-decision-1` 閾値0.15（0.3） | `gemini-decision-2`（採用見送り）閾値0.15（0.3） |
|---|---|---|---|---|---|---|---|---|
| depression | 1,993 | 14.1% | 96.1% | 93.6% | **96.8%** | 95.7% | 96.1%（92.5%） | 95.4%（94.3%） |
| cq1 | 5,628 | 2.0% | **99.1%** | 83.2% | 96.5% | 79.6% | 99.1%（95.6%） | 98.2%（92.0%） |
| cq2 | 3,400 | 0.5% | **100.0%** | 100.0% | 100.0% | 100.0% | 100.0%（100.0%） | 100.0%（100.0%） |
| cq3 | 1,038 | 1.5% | **100.0%** | 87.5% | 87.5% | 93.8% | 100.0%（93.8%） | 100.0%（100.0%） |
| cq4 | 4,326 | 1.7% | **100.0%** | 98.6% | 100.0% | 97.2% | 100.0%（98.6%） | 100.0%（100.0%） |
| cq5 | 2,253 | 1.8% | 97.6% | 97.6% | 97.6% | **100.0%** | 97.6%（97.6%） | 97.6%（97.6%） |
| CQ1〜5 合算 | 16,645 | 1.6% | **99.2%** | 91.1% | 97.3% | 90.0% | 99.2%（96.9%） | 98.8%（96.1%） |
| wilson | 3,451 | 5.0% | N/A | 45.7% | 未実施 | 未実施 | 未実施 | 未実施 |

- `gemini-decision-1` は閾値0.15で CQ1〜5 合算 Recall 99.2%（見落とし2件）、Specificity 56.3%、Precision 3.5%。
  閾値0.3では Recall 96.9%（見落とし8件）、Specificity 68.8%、Precision 4.7%です。
  数値は[評価レポートと元レジャ](experiments/gemini-decision-1/report.md)によります。
- `gemini-decision-2` は閾値0.15で CQ1〜5 合算 Recall 98.8%（見落とし3件）、Specificity 65.9%、Precision 4.4%。
  閾値0.3では Recall 96.1%（見落とし10件、うち cq1 9件）、Specificity 74.0%、Precision 5.5%です。採用は見送りました（[比較](experiments/gemini-decision-2/README.md)）。

- B4・flash-lite・Haiku の列は閾値0.5、TypeSafe の列は閾値0.3 の値。`claude-sonnet-5-5` は depression で同梱の採用基準を満たさなかったため CQ1〜5 を評価していない。CQ1〜5 合算は5データセットの混同行列を足したマイクロ平均で、B4 の合算は各 CQ の Recall と陽性数から逆算した値（257/259）。
- `jev-1.14.0` は CQ1〜5 合算で Recall 97.3%（252/259、見落とし7件）となり、既定モデルの置き換え基準（Recall ≥ 95%）にも届いた。ただし既定モデルは変更していない。flash-lite GA（91.1%）を上回るが、B4（99.2%）には届かない。見落としは cq1 4件・cq3 2件・cq5 1件で、cq2・cq4 は0件。1.13.0から合算 Recall は94.98%→97.3%、主に cq1 が91.2%→96.5%へ改善した一方、合算 Specificity は67.2%→64.8%、Precision は4.4%→4.2%となった（flash-lite GA はそれぞれ71.7%、4.8%）。cq2（陽性17件）・cq3（陽性16件）は見落とし1件で Recall が約6pt 動く。

### 外部ベンチマーク: Cochrane レビューの全文スクリーニング (2026-11, Cochrane-bench)

別リポジトリ Cochrane-bench の全文スクリーニング課題で `jev-1.14.0` を評価しました（2026-11-04）。CC BY の Cochrane レビュー32本で、PubMed 記録1,274件（Cochrane が組み入れた723件・全文段階で除外した551件、陽性率56.8%）を、PMC オープンアクセスの全文（参考文献を除く本文、最大12万字）とレビューの目的・適格基準から判定させました。題名・抄録のスクリーニングではなく、全文段階の判定です。jev には全文専用の入力欄が無いため、全文を `abstract` 欄に入れ、総合 Noul 1問の問いを「全文スクリーニングの段階で組み入れるか」に変えました。並列64、失敗0件、応答時間の中央値228ms、入力は計約1,278万トークンです。入力の上限（約3.2万トークン）を超えた2件だけ、全文を先頭から8.5万字・7万字に切りました。

| モデル | 入力 | Recall | Specificity | Precision |
|---|---|---|---|---|
| `jev-1.14.0` 閾値0.3 | 全文 | **86.7%** | 59.2% | 73.6% |
| `jev-1.14.0` 閾値0.5 | 全文 | 75.9% | 72.4% | 78.3% |
| `gemini-decision-1` 凍結閾値0.2305 | 全文 PDF（1,217件） | 86.7% | 59.8% | 73.5% |
| `gemini-decision-1` 閾値0.3 | 全文 PDF（1,217件） | 83.6% | 66.4% | 76.2% |
| `gemini-decision-1` 閾値0.5 | 全文 PDF（1,217件） | 71.5% | 79.5% | 81.8% |
| `gemini-decision-1` 凍結閾値0.2417 | 全文 | 86.7% | 63.0% | 75.5% |
| `gemini-decision-1` 閾値0.3 | 全文 | 83.3% | 67.7% | 77.2% |
| `gemini-decision-1` 閾値0.5 | 全文 | 72.5% | 80.0% | 82.6% |
| Claude Sonnet 5.5（参考、エージェント実行） | 全文 | 84.2% | 78.0% | 83.4% |
| `gpt-6-astra` medium（参考、レビュー単位の一括判定） | 題名・抄録 | 84.4% | 77.5% | 83.1% |
| Claude Haiku 5.5（参考、エージェント実行） | 全文 | 81.9% | 69.9% | 78.1% |
| `gpt-6-luna` medium（参考、エージェント実行） | 全文 | 69.6% | 79.1% | 81.4% |

- jev の ROC AUC は0.822。閾値0.1で Recall 97.1%・Specificity 31.2%、0.2で92.0%・50.3%、0.4で82.4%・67.0%。
- Cochrane は研究単位で組み入れを決め、そのラベルを研究のすべての報告（プロトコル、二次解析など）に付けています。同じ研究のどれか1報を組み入れと判定できれば「見つけた」と数える研究単位の Recall では、jev 閾値0.3は88.7%（621研究中551）です。
- 閾値0.3での見落とし96件すべてを、Opus（Claude）が全文と基準を読んで分類し、`gpt-6-astra` medium が確かめました（両者の引用は全文と照合済み）。両者の分類が一致したのは66件で、内訳は付随報告（その1報だけでは基準を満たさない）37件、主報告だがデザイン以外の点（対象者・介入・追跡期間）が基準の文面と合わないように見える20件、基準に合う純粋な見落とし9件でした。**研究デザインの不一致による見落としは、Opus の判定で2件、astra の判定で0件**でした。その2件は、報告自身は「準実験的」「前向き比較研究」と名乗りながら、本文に無作為割付が書かれているものです。食い違った30件の大半（22件）は、Opus が「基準の文面だけを見ると外れて見える」、astra が「基準を正しく読めば満たす」と判断したもので、対象者の書き方が広いレビュー（成人の HIV 患者を SRH 利用者に含めるか、併存疾患のある外来患者を一般集団に含めるか）に集中しました。
- 参考の4行は、モデルだけでなく実行の仕方（エージェントか、レビュー単位の一括判定か）と入力も違うため、差をモデルの差とは言い切れません。jev は判定理由の文章を返さないので、見落としの理由は読み手の推測です。

**CC BY-NC のレビューでの再現（2026-11-06）。** 同じ課題を、CC BY-NC の Cochrane レビュー132本、PubMed 記録5,186件（組み入れ2,557件・全文段階で除外2,629件、陽性率49.3%）でも行いました。入力と問いは上と同じです。並列64、応答時間の中央値436ms、入力は計約5,285万トークンでした。入力の上限を超えた4件だけ、全文を先頭から8.5万字に切りました。

| モデル | 入力 | Recall | Specificity | Precision |
|---|---|---|---|---|
| `jev-1.14.0` 閾値0.3 | 全文 | **89.7%** | 63.6% | 70.5% |
| `jev-1.14.0` 閾値0.5 | 全文 | 80.1% | 78.7% | 78.5% |
| `gemini-decision-1` 凍結閾値0.2305 | 全文 PDF（5,045件） | 87.3% | 68.8% | 73.0% |
| `gemini-decision-1` 閾値0.3 | 全文 PDF（5,045件） | 83.1% | 76.3% | 77.3% |
| `gemini-decision-1` 閾値0.5 | 全文 PDF（5,045件） | 69.7% | 86.2% | 83.0% |
| `gemini-decision-1` 凍結閾値0.2417 | 全文 | 86.0% | 72.3% | 75.2% |
| `gemini-decision-1` 閾値0.3 | 全文 | 81.9% | 77.1% | 77.7% |
| `gemini-decision-1` 閾値0.5 | 全文 | 70.2% | 87.0% | 84.0% |
| Claude Haiku 5.5（参考、エージェント実行） | 全文 | 80.3% | 77.3% | 77.5% |

- jev の ROC AUC は0.868（CC BY の32本では0.822）。閾値0.1で Recall 98.1%・Specificity 31.1%、0.2で93.9%・49.6%、0.4で85.9%・72.6%。
- 研究単位の Recall は、jev 閾値0.3で91.9%（2,338研究中2,148）でした。
- 題名・抄録だけで判定した `jev-1.13.0` の出力（別リポジトリ tiab-screening-simulation の実験）と、記録が重なる2,874件で比べると、ROC AUC は抄録0.823、全文0.856でした。ただし版・プロンプト・判定の段階が違うので、全文を読んだ効果とは言い切れません。

**Gemini Decisions API `gemini-decision-1` の評価（2026-11-12）。** フルテキストAI判定で選べるようにするかを決めるため、同じ2つの層を評価しました。入力は PDF とテキストの2通りです。PDF は PMC オープンアクセスの PDF で、拡張機能と同じ入力です。テキストは jev と同じ本文です。比較の相手は、同じ記録に対する `jev-1.14.0` の確率です。手順は事前に決めました。CC BY で、jev 閾値0.3の Recall を下回らない最も高い閾値に凍結し、それを CC BY-NC にそのまま当てます。採用の条件は、CC BY-NC で、Recall と Specificity のそれぞれの対の差（decision-1 − jev 閾値0.3）の95%信頼区間の上限が0以上（有意に劣っていない）であることです。信頼区間はレビュー単位のブートストラップ（2,000回）で求めます。主に見るのは PDF 入力です。上の表の `gemini-decision-1` の PDF の行は、PDF のある記録だけの値です（jev はその同じ集合で計算し直すと、閾値0.3で CC BY 86.7%・59.6%、CC BY-NC 89.7%・63.5%）。計画・コード・全指標は [`experiments/gemini-decision-1/fulltext/`](experiments/gemini-decision-1/fulltext/)（[report.md](experiments/gemini-decision-1/fulltext/report.md)）にあります。

| 層 / 入力 | 記録 | `gemini-decision-1`（凍結閾値） Recall | Specificity | `jev-1.14.0` 閾値0.3 Recall | Specificity | ROC AUC（decision-1 / jev） |
|---|---:|---:|---:|---:|---:|---:|
| CC BY-NC / PDF | 5,045 | 87.3% | 68.8% | 89.7% | 63.5% | 0.878 / 0.867 |
| CC BY-NC / テキスト | 5,186 | 86.0% | 72.3% | 89.7% | 63.6% | 0.879 / 0.868 |
| CC BY / PDF（閾値を決めた層） | 1,217 | 86.7% | 59.8% | 86.7% | 59.6% | 0.836 / 0.822 |
| CC BY / テキスト（閾値を決めた層） | 1,274 | 86.7% | 63.0% | 86.7% | 59.2% | 0.849 / 0.822 |

- **PDF 入力は採用の条件を満たしました。** CC BY-NC の PDF 入力で、Recall の差は −2.4ポイント（2,480件中2,165件と2,224件）で、95% CI は −5.0〜+0.1ポイントです。Specificity の差は +5.3ポイント（95% CI +0.9〜+9.7）です。テキスト入力は、Recall の差の CI が −6.6〜−0.8ポイントで、条件を満たしませんでした。
- Recall の CI の上限は0をわずかに上回るだけです。そこで seed を20通り、回数を2,000回と20,000回に変えて独立に計算し直しましたが、20通りすべてで上限は0以上でした。この条件は「有意に劣ってはいない」ことを見るもので、マージンを置いた非劣性の検定ではありません。
- 最初は点推定で比べ、満たさないと判定しました（Recall と Specificity の両方が jev 以上という条件）。計画書へのオーナーのコメントを受けて、信頼区間による判定に改めました。閾値と台帳は変えていません。2026-11-13 に全文 AI 判定で選べるようにしました。PDF をそのまま送り、凍結閾値0.2305で判定します。
- 凍結した閾値は、PDF が0.2305、テキストが0.2417です。CC BY では、この閾値で Recall が jev と同じになるように決めています。CC BY-NC に当てると、jev の Recall のほうが高くなりました。
- ROC AUC は、同じ記録の対で decision-1 が上回りました。CC BY-NC の PDF で差は +0.011（95% CI 0.005〜0.018、DeLong 法）、テキストで +0.011（0.005〜0.018）です。閾値を固定しない比べ方でも劣っていません。
- 研究単位の Recall は、CC BY-NC の PDF で decision-1 が88.7%（2,288研究中2,030）、jev が92.0%（2,104）でした。
- PDF の無い記録は送っていません（CC BY 57件、CC BY-NC 139件）。CC BY-NC の PDF 2件は、入力が上限の262,144トークンを超えて API に拒否されました。どちらも比較の集合から外し、jev も同じ集合で計算し直しています。
- PDF とテキストの差は小さく、CC BY-NC では ROC AUC の差が −0.0001（95% CI −0.004〜0.004）でした。PDF の入力は1件あたり中央値で約2万トークンです（本文とページ画像）。
- 台帳にある入力は計約2.05億トークンで、推定費用は約$20.5でした（入力100万トークンあたり$0.10の仮値）。最後まで失敗した記録は0件です。
- CC BY は、研究単位の対応表の読み込みの誤りを直したあと、もう一度流しました。流し直した分（約$3.9）を含めると、実際の費用は約$24です。流し直しでも確率は全件まったく同じでした。

**拡張機能の本文抽出での `jev-1.14.0`（2026-11-12）。** フルテキストAI判定で `jev-1.14.0` を選べるようにしたので、公開の前に、拡張機能と同じ処理（PDF から本文の文字を取り出し、参考文献の節を除き、先頭から8.5万字までを `full_text` 欄で送る）で同じ2つの層を流しました。比較の相手は、上の表の XML 由来の本文での `jev-1.14.0` の確率で、同じ記録の集合で計算し直しています。事前に決めた条件は「閾値0.3の記録単位 Recall が XML の本文より下がらないこと」です。計画・コード・全指標は [`experiments/typesafe-jev-fulltext-pdf/`](experiments/typesafe-jev-fulltext-pdf/)（[report.md](experiments/typesafe-jev-fulltext-pdf/report.md)）にあります。

| 層 | 記録 | PDF 抽出 Recall | Specificity | XML Recall | Specificity | ROC AUC（PDF / XML） | 研究単位 Recall（PDF / XML） |
|---|---:|---:|---:|---:|---:|---:|---:|
| CC BY | 1,216 | **87.9%** | 58.6% | 86.7% | 59.6% | 0.822 / 0.822 | 89.7% / 88.7% |
| CC BY-NC | 5,045 | **90.6%** | 61.3% | 89.6% | 63.5% | 0.866 / 0.867 | 92.7% / 92.0% |

- **どちらの層でも Recall は下がりませんでした**（CC BY 684件中601件と593件、CC BY-NC 2,481件中2,247件と2,224件）。Specificity は CC BY-NC で2.2ポイント下がりました（2,564件中1,572件と1,629件）。
- 比べた集合から外したのは、PDF の無い記録（CC BY 57件、CC BY-NC 139件）と、本文が入力の上限を超えた記録（1件、2件）です。スキャン PDF は0件、最後まで失敗した記録は0件でした。参考文献の節を落とせたのは CC BY 1,173件・CC BY-NC 4,878件（約97%）、8.5万字で切ったのは7件・39件です。送った本文は中央値で約3.5万字、入力は計約1,580万・6,820万トークンでした。
- 送り方は XML の評価と3点違います（本文の作り方、`abstract` 欄ではなく `full_text` 欄、組入の問いの文）。差がどれから来たかは分けていません。
- 除外理由: Cochrane が除外し jev も除外と判定した記録で、Cochrane の除外理由の文を正規表現で区分に寄せ、1区分に決まったものに限ると、jev の選んだ区分との一致は CC BY 59.7%（154件中92件）、CC BY-NC 61.8%（691件中427件）でした。寄せ方は評価のための近似で、区分に寄せられなかった文（158件、876件）は数えていません。

### コスト参考 (公式公表値, 2026-05 時点)

| モデル | 入力 ($/1M tok) | 出力 ($/1M tok, 思考トークン含む) |
|---|---|---|
| `gemini-3.5-flash` | $1.50 | $9.00 |
| `gemini-3-flash-preview` (B4, 当時の `gemini-flash-latest` エイリアス実体) | 推定 | 推定 |
| `gemini-3.1-flash-lite` | 低価格帯 | 低価格帯 |
| `gemini-3.6-flash` | $1.50 | $7.50 |
| `gemini-3.5-flash-lite` | $0.30 | $2.50 |

※ `gemini-3.6-flash` / `gemini-3.5-flash-lite` の価格はプロジェクトオーナーが直接提供した数値（2026-07-22時点）。参照可能な公式価格ページが未公開のため出典は引用できない。

**現時点の推奨**:
- 既定モデル: 速度・コスト優先で `gemini-3.1-flash-lite` (GA, Temp 0)。低 prevalence データセット (cq1 / cq3) や wilson では Recall が大きく低下する点に留意。
- Recall を最重視したい場合のオプション: `gemini-3-flash-preview` (上表 B4 構成 = Temp 1.0 / TopP 0.95 / Thinking LOW)。
- 速度と閾値の調整しやすさを重視する場合の選択肢（2026-10 更新）: TypeSafe `jev-1.14.0`（拡張の既定閾値0.3）。1件あたりの応答時間の中央値は並列64で約150〜180ms。確率が0〜1に広く分布するので、閾値で Recall と Precision を調整しやすい。depression Recall 96.8%・CQ1〜5 合算97.3%だが、cq1（96.5%）・cq3（87.5%）・cq5（97.6%）で見落としが出る点、判定理由の文章を返さない点に留意。OpenRouter 単価は入力 $0.042/100万トークン・出力無料（depression 約 $0.03/1K件）。詳細は [experiments/typesafe-jev/report.md](experiments/typesafe-jev/report.md)。
- `gemini-3.5-flash` は 2026-05 評価で depression Recall 93.2% (B4 比 -2.9pp) と既存モデルを上回らず、UI 公開は見送り。
- OpenRouter 系 (Kimi K2 / Qwen3 235B / DeepSeek V4 / Grok 4.3) は 2026-05 評価でいずれも depression 全件 Recall 95% 未満で、既定モデルの差し替え候補にはならず。`qwen3-235b-a22b-2507` のみ「コスト最重視の予算オプション」として `experiments/openrouter-bench/` で再現可能。
- OpenAI `gpt-5.6-luna` は 2026-07 評価で depression 全件 Recall 95% 未満 (none 92.9% / low・medium 91.4%)、B4 を上回らず差し替え候補にならず。詳細は `experiments/gpt-5.6/`。
- `gemini-3.6-flash` は 2026-07 評価で depression Recall 94.6%（最良 D1, Think LOW）。現行デフォルト `gemini-3.1-flash-lite` (93.6%) と B4 (96.1%) の中間で、fallback/budget-tier の候補ではあるが既定モデルの置き換え基準の Recall ≥95% には届かず。コストは B4 とほぼ同水準（約1.0倍）で、UI公開・デフォルト切替は見送り。詳細は `experiments/gemini-3.6-flash/`。
- `gemini-3.5-flash-lite` は 2026-07 評価で depression Recall 91.8%（最良 C4, Think LOW）にとどまり、現行 lite 既定 (93.6%) を下回るため却下。B4 よりコストは低い（約0.24倍）が、Recall 不足が採用のボトルネック。詳細は `experiments/gemini-3.5-flash-lite/`。

### 評価の限界

上の数値を読むときは、次の限界に注意してください。利用者向けの同じ説明はアプリ内ヘルプの「[AI 判定の検証と限界](https://youkiti.github.io/tiab-review-plugin/help.html#ai-limitations)」にあります。

- **評価は開発者自身によるもの**で、第三者による独立した検証はまだありません。
- **主指標の depression データセットは前臨床の系統的レビュー**（うつ病の動物モデル、[データセットの説明](experiments/data/datasets/zenodo_151190_depression.md)）です。CQ1〜5 は日本の診療ガイドライン作成のための系統的レビュー由来です（[説明](experiments/data/datasets/cq_datasets.md)）。抄録はほぼ英語で、他の分野・言語での性能は確かめていません。
- **depression は条件の調整にも使った**ため（[experiments/report_verification.md](experiments/report_verification.md)）、その値は楽観的になりえます。他のデータセットでの値も併せて見てください。
- **評価データは公開済みの系統的レビュー**なので、LLM が学習の段階でこれらの論文や判定を見ている可能性があり（データの汚染）、性能が高めに出ることがあります。
- 外部検証（TITAN-SR の22レビュー、[experiments/typesafe-jev/titan-external/report.md](experiments/typesafe-jev/titan-external/report.md)）は `jev-1.13.0` で行いました。アプリが今使う `jev-1.14.0` での外部検証はまだありません。
- モデルの提供元が更新すると性能は変わりえます。とくに `gemini-3-flash-preview` は preview 版です。

そのため、利用者には、レビューごとに人の判定と突き合わせて見落とし率を確かめてから AI の判定を使うよう案内しています。AI と ML は人の判定を補うもので、置き換えるものではありません。人の判定者を置かず AI だけで除外する使い方、合格基準で確かめる前の除外、フルテキストの AI 判定だけでの除外（人の判定との文献ごとの照合と裁定はできるが、見落とし率などの自動計算はまだ無い）、ML の停止基準による除外を確かめずに確定する使い方は勧めません（ヘルプの「勧めない使い方」）。RAISE 3 による点検の記録は [docs/raise3-checklist.md](docs/raise3-checklist.md) にあります。

### 詳細レポート

- 初期評価 (B1–B4 比較): [experiments/report.md](experiments/report.md)
- Verification 実験: [experiments/report_verification.md](experiments/report_verification.md)
- `gemini-3.1-flash-lite-preview`: [experiments/gemini-3.1-flash-lite/report.md](experiments/gemini-3.1-flash-lite/report.md)
- `gemini-3.1-flash-lite` (GA): [experiments/gemini-3.1-flash-lite-ga/report.md](experiments/gemini-3.1-flash-lite-ga/report.md)
- `gemini-3.5-flash` (採用見送り): [experiments/gemini-3.5-flash/report.md](experiments/gemini-3.5-flash/report.md)
- OpenRouter 比較 (Kimi/Qwen/DeepSeek/Grok, 2026-05): [experiments/openrouter-bench/report.md](experiments/openrouter-bench/report.md)
- OpenAI `gpt-5.6-luna` (採用見送り, 2026-07): [experiments/gpt-5.6/report.md](experiments/gpt-5.6/report.md)
- Anthropic `claude-haiku-5-5`・`claude-sonnet-5-5` (同梱, 2026-11): [experiments/anthropic-bench/report.md](experiments/anthropic-bench/report.md)
- `gemini-3.6-flash` (参考・採用見送り, 2026-07): [experiments/gemini-3.6-flash/report.md](experiments/gemini-3.6-flash/report.md)
- `gemini-3.5-flash-lite` (却下, 2026-07): [experiments/gemini-3.5-flash-lite/report.md](experiments/gemini-3.5-flash-lite/report.md)
- ASReview 比較: [experiments/asreview/REPORT.md](experiments/asreview/REPORT.md)

## 手動レビュー時の戻る挙動

- `未判定` フィルタで手動レビューしている間は、`戻る` / `←` で直近5件のレビュー履歴を新しい順にたどれます
- 履歴を開くだけでは判定は変更されません
- 履歴から `include` / `exclude` / `maybe` を押し直すと、その文献の判定として新しい行が記録されます（Decisionsタブは追記専用のため、既存行は上書きされず、`decided_at` が最新の行が有効な判定になります）
- 文献カード上部には現在の判定を示すチップが表示され、手動レビュー画面と ML 画面で同じ見え方になります

## ディレクトリ構造

```
tiab-review-plugin/
├── scripts/                   # 分析用Pythonスクリプト
├── src/
│   ├── manifest.json          # Chrome Extension Manifest V3
│   ├── background/            # Service Worker
│   ├── popup/                 # ポップアップUI
│   ├── sidepanel/             # サイドパネルUI
│   │   └── features/          # 機能モジュール (LLM, Screening等)
│   └── lib/                   # 共通ライブラリ
├── experiments/               # 実験用コード（LLM ベンチマーク結果含む）
│   ├── gemini-3.1-flash-lite/        # Preview 版評価 (2026-03)
│   ├── gemini-3.1-flash-lite-ga/     # GA 版評価 (2026-05)
│   └── openrouter-bench/             # Kimi/Qwen/DeepSeek/Grok 評価 (2026-05)
├── dist/                      # ビルド出力
├── package.json
├── tsconfig.json
└── webpack.config.js
```

## 開発時の注意点

> **⚠️ Chrome拡張機能はブラウザにインストールしないとテストできません**
>
> Chrome拡張機能のAPIは通常のウェブページからは利用できないため、ヘッドレスブラウザやリモート環境のブラウザではテストできません。

### リモート開発環境（Codespaces, devcontainer等）を使う場合

リモート環境では `dist`フォルダを都度ダウンロードする必要があり、開発効率が低下します。

**推奨: ローカルでの開発**

```bash
# リモートでコミット＆プッシュ
git add .
git commit -m "Update"
git push

# ローカルPCでクローン
git clone <repo-url>
cd tiab-review-plugin
npm install
npm run watch  # 変更を監視して自動ビルド
```

ローカルの `dist`フォルダをChromeに読み込めば、コード変更後は拡張機能の**リロードボタン（🔄）**を押すだけで反映されます。

## 機能の追加について / About new features

このツールは要件を満たし、いまは不具合や分かりにくい点を直す保守の段階です。AI の接続先（プロバイダ）の追加、ベンチマークしていないモデルの同梱、Web 版への AI・機械学習・全文の機能、データ抽出・バイアスのリスク評価は足しません。新しい機能は、複数の利用者が実際のレビューで同じ所で先へ進めなくなったときに検討します。困ったときは、拡張機能の「?」の「相談する」か [Issue](https://github.com/youkiti/tiab-review-plugin/issues) でお知らせください。

This tool meets its requirements and is now in a maintenance phase focused on bugs and unclear points. We do not add new AI providers, unbenchmarked bundled models, AI, machine-learning or full-text features in the web version, or data extraction and risk-of-bias assessment. We consider a new feature when several users get stuck at the same point in actual reviews. If you are stuck, use "Ask for help" from the "?" button in the extension, or open an [issue](https://github.com/youkiti/tiab-review-plugin/issues).

## ライセンス

MIT

## 研究助成 / Funding

本プロジェクトは以下の研究費の助成を受けて開発されています。
This project is supported by the following research grant.

**大規模言語モデルが加速するエビデンスの統合**
**Accelerating Evidence Synthesis with Large Language Models**

| 項目 / Item                 | 内容 / Details                                         |
| --------------------------- | ------------------------------------------------------ |
| 研究課題番号 / Grant Number | 25K13585                                               |
| 研究種目 / Category         | 基盤研究(C) / Grant-in-Aid for Scientific Research (C) |
| 配分区分 / Funding Type     | 基金 / Fund                                            |
| 研究期間 / Period           | 2025-04-01 – 2028-03-31                               |
|                             |                                                        |

## 利益相反 / Conflicts of Interest

本ツールは無料・非営利で提供しています。開発者は、本ツールで使える AI サービスの提供元（Google、OpenRouter、OpenAI、Anthropic、TypeSafe）から報酬や資金を受けていません。

This tool is provided free of charge and not for profit. The developer receives no payment or funding from the providers of the AI services that can be used with this tool (Google, OpenRouter, OpenAI, Anthropic, TypeSafe).

## 発表 / Presentations

<a href="https://youkiti.github.io/tiab-review-plugin/poster/tiab-review-plugin-colloquium2026-poster.pdf"><img src="docs/poster/preview.png" alt="Cochrane Colloquium 2026 poster: TiAb Review Plugin" width="240" align="right"></a>

**TiAb Review Plugin: a browser-based tool for AI-assisted title and abstract screening**

Cochrane Colloquium 2026, Kraków, Poland. Tuesday Poster Session, 2026-12-08.

- ポスター（A0 の PDF）/ Poster (A0 PDF): [開く / Open](https://youkiti.github.io/tiab-review-plugin/poster/tiab-review-plugin-colloquium2026-poster.pdf)

<br clear="right">

## 引用 / Citation

本ツールを使った研究では、次の論文を引用してください。 / If you use this tool in your research, please cite the following paper.

> Kataoka Y, Banno M, Kyo M, Nakao S, Sato T, Taito S, Takayama T, Tsuge T, Tsujimoto Y, So R, Furukawa TA. TiAb Review Plugin: A Browser-Based Tool for AI-Assisted Study Selection in Systematic Reviews. arXiv. 2026. doi:[10.48550/arXiv.2604.08602](https://doi.org/10.48550/arXiv.2604.08602)

GitHub のリポジトリ画面の「Cite this repository」で、この論文の引用形式（BibTeX・APA）を取得できます。ソフトウェアそのものの著者・版の情報は [CITATION.cff](CITATION.cff) にあります。Zenodo の concept DOI（全版を束ねる DOI）は [10.5281/zenodo.24155858](https://doi.org/10.5281/zenodo.24155858) です。論文には、使った TiAb Review Plugin の版（判定を記録した版の最小から最大）を書いてください。論文用テキスト（Methods）はその範囲を自動で書きます。

Use "Cite this repository" on the GitHub page to copy this citation (BibTeX and APA). The authors and version of the software itself are in [CITATION.cff](CITATION.cff). The Zenodo concept DOI, which covers all versions, is [10.5281/zenodo.24155858](https://doi.org/10.5281/zenodo.24155858). In your paper, give the TiAb Review Plugin version or version range you used; the generated manuscript text (Methods) writes the range automatically.

## 変更履歴 / Changelog

版ごとの変更は [CHANGELOG.md](CHANGELOG.md) にあります。AI のモデル・プロンプト・既定の閾値など、判定の結果に影響しうる変更はここに必ず載せます。

判定や数値に影響した不具合と影響した版は [KNOWN_ISSUES.md](KNOWN_ISSUES.md) にあります。 / Bugs that affected decisions or numbers, with the affected versions, are listed in KNOWN_ISSUES.md.

