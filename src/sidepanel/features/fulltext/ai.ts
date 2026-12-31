/**
 * フルテキスト AI判定タブ
 *
 * 全文を確保済み（fulltext_status='cached'）かつ未だAI判定が無い候補を対象に、
 * Gemini には PDF、TypeSafe には抽出した本文を渡して一括判定する（バッチ専用）。
 *
 * - AI判定は1バッチ = 1つの判定者(voter) として Decisions タブへ保存する
 *   （reviewer_id = `llm:{model}@{timestamp}`、screening_phase='fulltext'）。
 *   人間は別 reviewer_id で独立にレビューするため、AI票はそのまま確定保存してよい
 *   （候補プールの投票/集計で人間票と共存する）。
 * - 判定根拠（evidence: quote / page / bbox）は Decision.note(JSON) に格納し、
 *   フルテキストページ(fulltext.html)でPDFハイライトとして再現する。
 * - **対象範囲の既定はプロジェクト全体**。AIは人間とは独立した判定者なので、人間側の
 *   分業（フルテキスト担当割り振り・担当セット絞り込み）では対象を絞らない。
 *   自分の担当分だけ試したいときはラジオで `assigned` を選ぶ。詳細は `lib/fulltext-ai-target.ts`
 * - **「AI判定済み」の判定は Decisions タブの再読込で行う**（Blind 中は参照側の
 *   allFulltextDecisions が空になり、票から導くと同じPDFを何度も課金してしまうため）
 */

import { ensureAiDataConsent } from '../../ui/ai-data-consent-dialog';
import { dom } from './dom';
import { executeAiBatchRun } from './ai-batch-run';
import { state } from '../../state';
import { t } from '../../../lib/i18n';
import { escapeHtml } from '../../utils/text';
import { showToast } from '../../ui/feedback';
import { getVisibleFulltextCandidateList, getProjectFulltextCandidateList } from '../screening/filters';
import { getAssignedSetsForUser, getReferenceAssignmentSet } from '../assignment';
import { setReferences as syncSetReferences } from '../../store/compat';
import {
    loadProjectSnapshot,
    selectReferencesWithStatus,
    saveDecision,
    getLlmConfig,
    getDecisions,
    getFulltextAiActiveRound,
    setFulltextAiActiveRound,
    deleteFulltextAiRound,
    saveLlmExecution,
    updateLlmExecution,
    getLlmExecutions,
} from '../../../lib/sheets-api';
import { setLlmConfig as syncSetLlmConfig } from '../../store/compat';
import {
    extractDriveFileId,
    downloadDriveFile,
    describeDriveAccessError,
} from '../../../lib/drive-api';
import { judgeFulltext, buildFulltextPrompt, FULLTEXT_FINDINGS_PROMPT_VERSION, FULLTEXT_PROMPT_VERSION } from '../../../lib/gemini-fulltext';
import { criterionItems, criterionLabel } from '../../../lib/fulltext-criterion-findings';
import { normalizeExcludeReasonKey } from '../../../lib/exclude-reasons';
import { generateLlmReviewerId } from '../../../lib/llm-reviewer-id';
import { getModelConfig, findModelConfig, AVAILABLE_MODELS } from '../../../lib/gemini-api';
import { getEffectiveApiKey, getEffectiveTypeSafeApiKey } from '../../../lib/storage';
import { filterFulltextGeminiModels, isGeminiDecisionModel } from '../../../lib/gemini-decision-model';
import { filterFulltextModels, isFulltextTypeSafeModel } from '../../../lib/fulltext-models';
import {
    buildTypeSafeFulltextPromptRecord,
    TYPESAFE_FULLTEXT_INCLUDE_THRESHOLD,
    TYPESAFE_FULLTEXT_PROMPT_VERSION,
} from '../../../lib/typesafe-fulltext';
import { judgeTypeSafePdf } from './ai-typesafe';
// ai.ts は全文タブの遅延チャンクに入るので、静的に読んでもサイドパネルの初期 JS は増えない。
// 別名の動的 import にすると、起動コードのチャンク名の表が増える。
import * as geminiDecision from './ai-gemini-decision';
import { getClientVersion } from '../../../lib/client-version';
import {
    buildPromptFromReviewCriteria,
    DEFAULT_SCREENING_PROMPT,
    generateScreeningPromptFromCriteria,
    lacksScreeningCriteria,
} from '../../../lib/prompt-templates';
import { recordPromptTemplate } from '../../../lib/llm-prompt-record';
import { sentGenerationSettings } from '../../../lib/model-generation-settings';
import {
    DEFAULT_FULLTEXT_AI_SCOPE,
    collectAiJudgedRefIds,
    countFulltextAiTargets,
    parseFulltextAiScope,
    selectFulltextAiTargets,
    type FulltextAiScope,
} from '../../../lib/fulltext-ai-target';
import {
    classifyFulltextAiFailure,
    NoDriveUrlError,
    PdfReadError,
    LlmCallError,
    type FulltextAiFailureKind,
} from '../../../lib/fulltext-ai-failures';
import {
    deriveRounds,
    mergeRoundsWithExecutions,
    type AiRoundWithExecution,
} from '../../../lib/fulltext-ai-rounds';
import type { LlmConfig } from '../../../lib/types';
import type {
    ReferenceWithStatus,
    Decision,
    FulltextLlmDecisionNote,
    FulltextJudgeOutput,
    LlmExecution,
} from '../../../lib/types';

/**
 * 全文の AI 判定のセッション状態（プロジェクトに属するもの）。
 * 戻る・ログアウトで丸ごと作り直す。モジュール変数を足すときはここに入れる
 * （tests/session-reset.test.ts が最上位の let を検査する）。
 */
export interface FulltextAiSessionState {
    /** バッチ実行の中断フラグ（実行中は非 null） */
    aiAbort: { cancelled: boolean } | null;
    /** パネル初期化済みか（モデル選択・プロンプトの初回プリフィル制御） */
    aiInitialized: boolean;
    /** 対象範囲（既定はプロジェクト全体。人間の担当割り振りでは絞らない） */
    aiScope: FulltextAiScope;
    /** 採用ラウンドが判定済みの ref_id（renderRounds が Decisions タブから更新するキャッシュ） */
    judgedRefIds: ReadonlySet<string>;
}

