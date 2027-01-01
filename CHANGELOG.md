# 変更履歴 / Changelog

TiAb Review Plugin の版ごとの変更です。AI 判定の結果に影響しうる変更（使う AI モデルとその版、プロンプトとその版、既定の閾値、判定の集計方法）は、小さなものでも必ず「AI 判定に影響する変更」に載せます。

This file lists changes per version. Any change that may affect AI screening results (the AI models used and their versions, prompts and prompt versions, default thresholds, how decisions are aggregated) is always listed under "Changes that affect AI screening", however small.

v0.54.0 以前の変更は [コミット履歴](https://github.com/youkiti/tiab-review-plugin/commits/main) をご覧ください。
For changes up to v0.54.0, see the [commit history](https://github.com/youkiti/tiab-review-plugin/commits/main).

判定や数値、Methods の記述に影響した不具合は、影響した版とともに [KNOWN_ISSUES.md](KNOWN_ISSUES.md) に載せています。
Bugs that affected decisions, numbers, or what is reported in Methods are listed with the affected versions in [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

## 未リリース

### AI 判定に影響する変更 / Changes that affect AI screening

- 全文の AI 判定の「項目ごとの説明」で、根拠の無いことをはっきり示すようにした。基準が求める要素ごとに、本文に直接の記述があるかを AI に答えさせ、無い要素は「本文に記述が見つからない」と表示する。根拠の無い要素が残る項目や、引用が 1 件も無い項目は、AI が「合う」と答えても「決められない」にする。根拠の無い要素が残る論文は、AI の判定が組み入れでも「保留」にする。「見つからない」は AI が見つけられなかったという意味で、本文に無いことの証明ではない。オンの実行のプロンプトの版は `fulltext-v2.2.0-findings`。オフの実行のプロンプトは変えていない。
  "Also explain each criterion" in full-text AI screening now states plainly when support is missing. The AI reports, for each element a criterion requires, whether the paper states it directly, and missing elements are shown as "No statement found in the paper". A criterion with a missing element, or with no supporting quote, is shown as "Unclear" even if the AI answered "Met". A paper with a missing element is recorded as "Maybe" even if the AI decided to include it. "Not found" means the AI did not find it, not that the paper lacks it. Runs with the option on are recorded as `fulltext-v2.2.0-findings`. The prompt for runs with the option off is unchanged.

### 画面 / Interface

- 担当セットの作成から AI の判定の確定まで、レビュー内検証の案内を更新した。比較の対象、合格時の見落とし率と人の組み入れ件数、キー開封のタイミング、検証結果の記録と上書き、手動タブでの絞り込み方を明記した。AI 判定には影響しない。
  Updated the guidance on within-review validation from assignment setup through AI decision confirmation. It explains which references are compared, shows the miss rate and human inclusion count when the criterion is met, and covers when to open the key, how results are recorded and overwritten, and how to filter in the Manual tab. AI screening is unaffected.
- 同じ Run を分けて実行した直後や失敗分の再試行直後に、閾値の欄の比較と Include / Exclude の件数の見込みが最後の回だけで計算されていた。Run 全体で表示するように直した（既知の不具合 KI-009）。AI 判定や保存済みの検証結果には影響しない。
  Fixed the threshold preview after a split run or retry. The comparison with reviewers and estimated Include and Exclude counts now cover the entire run (known issue KI-009). AI decisions and saved validation results are unaffected.
- 担当セットのキャリブレーションを0件にしても、設定の読み直しや作成画面の再表示で50件に戻る不具合を直した。AI 判定には影響しない。
  Fixed a zero calibration count reverting to 50 when reloading assignment settings or reopening the wizard. AI screening is unaffected.

### 文書 / Documentation

- ヘルプの一括実行の対象と全文の候補ルールの説明を直し、レビュー内検証（SWAR）の手順例、感度の信頼区間の例、AI の判定別に絞り込む方法を追加した。README の担当セットの節から手順例にリンクした。AI 判定には影響しない。
  Corrected the help on batch targets and full-text candidate rules. Added a within-review validation (SWAR) example, sample confidence intervals for sensitivity and instructions for filtering by AI decision. Linked the workflow from the README section on assignment sets. AI screening is unaffected.

## v0.62.0（2026-12-31）

### AI 判定に影響する変更 / Changes that affect AI screening

- 全文の AI 判定に、「項目ごとの説明も書かせる」オプションを足した（既定はオフ）。除外理由リストの項目（P・C・C など）ごとに、本文に何が書いてあるかを画面の表示言語で説明し、根拠の引用と結びつける。Blind 中は説明だけを表示し、基準に合うかどうかの評価は AI 判定の開示中だけ表示する。オンの実行ではプロンプトが変わり、版は `fulltext-v2.1.0-findings` と記録される。オフの実行のプロンプト（`fulltext-v2.0.0`）は変えていない。対象は生成型の Gemini だけ。オンの判定の精度は、ベンチマークでは確かめていない。
  Full-text AI screening gains an option, "Also explain each criterion" (off by default). For each item in the exclusion-reason list (such as population, concept and context), the AI explains what the paper says in your display language and links it to the quoted evidence. While blinded, only the explanation is shown; whether the criterion is met appears only when AI decisions are revealed. Runs with the option on use a different prompt, recorded as `fulltext-v2.1.0-findings`. The prompt for runs with the option off (`fulltext-v2.0.0`) is unchanged. Generative Gemini models only. The accuracy of runs with the option on has not been benchmarked.
- 全文の AI 判定で、プロンプト欄に組み入れ基準が入っていない（空欄、または初期値のまま）ときは、実行の前に警告するようにした。これまでは警告なしで、基準を知らないまま判定していた。レビュー基準をプロンプト欄へ入れるボタンも足した。採用ラウンドで判定済みの文献があるまま残りだけを実行するときは、採用が新しい実行へ切り替わることを確認するようにした。
  Full-text AI screening now warns you before running when the prompt contains no eligibility criteria (empty, or still the default text). Until now it ran without warning, and the AI decided without knowing the criteria. A new button puts your review criteria into the prompt. It also asks for confirmation when a run covers only the remaining references, because the adopted round then switches to the new run.

## v0.61.0（2026-12-27）

### 画面 / Interface

- フルテキストの判定ページで、組み入れを含むどの判定でもメモを残せるようにした。メモ欄は判定の前から常に出ていて、判定を変えても引き継がれる。保存前のメモはブラウザに下書きとして残る。PDF で選んだ文を、PDF のページ番号付きでメモに入れるボタンも足した。結果の CSV の末尾に、全判定者のメモを入れた `reviewer_notes` 列を足した（既存の列は変えていない）。AI 判定には影響しない（#388）。
  You can now keep a note with any decision on the full-text page, including Include. The note box is always shown, even before you decide, and the note is kept when you change the decision. Unsaved notes stay in the browser as drafts. A new button adds the text selected in the PDF to the note with its PDF page number. The full-text results CSV gains a final `reviewer_notes` column with every judge's note (existing columns are unchanged). AI screening is unaffected (#388).

### 文書 / Documentation

- ヘルプの「勧めない使い方」と README で、フルテキストの AI 判定を人の判定と照合できないように読める記述を直した。文献ごとの照合と裁定は「判定後レビュー」でできる。まだ無いのは、見落とし率などの自動計算と合格基準との比較である。AI 判定には影響しない。
  Corrected wording in "Uses we do not recommend" in the help and in the README that read as if full-text AI decisions could not be compared with reviewers' decisions. Record-by-record comparison and adjudication are available in Post-Decision Review; what is not yet available is automatic calculation of the miss rate and similar measures and a check against an acceptance criterion. AI screening is unaffected.

## v0.60.0（2026-12-08）

### 画面 / Interface

- 初めて AI へ送る前と、Google でサインインする前に、扱うデータの告知と版つきの同意を足した。AI の同意は設定画面から取り消せる。ローカル LLM と API キーの接続テストでは AI の確認を出さない。AI 判定には影響しない。
  Added versioned consent and data notices before the first AI submission and Google sign-in. AI consent can be withdrawn in Settings. Local LLMs and API key connection tests are exempt from the AI notice. AI screening results are unaffected.
- 「基準を最適化」を、処理が始まる前の待ち時間に2回押すと、同じ基準を AI へ二重に送ることがあった不具合を直した。AI 判定には影響しない。
  Fixed a bug where pressing "Optimize criteria" twice before processing started could send the same criteria to the AI twice. AI screening results are unaffected.

### 文書 / Documentation

- RAISE 3 の点検（docs/raise3-checklist.md）で見つかった言い過ぎを直した。Gemini API の無料枠について、送った内容が Google の製品の改善に「使われることがある」でなく「使われる」と、規約の原文どおりに書いた（プライバシーポリシー、ヘルプ、英語の注記）。API キーの保存について、暗号の鍵を拡張機能の ID から作るため、端末の Chrome のプロファイルを読める人は元のキーに戻せることを書いた。ヘルプと README に「勧めない使い方」を足した。AI 判定には影響しない。
  Corrected overstatements found in the RAISE 3 check (docs/raise3-checklist.md). For the Gemini API free tier, the Privacy Policy, help and English notice now say, as the terms do, that Google uses submitted content to improve its products, not that it may. For API key storage, they now say that the encryption key is derived from the extension ID, so anyone who can read the device's Chrome profile can recover the key. Added "Uses we do not recommend" to the help and README. AI screening is unaffected.

## v0.59.0（2026-11-13）

### AI 判定に影響する変更 / Changes that affect AI screening

- 全文の AI 一括判定で Gemini Decisions API の `gemini-decision-1` を選べるようにした。PDF をそのまま送る（プロンプトの版 `fulltext-gemini-decision-v1.0.0`）。判定は組入の確率に閾値 0.2305 を当てた組入・除外の2値で、保留は出さない。除外理由はプロジェクトの除外理由リストから選ぶ。入力の上限（262,144 トークン）と 50 MB を超える PDF は判定しない。既定のモデルと生成型 Gemini での判定は変わらない。
  Full-text batch AI screening can now use Gemini Decisions API `gemini-decision-1`. It receives the PDF as it is (prompt version `fulltext-gemini-decision-v1.0.0`). The decision is include or exclude, using a threshold of 0.2305 on the inclusion probability. It never returns maybe. The exclusion reason is chosen from the project's list of reasons. PDFs over the input limit (262,144 tokens) or over 50 MB are not screened. The default model and screening with generative Gemini are unchanged.

- 全文の AI 一括判定で TypeSafe `jev-1.14.0` を選べるようにした。Jev は PDF を受け取れないため、PDF から本文の文字を取り出し、参考文献の節を除いて先頭から 85,000 字までを送る（プロンプトの版 `fulltext-typesafe-v1.0.0`）。判定は組入の確率に閾値 0.3 を当てた組入・除外の2値で、保留は出さない。除外理由はプロジェクトの除外理由リストから Jev が選ぶ。スキャンした PDF と、入力の上限を超えた本文は判定しない。既定のモデル（Gemini）と Gemini での判定は変わらない。
  Full-text batch AI screening can now use TypeSafe `jev-1.14.0`. Jev cannot read PDFs, so the text is extracted from each PDF and sent without the reference list, up to 85,000 characters from the start (prompt version `fulltext-typesafe-v1.0.0`). The decision is include or exclude, using a threshold of 0.3 on the inclusion probability. It never returns maybe. Jev picks the exclusion reason from the project's list of reasons. Scanned PDFs and texts over the input limit are not screened. The default model (Gemini) and screening with Gemini are unchanged.

### 画面 / Interface

- 論文用テキストの Methods に、TiAb Review Plugin の Zenodo の DOI（全版を束ねる DOI）と、AI を使ったプロジェクトでは AI 判定の評価結果のデータセットの DOI を書くようにした。AI 判定には影響しない。
  The Methods in the manuscript text now include the TiAb Review Plugin Zenodo DOI covering all versions and, for projects using AI, the DOI of the AI screening evaluation dataset. AI screening is unaffected.

### 文書 / Documentation

- README とヘルプに、ソフトウェアと評価結果の Zenodo の DOI を載せ、ヘルプの資金源に AMED（課題番号 JP26rea522132）を足した。AI 判定には影響しない。
  Added the Zenodo DOIs for the software and evaluation results to the README and help, and added AMED (Grant Number JP26rea522132) to the funding sources in the help. AI screening is unaffected.

## v0.58.0（2026-11-12）

### AI 判定に影響する変更 / Changes that affect AI screening

- タイトル・抄録の AI 一括判定に `gemini-decision-1` を追加しました。既存の Gemini API キーで使えます。
  このモデルだけ新しい Run は閾値 0.15 から始まり、閾値の確定でプロジェクト共通の既定値は変わりません。
  判定理由は要素別の確率として記録し、基準の最適化・フルテキストAI判定には使えません。
  Added `gemini-decision-1` for title/abstract batch screening with the existing Gemini API key.
  Only this model starts new runs at threshold 0.15; confirming it leaves the project's default unchanged.
  Reasons are recorded as per-criterion probabilities. Criteria optimization and full-text AI screening are unavailable.
- AI 一括判定で、API キーの誤り・残高不足・存在しないモデルなど送り直しても通らないエラーは、どの AI でも1回で打ち切り、組み入れ確率 1.0 の判定（人の確認に必ず回る扱い）として保存するようにしました。これまでは Gemini・OpenAI では同じ文献を最大3回、OpenRouter のチャットモデルでは最大9回送り直していました。レート制限（429）と一時的なサーバーエラー・通信エラーは従来どおり再試行します。
  In AI batch screening, errors that cannot succeed on resend (invalid API key, insufficient credit, unknown model, and similar) now stop after one attempt for every AI provider, and the reference is saved with an inclusion probability of 1.0 so that it always goes to human review. Previously, Gemini and OpenAI resent the same reference up to three times, and OpenRouter chat models up to nine times. Rate limits (429) and temporary server or network errors are still retried as before.
- プロジェクトを切り替えた直後に、前のプロジェクトの AI 設定（基準）が全文の AI 判定の実行記録に入ることがある経路をなくしました。
  Removed a path by which the previous project's AI settings (criteria) could be recorded in the full-text AI screening log right after switching projects.
- プロジェクトを切り替えた直後に、全文の AI 判定のプロンプト欄に前のプロジェクトのプロンプトが残り、そのまま実行できた経路をなくしました。
  Removed a path by which the previous project's prompt could remain in the full-text AI screening prompt box after switching projects and be used as is.

### 画面 / Interface

- 全文の判定ページの PDF 表示に使う部品（PDF.js）を 4.10 から 6.5 に更新しました。PDF の表示・文字の選択・AI 根拠のハイライトは、これまでと同じに動きます。
  Updated the component that displays PDFs on the full-text screening page (PDF.js) from 4.10 to 6.5. PDF display, text selection and highlighting of AI evidence work as before.
- 論文用テキストの Methods に、TiAb Review Plugin の版として、その段階の判定（人・AI・ML）を記録した版の最小から最大（同じなら単一の版）を書くようにしました。これまでは、テキストを作った人のいまの版だけでした。Zenodo の concept DOI が決まったら、DOI も併記します。モーダルに、この版の範囲の求め方の注記を1行足しました。AI 判定には影響しません。
  The Methods in the manuscript text now give the range of TiAb Review Plugin versions that recorded the decisions at this stage (human, AI and ML), or a single version when they are the same, instead of only the version of the person generating the text. The Zenodo concept DOI will be added once it is issued. The modal gains a one-line note on how the range is determined. AI screening is unaffected.
- 別のプロジェクトへ切り替えたとき、前のプロジェクトの検索語・ステータスの絞り込み・AI の設定・「新規にやり直す」の切替が残ることがあったのを直しました。AI 一括判定の実行中に「戻る」を押した場合は、一括判定を中止してから切り替えます（中止までの判定は保存され、続きから再開できます）。
  When switching to another project, the search text, status filter, AI settings and the "start over" toggle of the previous project could carry over; this is fixed. If you press Back while AI batch screening is running, the batch is now stopped before switching (decisions saved so far are kept and the run can be resumed).
- 別のプロジェクトへ切り替えたとき・ログアウトしたときに、全文タブの AI 判定のプロンプト・対象範囲・一覧の絞り込み・結果で選んだ判定者が前のプロジェクトのまま残ることがあったのを直しました。全文の AI 一括判定と一括 OA 検索の実行中に「戻る」を押した場合は、中止してから切り替えます（中止までの結果は元のプロジェクトに保存されます）。
  When switching to another project or logging out, the full-text AI prompt, scope, list filter and the reviewers selected in the results could carry over from the previous project; this is fixed. If you press Back while full-text AI batch screening or bulk open-access retrieval is running, it is now stopped before switching (results so far are saved to the original project).
- Web版の判定に記録する版に、ビルド元のコミット（例 web-0.57.2+abc1234）を含めるようにしました。AI 判定には影響しません。
  The version recorded with web-version decisions now includes the build commit (for example web-0.57.2+abc1234). AI screening is unaffected.
- AI のモデル一覧とその説明で、Claude Haiku 5.5・Claude Sonnet 5.5 の「未評価」を評価結果（depression の Recall）に替え、Sonnet には同梱の採用基準を満たさないことを書き添えました。AI 判定には影響しません。
  In the AI model list and its description, the "not benchmarked" labels for Claude Haiku 5.5 and Claude Sonnet 5.5 are replaced with their benchmark results (depression recall), and Sonnet is marked as not meeting the bundling criterion. AI screening is unaffected.

### 文書 / Documentation

- 判定や数値、Methods の記述に影響した不具合を影響した版とともに載せる既知の不具合の一覧 KNOWN_ISSUES.md を足しました。AI 判定には影響しません。
  Added KNOWN_ISSUES.md, a list of bugs that affected decisions, numbers, or what is reported in Methods, with the affected versions. AI screening is unaffected.
- README に「機能の追加について」の節を足し、保守の段階で足さない機能と、新しい機能を検討する条件を書いた。AI 判定には影響しない。
  Added an "About new features" section to the README describing what is not added in the maintenance phase and when new features are considered. AI screening is unaffected.
- Anthropic の2モデルの評価結果を README に載せました。`claude-haiku-5-5` は depression Recall 95.7% で同梱の採用基準を満たし、`claude-sonnet-5-5` は 87.5% で満たさないため、注記を付けて同梱を続けます。AI 判定には影響しません。
  Added the benchmark results of the two Anthropic models to the README. `claude-haiku-5-5` meets the bundling criterion with a depression recall of 95.7%. `claude-sonnet-5-5` does not (87.5%) and stays bundled with a note. AI screening is unaffected.

## v0.57.2（2026-11-09）

### 画面 / Interface

- 管理者（シートの編集者以上）も、担当表に名前があれば TiAb は最初に自分の担当セット（キャリブレーションと未割当を含む）だけを表示し、担当外のセットはチェックで表示できます。全文の担当状態行にも自分の担当グループを表示します。AI 判定には影響しません。
  Admins (sheet editors or owners) with assigned groups now start TiAb with only their own assignment sets, including calibration and unassigned references, and can check other sets to show them. Their own groups are also shown in the full-text assignment status row. AI screening is unaffected.

## v0.57.1（2026-11-07）

### 画面 / Interface

- 接続時に編集権限がないと確定した場合は TiAb・ML の判定を止め、アカウントと対処を表示します。途中で権限不足になった場合は未送信件数つきの警告を表示し続け、未送信が残る間は完了表示を出しません。AI 判定には影響しません。
  TiAb and ML decisions are blocked when the sheet is confirmed to be read-only at connection, with the account and recovery steps shown. If edit access is lost during screening, a persistent warning shows the unsent count. Screening is not shown as complete while decisions remain unsent. AI screening is unaffected.
- 全文の判定ページで、根拠カードから別のページへ飛んだ後に1ページ目のカードへ戻ると、1ページ目が白紙のまま描かれないことがある不具合を直しました。AI 判定には影響しません。
  Fixed an issue on the full-text screening page where page 1 could stay blank after jumping from an evidence card to another page and then back to a page-1 card. AI screening is unaffected.
- 全文の判定ページで、AI の根拠を示す帯が文字より少し上にずれて表示される不具合を直しました。AI 判定には影響しません。
  Fixed an issue on the full-text screening page where the highlight marking AI evidence was drawn slightly above the text. AI screening is unaffected.

## v0.57.0（2026-11-07）

### 画面 / Interface

- 編集権限不足で判定の保存を拒否されたとき、プロジェクトの管理者への依頼を案内するようにしました。
  When saving a decision is refused for lack of edit access, the message now asks the reviewer to contact the project administrator.
- Chrome 拡張のサイドパネルの「?」の吹き出しに「相談する」を追加しました。ヘルプをキーワードで探せるほか（API キー不要）、登録済みの API キーで AI に質問できます（Gemini 3.1 Flash-Lite、GPT-5.6 Luna、Claude Haiku 5.5、OpenRouter では DeepSeek V4 Flash）。AI に送るのは質問と、AI が選んだヘルプの一部だけで、文献・判定・メールアドレスは送りません。解決しないときは、内容を確かめたうえで GitHub に質問・報告する下書きを作れます。AI の判定（スクリーニング）の結果には影響しません。
  Added "Ask for help" to the "?" popovers in the Chrome extension side panel. You can search the help by keyword (no API key needed) or ask the AI with an API key you have already registered (Gemini 3.1 Flash-Lite, GPT-5.6 Luna, Claude Haiku 5.5, or DeepSeek V4 Flash through OpenRouter). Only your question and the help excerpts selected by the AI are sent; references, decisions and email addresses are not. If that does not solve it, you can review and open a draft question or report on GitHub. This does not affect AI screening results.

### 文書 / Documentation

- ヘルプの各小節に「こんなとき」の困りごとの例を日英で追加し、「困ったときに AI に相談する」の節を足しました。プライバシーポリシーに「ヘルプの相談」の項を足しました。
  Added "When to read this" examples of common problems to each help section, in Japanese and English, and a section on asking the AI when you are stuck. Added a "Help Consultation" item to the privacy policy.

## v0.56.0（2026-10-31）

### AI 判定に影響する変更 / Changes that affect AI screening

- Chrome 拡張の TiAb 一括判定と基準の最適化にローカル LLM（Ollama・LM Studio 等）を追加。ループバック URL だけを許可し、API キーなしで接続します。モデル一覧と JSON 応答を「保存して接続テスト」で確認します。並列1、待機0、5件ごと保存とし、クラウド用 tier に依存しません。ローカルモデルのベンチマーク結果はないため、レビュー内検証で精度を確認してください。
  Added a local LLM option (Ollama, LM Studio and the like) for TiAb batch screening and criteria optimization in the Chrome extension. Only loopback URLs are allowed, and no API key is needed. "Save and test connection" checks the model list and a JSON response. Requests run one at a time with results saved every 5 references, independent of the cloud tiers. No benchmark results exist for local models, so check accuracy with validation within your review.

### 画面 / Interface

- AI タブの接続設定を「AI の接続」カードに統合し、プロバイダを選ぶと対応するキー入力欄とモデル候補だけを表示するようにしました。
  The AI tab's settings are now one "AI connection" card: choosing a provider shows only its key field and models.

### 文書 / Documentation

- 解説動画（長編）を、AI タブの新しい接続画面で第6章を撮り直した版に差し替えました。
  The walkthrough video now uses a re-recorded chapter 6 showing the new connection card.

## v0.55.0（2026-10-20）

### AI 判定に影響する変更 / Changes that affect AI screening

- GPT-5.6 Terra / Luna の推論の強さ（reasoning effort）の設定を low にした。これまでも一括判定では low が送られており、設定の medium は使われていなかった。送る値は変わらない。
  The reasoning effort setting for GPT-5.6 Terra / Luna is now low. Batch screening already sent low (the medium setting was never used), so the value sent does not change.
- 「失敗分をリトライ」が temperature 0 で送っていたのを、通常の実行と同じ生成設定で送るようにした（Gemini 3 Flash Preview は temperature 1.0・top-p 0.95・思考レベル low）。
  "Retry failed" used to send temperature 0; it now uses the same generation settings as a normal run (for Gemini 3 Flash Preview: temperature 1.0, top-p 0.95, thinking level low).
- フルテキストの AI 判定のプロンプトの版を、TiAb と分けて `fulltext-v2.0.0` とした。v0.54.0 以前のフルテキストの判定に記録された `v1.0.0` は、TiAb の版の値が入っていたもので、フルテキストのプロンプトの文面は版の記録なしに変わっていた。TiAb のプロンプトの版は `v1.0.0` のまま。
  Full-text AI screening now has its own prompt version, `fulltext-v2.0.0`. Full-text decisions up to v0.54.0 recorded `v1.0.0`, which was the TiAb version; the full-text prompt text had changed without a version change. The TiAb prompt version stays `v1.0.0`.
- 閾値の説明を、既定値 0.3（同梱モデルの見落とし率を測った値）を推す内容に揃えた。既定値そのものは変わらない。
  The threshold guidance now recommends the default 0.3, at which the bundled models' miss rates were measured. The default itself is unchanged.

### 人の監督と注意の表示 / Human oversight and notices

- キー未開封の間はレビュー内検証を比較不能と表示し、閾値確定時に検証列を保存・上書きしない。人の組み入れが0件でも比較件数があれば、論文用テキストに比較件数と見落とし率を評価できないことを書く。
- TiAb の AI 判定を人の合議と比べ、閾値に連動して見落とし率と合否を表示する。実行前に合格基準（既定 5%）を保存でき、確定時の検証記録を論文用テキストに反映する。
  TiAb AI screening now shows the miss rate and acceptance result against reviewer consensus as the threshold changes. An acceptable miss rate (default 5%) can be saved before the run, and validation records at confirmation are included in manuscript text.
- 全文の候補ルールで、人の判定者を選ばず AI だけで候補を決めるときに警告を出す。全文の結果にも、人の票が無く AI だけで決まった文献の件数（うち除外）を警告として出す。保存も合議の規則（OR）も変えない。
  The full-text candidate rule now warns when candidates are decided by AI alone, with no human voters. Full-text results now warn with the number of reports decided by AI alone (and how many were excluded). Saving and the OR consensus rule are unchanged.
- ML の停止基準で残りを一括除外した文献を「ML の停止基準で除外（未読）」と表示し、人が判定した人数には数えない。論文用テキストでは、人が読まずに除外した件数を人の除外と分けて書く。チームの状態（除外・判定待ちなど）の決め方と保存形式は変えない。停止時のダイアログでは「続ける」を上に置いた。
  Records bulk-excluded by the ML stopping criterion are now shown as "Excluded by the ML stopping criterion (unread)" and are not counted as judged by a reviewer. The manuscript text reports the number excluded without reviewer screening separately from reviewer exclusions. How team status is determined and how decisions are stored are unchanged. The stopping dialog now lists "Continue" first.
- AI タブで Gemini を選んだとき、無料枠では送った内容が Google の改善に使われうることを表示する。フルテキストの AI 判定には、PDF を AI に送るときの著作権の注意を表示する。
  The AI tab now notes, when a Gemini model is selected, that free-tier content may be used to improve Google's products. Full-text AI screening now shows a copyright notice about sending PDFs to AI.

### 記録と論文用テキスト / Records and manuscript text

- AI の実行ごとに、送信した全文の雛形・その SHA-256・プロンプトの版・推論の強さ・最大出力トークン数を LLM_Executions に記録する。送っていない temperature などは空欄にする。TiAb の一括判定にも実行者を記録する。
  Each AI run now records the full prompt template sent, its SHA-256, the prompt version, reasoning effort, and maximum output tokens in LLM_Executions. Settings not sent (such as temperature) are left blank. TiAb batch runs now record who ran them.
- 「失敗分をリトライ」の判定も実行の記録に残し、記録の無い孤立した判定にならないようにした。
  "Retry failed" runs are now recorded like normal runs, so their decisions are no longer orphaned.
- 論文用テキストの AI の文を、実際に送った設定・API が返したモデルの版・プロンプトの版で書くようにした。AI が一部の文献だけを判定したときは件数を書く。ML の停止基準の文から、再現率への到達の言い切りを外した。
  The manuscript text now describes AI screening with the settings actually sent, the model version reported by the API, and the prompt version, and gives the count when the AI screened only some records. The ML stopping sentences no longer claim that a recall level was reached.
- ML 画面の「停止可能性」を「停止基準までの進み具合」に改めた（確率ではないため）。
  The ML panel's "Stop probability" is now "Progress toward the stopping criterion" (it was never a probability).
- 保存されていたモデルが提供終了などで新しい版に置き換わったとき、AI タブに注記を出す。
  The AI tab now shows a note when a saved model was replaced by a newer version.

### 文書 / Documentation

- プライバシーポリシーに、AI 判定の送信先（Gemini・OpenRouter・OpenAI・Anthropic・TypeSafe）、フルテキストの AI 判定で PDF 全体を送ること、全文検索とレジストリ連携の送信先（Unpaywall と OpenAlex にはメールアドレスも送ること）、各社のデータの扱い（Gemini API の無料枠では送った内容が Google の改善に使われうること）、PDF を AI に送るときの著作権の注意を書いた。
  The Privacy Policy now lists every AI provider data can be sent to, that full-text AI screening sends whole PDFs, the services used for full-text search and registry linkage (including the email address sent to Unpaywall and OpenAlex), how each provider handles data (the Gemini API free tier may use content to improve Google's products), and a copyright note on sending PDFs to AI.
- 利用規約から、MIT ライセンスと矛盾していたリバースエンジニアリングの禁止を削除した。取り込んだ内容に開発者が権利を主張せず学習に使わないこと、AI 判定に影響する変更をこの変更履歴に載せることを書いた。
  The Terms of Service no longer prohibit reverse engineering, which contradicted the MIT License. They now state that the developer claims no rights to imported content and does not use it for training, and that changes affecting AI screening are listed in this changelog.
- ヘルプに「AI 判定の検証と限界」の節を足した（開発者自身による評価であること、評価データの偏り、調整と評価に同じデータを使ったこと、学習データとの重なりの可能性、性能が時間とともに変わりうること、レビューの中で確かめる方法）。README にも同じ限界を書いた。
  Added a "Validation and Limitations of AI Screening" section to the help (developer-run evaluations, limited evaluation data, the same data used for tuning and evaluation, possible overlap with training data, performance drift, and how to check within a review). The README describes the same limitations.
- 資金源（JSPS 科研費 25K13585）と利益相反（AI サービスの提供元から報酬や資金を受けていないこと）を、ヘルプ・ランディングページ・README に書いた。
  The funding source (JSPS KAKENHI 25K13585) and a conflict-of-interest statement (no payment or funding from AI service providers) now appear in the help, landing page, and README.