export function createFulltextAiSession(): FulltextAiSessionState {
    return {
        aiAbort: null,
        aiInitialized: false,
        aiScope: DEFAULT_FULLTEXT_AI_SCOPE,
        judgedRefIds: new Set<string>(),
    };
}

const session: FulltextAiSessionState = createFulltextAiSession();

export function _getFulltextAiSessionForTest(): FulltextAiSessionState {
    return session;
}

/**
 * 戻る・ログアウトで状態を作り直す。実行中の一括判定は中止してから初期化する
 * （実行中の1件は終わるまで続き、その結果は開始時のシートへ保存される。ラウンドは採用されない）。
 * @returns 実行中の一括判定を中止したら true
 */
export function resetFulltextAiSession(): boolean {
    const running = session.aiAbort;
    if (running) running.cancelled = true;
    Object.assign(session, createFulltextAiSession());
    return running !== null;
}

/**
 * 対象範囲に応じた候補一覧を返す
 * - project: プロジェクト全体（担当割り振り・担当セット絞り込みを無視）
 * - assigned: 自分の担当分＋担当セット絞り込み（候補リストタブと同じ見え方）
 */
function getScopedCandidates(scope: FulltextAiScope): ReferenceWithStatus[] {
    return scope === 'project'
        ? getProjectFulltextCandidateList()
        : getVisibleFulltextCandidateList();
}

/** Decisions タブと採用ラウンドを読み直して「判定済み ref_id」を取得する */
async function fetchJudgedRefIds(spreadsheetId: string): Promise<Set<string>> {
    const [decisions, activeRound] = await Promise.all([
        getDecisions(spreadsheetId),
        getFulltextAiActiveRound(spreadsheetId),
    ]);
    return collectAiJudgedRefIds(
        decisions.map(x => x.decision),
        activeRound ? new Set([activeRound]) : new Set<string>()
    );
}

/** 全文対応モデルの選択肢でセレクトを満たす。 */
function populateModelSelect(): void {
    const select = dom.fulltextAiModelSelect;
    if (select.options.length > 0) return;
    for (const m of filterFulltextModels(AVAILABLE_MODELS)) {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = m.name;
        select.appendChild(opt);
    }
}

/** 選んだモデルの送信内容と判定の制約をモデル選択の下に表示する。 */
function renderModelNote(): void {
    let note = document.getElementById('fulltext-ai-jev-note');
    if (!note) {
        note = document.createElement('p');
        note.id = 'fulltext-ai-jev-note';
        note.className = 'model-key-note';
        dom.fulltextAiModelSelect.after(note);
    }
    const model = dom.fulltextAiModelSelect.value;
    note.textContent = t(isGeminiDecisionModel(model) ? 'ftPage_aiDecisionNote' : 'ftPage_aiJevNote');
    note.classList.toggle('hidden', !isFulltextTypeSafeModel(model) && !isGeminiDecisionModel(model));
    // 文章を返すのは生成型の Gemini だけなので、ほかのモデルでは項目ごとの説明を選ばせない
    dom.fulltextAiFindingsRow.classList.toggle('hidden', !supportsFindings(model));
    renderFindingsState();
}

/** 説明する項目と、説明の有無を実行の前に見せる（リストの設定忘れと、オプションの入れ忘れを防ぐ） */
export function renderFindingsState(): void {
    const items = state.excludeReasonItems;
    dom.fulltextAiFindingsItems.textContent = t('ftPage_aiFindingsItems',
        criterionItems(items).map(i => criterionLabel(i.key, items, uiLanguage())).join(' / '));
    dom.fulltextAiStartBtn.textContent = !supportsFindings(dom.fulltextAiModelSelect.value) ? t('fulltext_aiStart')
        : t(dom.fulltextAiFindingsCheckbox.checked ? 'ftPage_aiStartWithFindings' : 'ftPage_aiStartWithoutFindings');
}

/** 項目ごとの説明を書けるモデルか（生成型の Gemini だけ） */
function supportsFindings(modelId: string): boolean {
    return !isFulltextTypeSafeModel(modelId) && !isGeminiDecisionModel(modelId);
}

/** 項目ごとの説明を書かせる言語。画面の表示言語に合わせる。 */
function uiLanguage(): 'ja' | 'en' {
    return t('guide_language') === 'en' ? 'en' : 'ja';
}

/**
 * レビュー基準をプロンプト欄へ入れる。自動では入れず、押したときだけ入れる
 * （TiAb の「抄録レビューの基準をコピー」と同じ扱い）。
 */
function handleUseReviewCriteria(): void {
    const text = state.reviewCriteria?.text.trim();
    if (!text) return;
    const input = dom.fulltextAiPromptInput;
    if (!lacksScreeningCriteria(input.value) && !confirm(t('criteria_importConfirmOverwrite'))) return;
    input.value = buildPromptFromReviewCriteria(text);
    input.focus();
}

/**
 * TiAb の設定から「実効スクリーニングプロンプト」を組む。
 * TiAb バッチと同じ優先順:
 *   1. 最適化済みプロンプト（llm_screening_prompt）
 *   2. 判定基準（llm_criteria）から生成
 *   3. 汎用デフォルト
 */
function buildEffectivePrompt(cfg: LlmConfig): string {
    if (cfg.llm_screening_prompt && cfg.llm_screening_prompt.trim()) {
        return cfg.llm_screening_prompt;
    }
    if (cfg.llm_criteria) {
        return generateScreeningPromptFromCriteria(cfg.llm_criteria);
    }
    return DEFAULT_SCREENING_PROMPT;
}

/**
 * プロンプトを TiAb の設定からプリフィルする。
 * state.llmConfig は LLM タブを開くまでロードされないため、未ロードならシートから取得する。
 */
async function prefillPrompt(): Promise<void> {
    const input = dom.fulltextAiPromptInput;
    if (input.value.trim()) return; // ユーザー入力済みなら尊重

    let cfg = state.llmConfig;
    // 未ロード（プロンプトも基準も空）ならシートから取得して state に反映
    const looksUnloaded = !cfg || (!cfg.llm_screening_prompt && !cfg.llm_criteria);
    if (looksUnloaded && state.spreadsheetId) {
        try {
            cfg = await getLlmConfig(state.spreadsheetId);
            syncSetLlmConfig(cfg);
        } catch (err) {
            console.warn('[fulltext-ai] LLM設定の取得に失敗:', err);
        }
    }
    // プリフィル前に再度ユーザー入力をチェック（await 中に入力された場合に上書きしない）
    if (input.value.trim()) return;
    input.value = buildEffectivePrompt(cfg);
}

/** AI判定タブを描画する */
export function renderFulltextAi(): void {
    populateModelSelect();
    renderModelNote();
    if (!document.getElementById('fulltext-ai-copyright-notice')) {
        const notice = document.createElement('p');
        notice.id = 'fulltext-ai-copyright-notice';
        notice.className = 'model-key-note warn';
        notice.textContent = t('ftPage_aiCopyrightNotice');
        const helpLink = document.createElement('a');
        helpLink.href = 'https://youkiti.github.io/tiab-review-plugin/help.html#ai-limitations';
        helpLink.target = '_blank';
        helpLink.rel = 'noopener noreferrer';
        helpLink.textContent = t('common_help');
        notice.append(' ', helpLink);
        dom.fulltextAiStartBtn.parentElement!.before(notice);
    }
    if (!session.aiInitialized) {
        session.aiInitialized = true;
        void prefillPrompt();
    }
    dom.fulltextAiUseCriteriaBtn.classList.toggle('hidden', !state.reviewCriteria?.text.trim());
    syncScopeRadios();
    updateAiTargetCount();
    // 判定済み ref_id を Decisions タブから取り直し、件数表示も更新する
    void renderRounds();
}

/** 対象範囲ラジオの表示を現在値に合わせる */
function syncScopeRadios(): void {
    dom.fulltextAiScopeProjectRadio.checked = session.aiScope === 'project';
    dom.fulltextAiScopeAssignedRadio.checked = session.aiScope === 'assigned';
}

// ---------------------------------------------------------------------------
// 判定ラウンド: 採用ラジオ + 削除（TiAb の Run 履歴に相当）
// ---------------------------------------------------------------------------

// AiRound / deriveRounds は src/lib/fulltext-ai-rounds.ts へ移した
// （Decisions由来のラウンドと LLM_Executions の実行履歴を結合する純関数を DOM から切り離すため）。

/** 失敗種別 → i18n キーの対応。UI表示専用（純関数側の分類ロジックとは分離する） */
const FAILURE_KIND_I18N_KEY: Record<FulltextAiFailureKind, string> = {
    drive_denied: 'fulltext_aiFailureKindDriveDenied',
    drive_not_found: 'fulltext_aiFailureKindDriveNotFound',
    drive_auth: 'fulltext_aiFailureKindDriveAuth',
    drive_transient: 'fulltext_aiFailureKindDriveTransient',
    no_drive_url: 'fulltext_aiFailureKindNoDriveUrl',
    pdf: 'fulltext_aiFailureKindPdf',
    llm: 'fulltext_aiFailureKindLlm',
    other: 'fulltext_aiFailureKindOther',
};

// シート直編集等で内訳に混入しうる未知キーを弾くための既知順序（表示順を安定させる）
const FAILURE_KIND_ORDER: FulltextAiFailureKind[] = [
    'drive_denied', 'drive_not_found', 'drive_auth', 'drive_transient',
    'no_drive_url', 'pdf', 'llm', 'other',
];

/** 失敗内訳を「理由: 件数」の読める文へ組み立てる（対処が分かる文言は FAILURE_KIND_I18N_KEY 側で用意） */
function formatFailureBreakdown(breakdown: Partial<Record<FulltextAiFailureKind, number>>): string {
    return FAILURE_KIND_ORDER
        .filter(kind => (breakdown[kind] ?? 0) > 0)
        .map(kind => `${t(FAILURE_KIND_I18N_KEY[kind])}: ${breakdown[kind]}`)
        .join(', ');
}

/** ISO 文字列を読みやすい日時へ（失敗時は原文） */
function formatTimestamp(iso: string): string {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** ラウンド一覧（採用ラジオ＋削除）を再描画する */
async function renderRounds(): Promise<void> {
    const container = dom.fulltextAiRoundsDiv;
    if (!container) return;

    let decisions: Decision[] = [];
    let active: string | null = null;
    try {
        const [dec, act] = await Promise.all([
            getDecisions(state.spreadsheetId),
            getFulltextAiActiveRound(state.spreadsheetId),
        ]);
        decisions = dec.map(x => x.decision);
        active = act;
        // 「AI判定済み」は Blind 中に参照側の票から導けないため、ここで取得した
        // Decisions 行から採用ラウンド基準で作り直す（対象件数表示もこの値を使う）
        session.judgedRefIds = collectAiJudgedRefIds(decisions, active ? new Set([active]) : new Set<string>());
        updateAiTargetCount();
    } catch (err) {
        // 無言で空にすると「ラウンドがまだ無い」状態と見分けが付かないため、失敗を明示する
        console.warn('[fulltext-ai] ラウンド取得に失敗:', err);
        container.innerHTML = '';
        const error = document.createElement('div');
        error.className = 'fulltext-ai-rounds-error';
        error.textContent = t('fulltext_aiRoundsError', err instanceof Error ? err.message : String(err));
        container.appendChild(error);
        return;
    }

    // 実行履歴（失敗件数・内訳等）は付加情報にすぎないため、取得に失敗しても
    // ラウンド一覧そのものは従来どおり表示する（Decisions取得失敗とは別枠でcatchする）。
    // 全件失敗したラウンドは Decisions に1行も無いため、失敗時は「実行履歴のみのラウンド」が
    // 一覧から抜け落ちるが、それ以外の表示（採用ラジオ等）は維持できる。
    let executions: LlmExecution[] = [];
    try {
        executions = await getLlmExecutions(state.spreadsheetId);
    } catch (err) {
        console.warn('[fulltext-ai] 実行履歴の取得に失敗:', err);
    }

    const rounds = mergeRoundsWithExecutions(deriveRounds(decisions), executions);
    container.innerHTML = '';

    if (rounds.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'fulltext-ai-rounds-empty';
        empty.textContent = t('fulltext_aiRoundsEmpty');
        container.appendChild(empty);
        return;
    }

    // ラウンドがあるのに未採用だと、全文閲覧ウィンドウでハイライトが一切出ない。
    // 気づけないまま使われる状態なので、選択を促す注意を先頭に出す。
    if (!active) {
        const notice = document.createElement('div');
        notice.className = 'fulltext-ai-rounds-notice';
        notice.textContent = t('fulltext_aiRoundsNotAdopted');
        container.appendChild(notice);
    }

    // 「採用なし」行
    container.appendChild(buildNoneRow(active));
    for (const r of rounds) {
        container.appendChild(buildRoundRow(r, active));
    }
}

/** 「採用なし」を選ぶラジオ行 */
function buildNoneRow(active: string | null): HTMLElement {
    const row = document.createElement('label');
    row.className = 'fulltext-ai-round-row';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'ft-ai-round';
    radio.checked = !active;
    radio.addEventListener('change', () => { if (radio.checked) void adoptRound(null); });
    const label = document.createElement('span');
    label.className = 'fulltext-ai-round-none';
    label.textContent = t('fulltext_aiRoundNone');
    row.append(radio, label);
    return row;
}

/** 1ラウンドの行（採用ラジオ・情報・削除ボタン） */
function buildRoundRow(r: AiRoundWithExecution, active: string | null): HTMLElement {
    const row = document.createElement('div');
    row.className = 'fulltext-ai-round-row';
    if (r.reviewerId === active) row.classList.add('active');

    // 0件成功のラウンド（executions側にしか無い＝全件失敗）は、採用しても Decisions に
    // 票が無く意味がなく、削除しても消す行が無いため採用ラジオ・削除ボタンを無効化する
    const zeroSuccess = r.total === 0;
    if (zeroSuccess) row.classList.add('zero-success');

    const main = document.createElement('label');
    main.className = 'fulltext-ai-round-main';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'ft-ai-round';
    radio.checked = r.reviewerId === active;
    radio.disabled = zeroSuccess;
    if (zeroSuccess) radio.title = t('fulltext_aiRoundZeroSuccessHint');
    radio.addEventListener('change', () => { if (radio.checked) void adoptRound(r.reviewerId); });

    const info = document.createElement('span');
    info.className = 'fulltext-ai-round-info';
    const title = document.createElement('span');
    title.className = 'fulltext-ai-round-title';
    title.textContent = `${r.model} · ${formatTimestamp(r.timestamp)}`;
    info.appendChild(title);

    // 実行者（Drive の失敗は実行者固有の事実。drive.file は「アプリ×ユーザー×ファイル」単位の
    // 付与なので、どのアカウントで権限を付与し直せば良いかはここに出さないと特定できない）
    // executedBy が無い（実行履歴の無い過去のラウンド）ときは何も出さない
    if (r.executedBy) {
        const executedBy = document.createElement('span');
        executedBy.className = 'fulltext-ai-round-executed-by';
        executedBy.textContent = t('fulltext_aiRoundExecutedBy', r.executedBy);
        info.appendChild(executedBy);
    }

    const counts = document.createElement('span');
    counts.className = 'fulltext-ai-round-counts';
    counts.textContent = t('fulltext_aiRoundCounts', [String(r.include), String(r.exclude), String(r.maybe), String(r.total)]);
    info.appendChild(counts);

    // 処理済み/対象件数（実行履歴があるラウンドのみ）。isIncomplete のときは未完了である旨も添える。
    // 新しい列は足さず、実行履歴側の件数から導出した値（PR #102 レビュー指摘: 中断した実行が
    // 完了実行と見分けが付かない問題への対応。詳細は fulltext-ai-rounds.ts の processedCount/
    // isIncomplete のコメント参照）
    if (r.hasExecution && r.targetCount !== null) {
        const processed = document.createElement('span');
        processed.className = 'fulltext-ai-round-processed';
        if (r.isIncomplete) processed.classList.add('incomplete');
        processed.textContent = r.isIncomplete
            ? t('fulltext_aiRoundProcessedIncomplete', [String(r.processedCount), String(r.targetCount)])
            : t('fulltext_aiRoundProcessed', [String(r.processedCount), String(r.targetCount)]);
        info.appendChild(processed);
    }

    // 失敗件数・内訳（1件以上あるときだけ表示）。「ファイルが壊れている」ではなく
    // 「実行したアカウントから読み取れなかった」旨が伝わるよう、対処が分かる文言にする
    // （FAILURE_KIND_I18N_KEY / formatFailureBreakdown 参照）
    if (r.failedCount > 0) {
        const failed = document.createElement('span');
        failed.className = 'fulltext-ai-round-failed';
        failed.textContent = t('fulltext_aiRoundFailed', [String(r.failedCount), formatFailureBreakdown(r.failureBreakdown)]);
        info.appendChild(failed);
    }

    // 0件成功の理由をラウンド行自体に明示する（無効化しただけだと理由が分からないため）
    if (zeroSuccess) {
        const zeroNotice = document.createElement('span');
        zeroNotice.className = 'fulltext-ai-round-zero-notice';
        zeroNotice.textContent = t('fulltext_aiRoundZeroSuccessHint');
        info.appendChild(zeroNotice);
    }

    main.append(radio, info);

    const del = document.createElement('button');
    del.className = 'fulltext-ai-round-delete';
    del.textContent = t('fulltext_aiRoundDelete');
    del.disabled = zeroSuccess;
    if (zeroSuccess) del.title = t('fulltext_aiRoundZeroSuccessHint');
    del.addEventListener('click', () => { if (!zeroSuccess) void deleteRound(r.reviewerId); });

    row.append(main, del);
    return row;
}

/** ラウンドを採用（null で採用解除）する */
async function adoptRound(reviewerId: string | null): Promise<void> {
    try {
        await setFulltextAiActiveRound(state.spreadsheetId, reviewerId);
        await reloadReferences(state.spreadsheetId);
        showToast(reviewerId ? t('fulltext_aiRoundAdopted') : t('fulltext_aiRoundNone'), 2500);
        void renderRounds();
    } catch (err) {
        showToast(`採用の保存に失敗しました: ${err instanceof Error ? err.message : String(err)}`, 4000);
        void renderRounds();
    }
}

/** ラウンドを削除する */
async function deleteRound(reviewerId: string): Promise<void> {
    if (!window.confirm(t('fulltext_aiRoundDeleteConfirm'))) return;
    try {
        const n = await deleteFulltextAiRound(state.spreadsheetId, reviewerId);
        await reloadReferences(state.spreadsheetId);
        showToast(t('fulltext_aiRoundDeleted', String(n)), 3000);
        void renderRounds();
        updateAiTargetCount();
    } catch (err) {
        showToast(`削除に失敗しました: ${err instanceof Error ? err.message : String(err)}`, 4000);
    }
}

/** 対象件数の表示を更新する */
function updateAiTargetCount(): void {
    const counts = countFulltextAiTargets(getScopedCandidates(session.aiScope), session.judgedRefIds);

    const lines = [
        `<span class="fulltext-ai-target-main">${escapeHtml(t('fulltext_aiTarget', String(counts.target)))}</span>`,
        `<span class="fulltext-ai-target-sub">${escapeHtml(t('fulltext_aiTargetSub', String(counts.cached)))}</span>`,
    ];

    // 採用ラウンドで判定済みのため除外した件数（0件表示の理由が分からなくなるのを防ぐ）
    if (counts.alreadyJudged > 0) {
        lines.push(
            `<span class="fulltext-ai-target-sub">${escapeHtml(t('fulltext_aiTargetJudged', String(counts.alreadyJudged)))}</span>`
        );
    }

    if (counts.linkOnly > 0) {
        lines.push(
            `<span class="fulltext-ai-target-sub">${escapeHtml(t('fulltext_aiTargetLinkOnly', String(counts.linkOnly)))}</span>`
        );
    }
    if (counts.noFulltext > 0) {
        lines.push(
            `<span class="fulltext-ai-target-sub">${escapeHtml(t('fulltext_aiTargetNoFulltext', String(counts.noFulltext)))}</span>`
        );
    }

    // プロジェクト全体を対象にしているとき、そのうち自分の担当分が何件かを併記する
    // （担当割り振りをしていて件数が変わる場合のみ）
    if (session.aiScope === 'project') {
        const assigned = countFulltextAiTargets(getScopedCandidates('assigned'), session.judgedRefIds);
        if (assigned.target !== counts.target) {
            lines.push(
                `<span class="fulltext-ai-target-sub">${escapeHtml(t('fulltext_aiTargetAssignedShare', String(assigned.target)))}</span>`
            );
        }
    }

    dom.fulltextAiTargetDiv.innerHTML = lines.join('');
}

/** ログ行を追加する */
function appendLog(text: string, cls = ''): void {
    const line = document.createElement('div');
    line.className = `fulltext-ai-log-line ${cls}`.trim();
    line.textContent = text;
    dom.fulltextAiLogDiv.appendChild(line);
    dom.fulltextAiLogDiv.scrollTop = dom.fulltextAiLogDiv.scrollHeight;
}

/** 進捗バー・テキストを更新する */
function updateProgress(done: number, total: number, ok: number, ng: number): void {
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    dom.fulltextAiProgressFill.style.width = `${pct}%`;
    dom.fulltextAiProgressText.textContent = t('fulltext_aiProgress', [String(done), String(total), String(ok), String(ng)]);
}

/** 一括AI判定を開始する */
async function handleStartAiBatch(): Promise<void> {
    if (session.aiAbort) return; // 二重起動防止

    // セレクトが未描画で空のときは、従来どおり先頭の Gemini モデルを使う
    const modelId = dom.fulltextAiModelSelect.value || filterFulltextGeminiModels(AVAILABLE_MODELS)[0].id;
    const modelConfig = findModelConfig(modelId);
    if (!modelConfig) {
        showToast(t('llm_unknownModel', modelId));
        return;
    }

    const isTypeSafe = isFulltextTypeSafeModel(modelId);
    const isDecision = isGeminiDecisionModel(modelId);
    // 基準の無い判定は、AI が基準を作り上げてしまい当てにならない
    if (lacksScreeningCriteria(dom.fulltextAiPromptInput.value) && !confirm(t('ftPage_aiNoCriteriaConfirm'))) {
        dom.fulltextAiPromptInput.focus();
        return;
    }
    const withFindings = supportsFindings(modelId) && dom.fulltextAiFindingsCheckbox.checked;
    const language = withFindings ? uiLanguage() : 'ja';
    const apiKey = await (isTypeSafe ? getEffectiveTypeSafeApiKey() : getEffectiveApiKey());
    if (!apiKey) {
        showToast(t(isTypeSafe ? 'llm_typeSafeApiKeyRequired' : 'llm_apiKeyRequired'));
        return;
    }
    if (!(await ensureAiDataConsent(isTypeSafe ? 'typesafe' : 'gemini'))) {
        showToast(t('llmExt_aiConsent_declined'));
        return;
    }

    const screeningPrompt = dom.fulltextAiPromptInput.value.trim() || DEFAULT_SCREENING_PROMPT;

    const spreadsheetId = state.spreadsheetId;

    // 実行直前だけは Decisions タブを読み直し、サーバーの真値で「判定済み」を確定する
    // （画面表示のキャッシュはタブを開いた時点のスナップショットで、他レビュアーが
    //   直前に実行した分を取りこぼす）。読み取りに失敗した場合はキャッシュで続行する
    let refetchFailed = false;
    try {
        const fetched = await fetchJudgedRefIds(spreadsheetId);
        // 待っている間に戻る・ログアウトで別のプロジェクトへ切り替わっていたら、結果は使わず始めない
        if (state.spreadsheetId !== spreadsheetId) return;
        session.judgedRefIds = fetched;
    } catch (err) {
        refetchFailed = true;
        console.warn('[fulltext-ai] 判定済み ref_id の再取得に失敗:', err);
    }

    if (state.spreadsheetId !== spreadsheetId) return;
    const targets = selectFulltextAiTargets(getScopedCandidates(session.aiScope), session.judgedRefIds);
    if (targets.length === 0) {
        updateAiTargetCount();
        showToast(t(session.judgedRefIds.size > 0 ? 'ftPage_aiNoTargetJudged' : 'fulltext_aiNoTarget'), 6000);
        return;
    }
    // 終わると今回のラウンドが自動採用され、前のラウンドだけにある判定は画面と集計から外れる
    if (session.judgedRefIds.size > 0
        && !confirm(t('ftPage_aiPartialConfirm', [String(targets.length), String(session.judgedRefIds.size)]))) return;

    // この一括判定を1つの判定者(voter)として扱う共通 reviewer_id
    const batchTimestamp = new Date();
    const reviewerId = generateLlmReviewerId(modelConfig.model, batchTimestamp);
    const executionId = reviewerId;

    // UI: 実行状態へ
    const run = { cancelled: false };
    session.aiAbort = run;
    // 戻る・ログアウトで初期化されると session.aiAbort は別の値になる。その後は画面に書かない
    const isCurrentRun = (): boolean => session.aiAbort === run;
    dom.fulltextAiStartBtn.classList.add('hidden');
    dom.fulltextAiStopBtn.classList.remove('hidden');
    dom.fulltextAiStopBtn.disabled = false;
    dom.fulltextAiProgressDiv.classList.remove('hidden');
    dom.fulltextAiLogDiv.innerHTML = '';
    dom.fulltextAiModelSelect.disabled = true;
    dom.fulltextAiPromptInput.disabled = true;
    dom.fulltextAiFindingsCheckbox.disabled = true;
    dom.fulltextAiUseCriteriaBtn.disabled = true;
    setScopeRadiosDisabled(true);
    if (refetchFailed) appendLog(t('fulltext_aiJudgedRefetchFailed'), 'log-warn');

    // 実行履歴（LLM_Executions）に開始行を先書きする。中断・全件失敗でも「実行した」事実が
    // 残るようにするのが本Issueの主眼。References/Decisions タブは一切触らない
    // （fulltext_status を書き換えると候補プールから全員分外れ、Decisions に失敗行を書くと
    //   κ算出とラウンド管理が壊れるため）。
    const decisionModule = isDecision ? geminiDecision : undefined;
    const decisionPrompt = decisionModule?.buildGeminiDecisionFulltextPromptRecord(screeningPrompt, state.excludeReasonItems);
    const initialExecution: LlmExecution = {
        execution_id: executionId,
        execution_type: 'fulltext_batch_screening',
        timestamp: batchTimestamp.toISOString(),
        model: modelConfig.model,
        requested_model: modelId,
        ...sentGenerationSettings(modelConfig.model, modelConfig),
        ...await recordPromptTemplate(
            decisionPrompt ?? (isTypeSafe ? buildTypeSafeFulltextPromptRecord(screeningPrompt, state.excludeReasonItems)
                : buildFulltextPrompt(screeningPrompt, language, state.excludeReasonItems, withFindings)),
            decisionModule ? decisionModule.GEMINI_DECISION_FULLTEXT_PROMPT_VERSION
                : isTypeSafe ? TYPESAFE_FULLTEXT_PROMPT_VERSION
                    : withFindings ? FULLTEXT_FINDINGS_PROMPT_VERSION : FULLTEXT_PROMPT_VERSION
        ),
        // フルテキストAI判定の判定基準は TiAb の criteria_snapshot（LlmCriteria）とそのまま
        // 対応しない。buildEffectivePrompt() は llm_criteria をプロンプト生成の入力の1つとして
        // 使っているため、それが読み込み済みならスナップショットとして入れる。無ければ
        // （PICO等のテンプレートを使わずプロンプトを直接編集した場合など）意味のある値が無いので null。
        criteria_snapshot: state.llmConfig?.llm_criteria ?? null,
        screening_prompt: screeningPrompt,
        include_threshold: decisionModule ? decisionModule.GEMINI_DECISION_FULLTEXT_INCLUDE_THRESHOLD
            : isTypeSafe ? TYPESAFE_FULLTEXT_INCLUDE_THRESHOLD : 0,
        target_count: targets.length,
        include_count: 0,
        exclude_count: 0,
        maybe_count: 0,
        status: 'pending',
        // フルテキストAI判定の採用状態は Config の fulltext_ai_active_round が正であり、
        // LLM_Executions.is_active と二重管理しないため常に false 固定にする
        is_active: false,
        executed_by: state.userEmail,
        // AI判定のスキーマ(enum)・プロンプトはこのリストから生成される（judgeOne の judgeFulltext 呼び出し
        // 参照）。あとで fulltext_exclude_reasons のラベルを変えても、この Run が何の区分で判定したかを
        // 復元できるようにスナップショットを残す（criteria_snapshot / screening_prompt と同列）。
        exclude_reasons_snapshot: JSON.stringify(state.excludeReasonItems),
    };
    // 開始行の保存に成功したか（終了時の記録方法をこれで分岐する。must-fix 3 参照）
    let executionLogWritten = false;
    try {
        await saveLlmExecution(spreadsheetId, initialExecution);
        executionLogWritten = true;
    } catch (err) {
        // 履歴の書き込み失敗は判定結果より軽い。判定処理自体は止めず、警告として出すだけにする
        console.warn('[fulltext-ai] 実行履歴（開始）の保存に失敗:', err);
        appendLog(t('fulltext_aiExecutionLogFailed'), 'log-warn');
    }

    await executeAiBatchRun(
        { spreadsheetId, reviewerId, executionId, targets, run, isCurrentRun, initialExecution, executionLogWritten },
        {
            judgeOne: ref => judgeOne(ref, screeningPrompt, modelConfig, reviewerId, executionId, modelId, spreadsheetId, withFindings, language),
            setFulltextAiActiveRound,
            updateLlmExecution,
            saveLlmExecution,
            reloadReferences,
            showToast,
            appendLog,
            updateProgress,
            finishUi: () => {
                dom.fulltextAiStartBtn.classList.remove('hidden');
                dom.fulltextAiStopBtn.classList.add('hidden');
                dom.fulltextAiStopBtn.disabled = false;
                dom.fulltextAiModelSelect.disabled = false;
                dom.fulltextAiPromptInput.disabled = false;
                dom.fulltextAiFindingsCheckbox.disabled = false;
                dom.fulltextAiUseCriteriaBtn.disabled = false;
                setScopeRadiosDisabled(false);
                updateAiTargetCount();
                void renderRounds();
            },
            clearRun: () => { session.aiAbort = null; },
        }
    );
}

/** 1件の PDF を選択したモデルで判定し、最終判定と根拠の欠けの有無を返す。 */
async function judgeOne(
    ref: ReferenceWithStatus,
    screeningPrompt: string,
    modelConfig: ReturnType<typeof getModelConfig>,
    reviewerId: string,
    executionId: string,
    requestedModel: string,
    spreadsheetId: string,
    withFindings: boolean,
    language: 'ja' | 'en'
): Promise<{ decision: 'include' | 'exclude' | 'maybe'; evidenceTruncated: boolean }> {
    const fileId = ref.fulltext_url ? extractDriveFileId(ref.fulltext_url) : null;
    // i18n文言（t()）に依存したエラーだと表示言語が変わったときに分類が壊れるため、
    // 専用のエラークラス（classifyFulltextAiFailure で判別）を投げる。UI表示文言は
    // 呼び出し側（handleStartAiBatch）が describeDriveAccessError() 経由/フォールバックで組み立てる
    if (!fileId) throw new NoDriveUrlError(t('fulltext_aiErrNoDrive'));

    const blob = await downloadDriveFile(fileId);
    let bytes: Uint8Array;
    try {
        bytes = new Uint8Array(await blob.arrayBuffer());
    } catch (err) {
        // Driveからのダウンロード自体は成功しているので、ここでの失敗はDriveアクセスの問題ではなく
        // PDFバイト列としての読み取り失敗（破損ファイル等）として分類する
        throw new PdfReadError(err);
    }

    // スキャン(画像only)PDFかを判定時に記録し、ビューアの表示経路によらず
    // 「ハイライト精度が落ちる」注意を出せるようにする。検出失敗でも判定は続行する。
    // Issue #155: チャンク読込失敗は検出失敗のcatchに入れず、AI判定の失敗として伝播する。
    const isTypeSafe = isFulltextTypeSafeModel(requestedModel);
    const isDecision = isGeminiDecisionModel(requestedModel);
    let imageOnly: boolean | undefined;
    if (!isTypeSafe && !isDecision) {
        const { detectImageOnlyPdf } = await import(/* webpackChunkName: "pdf-image-only" */ '../../../lib/pdf-image-only');
        try {
            imageOnly = (await detectImageOnlyPdf(bytes)).imageOnly;
        } catch (err) {
            console.warn('[fulltext-ai] image-only detection failed:', err);
        }
    }

    type JudgeFulltextResult = Awaited<ReturnType<typeof judgeFulltext>>;
    let output: JudgeFulltextResult['output'];
    let usageMetadata: JudgeFulltextResult['usageMetadata'];
    let responseMetadata: JudgeFulltextResult['responseMetadata'];
    let evidenceTruncated: boolean;
    let typeSafeNote: Partial<FulltextLlmDecisionNote> = {};
    // 本文抽出用チャンクの読み込み失敗は、LLM 呼び出しの失敗に包まず伝播させる。
    const typeSafeResult = isTypeSafe ? await judgeTypeSafePdf(bytes, {
        model: modelConfig.model, title: ref.title, screeningPrompt, reasonItems: state.excludeReasonItems,
    }) : undefined;
    const decisionModule = isDecision ? geminiDecision : undefined;
    const decisionResult = decisionModule ? await decisionModule.judgeGeminiDecisionPdf(bytes, {
        model: modelConfig.model, title: ref.title, screeningPrompt, reasonItems: state.excludeReasonItems,
    }) : undefined;
    try {
        if (decisionResult) {
            ({ output, usageMetadata, responseMetadata, evidenceTruncated } = decisionResult);
            typeSafeNote = decisionResult.note;
        } else if (typeSafeResult) {
            ({ output, usageMetadata, responseMetadata, evidenceTruncated } = typeSafeResult);
            typeSafeNote = typeSafeResult.note;
            imageOnly = false;
        } else {
            ({ output, usageMetadata, responseMetadata, evidenceTruncated } = await judgeFulltext(
                bytes, screeningPrompt, modelConfig, language, undefined, state.excludeReasonItems, withFindings
            ));
        }
    } catch (err) {
        // judgeFulltext は PDFサイズ超過（PdfTooLargeError）や Gemini API 呼び出し失敗
        // （GeminiApiError）等、既に分類可能なエラーはそのまま投げてくる。
        // それ以外（レスポンスボディが空、ネットワーク例外等の未分類エラー）は
        // classifyFulltextAiFailure だと 'other' に落ちてしまい、Gemini呼び出し中に起きた
        // 失敗だという実態が実行履歴から読み取れなくなるため、ここで LlmCallError にラップし直す
        // （メッセージ・原因は保持するのでログ表示は変わらない）。
        throw classifyFulltextAiFailure(err) === 'other' ? new LlmCallError(err) : err;
    }

    // normalizeDecision は output.decision が列挙外（モデルの逸脱出力）でも
    // include_probability からフォールバックする。note・reason の両方でこの最終判定を
    // 基準に揃えるため、note を組み立てるより前に確定させる。
    const normalizedDecision = normalizeDecision(output);
    // 除外時のみ正規化済みキーを持たせる（人間判定の reason 運用と揃える）。
    // カスタム理由では 'other' が存在しないことがあるため、リストに無い値は
    // normalizeExcludeReasonKey でフォールバック理由（常に末尾）へ寄せる。
    const normalizedReasonKey = normalizedDecision === 'exclude'
        ? normalizeExcludeReasonKey(output.exclude_reason_category, state.excludeReasonItems)
        : undefined;

    const note: FulltextLlmDecisionNote = {
        type: 'llm_fulltext',
        execution_id: executionId,
        model: modelConfig.model,
        requested_model: requestedModel,
        model_version: responseMetadata?.modelVersion,
        response_id: responseMetadata?.responseId,
        include_probability: output.include_probability,
        reason: output.reason,
        // note には decision.reason と同じ正規化後のキーを入れる（バナー・シート表示が
        // 食い違わないように）。モデルの生出力はデバッグ価値があるため、正規化で値が
        // 変わった場合だけ exclude_reason_category_raw に残す。
        exclude_reason_category: normalizedReasonKey,
        exclude_reason_category_raw: output.exclude_reason_category && output.exclude_reason_category !== normalizedReasonKey
            ? output.exclude_reason_category
            : undefined,
        // 見出しは実行時の項目名を残す。後でリストを変えても、古い説明が新しい見出しの下に出ない
        criterion_findings: output.criterion_findings?.map(f => ({
            ...f, label: criterionLabel(f.criterion, state.excludeReasonItems, language),
        })),
        evidence: output.evidence,
        image_only: imageOnly,
        evidence_truncated: evidenceTruncated ? true : undefined,
        prompt_version: decisionModule ? decisionModule.GEMINI_DECISION_FULLTEXT_PROMPT_VERSION : isTypeSafe ? TYPESAFE_FULLTEXT_PROMPT_VERSION
            : withFindings ? FULLTEXT_FINDINGS_PROMPT_VERSION : FULLTEXT_PROMPT_VERSION,
        ...typeSafeNote,
        usageMetadata,
    };

    const decision: Decision = {
        decision_id: crypto.randomUUID(),
        ref_id: ref.ref_id,
        reviewer_id: reviewerId,
        decision: normalizedDecision,
        // 除外時は Decisions の reason 列に除外理由の区分を入れる（人間判定と同じ運用）。
        // note.exclude_reason_category と同じ正規化済みキーを使う（食い違い防止）。
        reason: normalizedReasonKey,
        note: JSON.stringify(note),
        decided_at: new Date().toISOString(),
        client_version: getClientVersion('-llm'),
        screening_phase: 'fulltext',
    };

    await saveDecision(spreadsheetId, decision);
    return { decision: normalizedDecision, evidenceTruncated };
}

/** 出力の decision を最終決定に正規化（maybe はそのまま保持） */
function normalizeDecision(output: FulltextJudgeOutput): 'include' | 'exclude' | 'maybe' {
    if (output.decision === 'include' || output.decision === 'exclude' || output.decision === 'maybe') {
        return output.decision;
    }
    return output.include_probability >= 0.5 ? 'include' : 'exclude';
}

/**
 * 参照を再読込して state を更新する（refreshReferencesAfterBatch と同じロジック）。
 * fulltext/results.ts の裁定票保存後の再読込からも呼ばれる（同じ処理を書き起こさず、この経路を共有する）。
 */
export async function reloadReferences(spreadsheetId: string): Promise<void> {
    try {
        const userEmail = state.userEmail;
        const isKeyOpened = state.isKeyOpened;
        const snapshot = await loadProjectSnapshot(spreadsheetId, userEmail, { history: isKeyOpened, duplicateCandidates: false });
        if (snapshot.spreadsheetId !== state.spreadsheetId) return;
        const refs = selectReferencesWithStatus(snapshot, userEmail, isKeyOpened);

        const visibleRefs = (() => {
            if (state.isAdmin) return refs;
            const config = state.assignmentConfig;
            if (config.status !== 'configured') return refs;
            const assignedSets = getAssignedSetsForUser(config, userEmail);
            return refs.filter(ref => assignedSets.has(getReferenceAssignmentSet(ref)));
        })();

        syncSetReferences(visibleRefs);
        // プロジェクト全体を対象にする表示（対象件数・結果タブ）が絞り込み前の
        // 全文献を見るため、こちらも一緒に更新する
        state.setAllReferences(refs);
    } catch (error) {
        console.error('[fulltext-ai] Failed to reload references:', error);
    }
}

/** 実行を中断する */
function handleStopAiBatch(): void {
    if (session.aiAbort) {
        session.aiAbort.cancelled = true;
        dom.fulltextAiStopBtn.disabled = true;
        appendLog(t('fulltext_aiCancelling'), 'log-warn');
    }
}

/** 実行中は対象範囲を変えられないようにする */
function setScopeRadiosDisabled(disabled: boolean): void {
    dom.fulltextAiScopeProjectRadio.disabled = disabled;
    dom.fulltextAiScopeAssignedRadio.disabled = disabled;
}

/** 対象範囲の変更を反映する */
function handleScopeChange(scope: FulltextAiScope): void {
    session.aiScope = parseFulltextAiScope(scope);
    updateAiTargetCount();
}

export function setupFulltextAiListeners(): void {
    dom.fulltextAiModelSelect.addEventListener('change', renderModelNote);
    dom.fulltextAiUseCriteriaBtn.addEventListener('click', handleUseReviewCriteria);
    dom.fulltextAiFindingsCheckbox.addEventListener('change', renderFindingsState);
    dom.fulltextAiStartBtn?.addEventListener('click', () => { void handleStartAiBatch(); });
    dom.fulltextAiStopBtn?.addEventListener('click', () => {
        dom.fulltextAiStopBtn.disabled = false;
        handleStopAiBatch();
    });
    dom.fulltextAiScopeProjectRadio?.addEventListener('change', () => {
        if (dom.fulltextAiScopeProjectRadio.checked) handleScopeChange('project');
    });
    dom.fulltextAiScopeAssignedRadio?.addEventListener('change', () => {
        if (dom.fulltextAiScopeAssignedRadio.checked) handleScopeChange('assigned');
    });
}
