/** チーム判定の集計。画面と CLI で共有する DOM 非依存の純粋関数。 */
import type { AssignmentConfig, Decision, ReferenceWithStatus } from './types';
import { computeReviewerKey } from './decision-conflict';
import { isMlAutoDecision } from './client-version';
import { getExpectedReviewersForRef } from './assignment-roster';

export type TeamStatus = 'include' | 'exclude' | 'maybe' | 'conflict' | 'incomplete' | 'pending' | 'blinded';

/**
 * レビュアーキーのグループ順（人間 → ML(::ml) → AI(llm:)）
 */
function reviewerGroupOrder(key: string): number {
    if (key.startsWith('llm:')) return 2;
    if (key.endsWith('::ml')) return 1;
    return 0;
}

function sortReviewerKeys(keys: string[]): string[] {
    return [...keys].sort((a, b) => {
        const ga = reviewerGroupOrder(a);
        const gb = reviewerGroupOrder(b);
        if (ga !== gb) return ga - gb;
        return a.localeCompare(b);
    });
}

/**
 * エクスポートに出すレビュアー列のキー一覧を計算する。
 * 人間 → ML(`email::ml`) → AI(`llm:`) の順、各グループ内はキー昇順。
 *
 * - 全 ref の allDecisions を走査し computeReviewerKey でキー化する（空キーは無視）。
 * - enabledReviewers に含まれるキーだけを採用する。
 * - ただし積が空になった場合は全キーにフォールバックする
 *   （lib/fulltext-results-summary.ts の effectiveFulltextJudges() と同じ安全弁。最小1人を保証する）。
 */
export function collectReviewerKeys(
    refs: ReferenceWithStatus[],
    enabledReviewers: Set<string>,
    treatMlAsManual: boolean
): string[] {
    const allKeys = new Set<string>();
    for (const ref of refs) {
        for (const d of ref.allDecisions || []) {
            const key = computeReviewerKey(d, treatMlAsManual);
            if (key) allKeys.add(key);
        }
    }

    const filtered = [...allKeys].filter(k => enabledReviewers.has(k));
    const effective = filtered.length > 0 ? filtered : [...allKeys];
    return sortReviewerKeys(effective);
}

/**
 * 1文献のレビュアーキー → 有効な最新判定 のマップを作る。
 *
 * - allDecisions を computeReviewerKey でキー化し、enabledReviewers に含まれるものだけ採用する
 *   （フォールバック済みの実効レビュアー集合を呼び出し側から渡すこと）。
 * - 同一キーに複数判定がある場合（Decisions は追記専用）は decided_at が最大のものを採用する。
 * - 採用した最新判定の decision が 'pending' または空文字の場合は、未判定として map に入れない
 *   （reference-status.ts の mergeReferencesWithAllDecisions と同じ扱い）。
 */
export function buildReviewerDecisionMap(
    ref: ReferenceWithStatus,
    enabledReviewers: Set<string>,
    treatMlAsManual: boolean
): Map<string, Decision> {
    const latestByKey = new Map<string, Decision>();
    for (const d of ref.allDecisions || []) {
        const key = computeReviewerKey(d, treatMlAsManual);
        if (!key || !enabledReviewers.has(key)) continue;
        const existing = latestByKey.get(key);
        if (!existing || (d.decided_at || '') > (existing.decided_at || '')) {
            latestByKey.set(key, d);
        }
    }

    const result = new Map<string, Decision>();
    for (const [key, d] of latestByKey) {
        if (!d.decision || d.decision === 'pending') continue; // 未判定として除外
        result.set(key, d);
    }
    return result;
}

/**
 * レビュアーキーを「人」単位のキーに正規化する。
 * - `llm:` で始まるキー（AI）は人ではないので null（呼び出し側で除外すること）
 * - `::ml` サフィックスは剥がす（同一人物の手動判定と同じ人として畳む）
 * - 小文字化してトリム（reviewerMap 側が小文字正規化済みのため）
 */
function personKeyOf(key: string): string | null {
    if (key.startsWith('llm:')) return null;
    const bare = key.endsWith('::ml') ? key.slice(0, -4) : key;
    const normalized = bare.trim().toLowerCase();
    return normalized || null;
}

/** レビュアーキー配列を「人」単位の集合にする（AIは除外、ML判定は本人に畳む） */
function personsOf(keys: Iterable<string>): Set<string> {
    const result = new Set<string>();
    for (const key of keys) {
        const person = personKeyOf(key);
        if (person) result.add(person);
    }
    return result;
}

export interface TeamDecisionSummary {
    teamStatus: TeamStatus;
    /** この文献を判定した「人」の数。AI・ML自動判定は含まない。確認済みML判定は本人に畳む */
    nJudged: number;
    /** 人の判定が無く、ML停止基準による未読除外だけで除外された文献 */
    excludedByStoppingRule?: boolean;
    /** 分母。0 は「分母が決められない」を意味し、incomplete 判定を行わない */
    nExpected: number;
    /** 列・decision_notes 出力用。AI・ML を含む全キー（従来どおり） */
    byReviewer: Map<string, Decision>;
}

/**
 * team_status と判定人数を計算する。
 *
 * | 条件                                          | teamStatus  |
 * |------------------------------------------------|-------------|
 * | byReviewer.size === 0                          | pending     |
 * | 停止基準の除外を含む有効人数が0                 | pending     |
 * | 停止基準の除外を含む有効人数 < nExpected         | incomplete  |
 * | byReviewer の全判定値（AI・ML含む）が2種類以上 | conflict    |
 * | 上記以外（全員一致）                            | その判定値  |
 *
 * `blinded` はここでは返さない（呼び出し側がブラインド時に使う）。
 *
 * `reviewerKeys` は collectReviewerKeys() の戻り値（enabledReviewers との積、フォールバック
 * 込みで解決済み）を渡すこと。このマップの実効レビュアー集合は reviewerKeys 自体から作る
 * （生の enabledReviewers で再フィルタすると、collectReviewerKeys がフォールバックした場合に
 * 判定が実際にはあるのに 0 人扱いになってしまうため）。
 *
 * `nJudged` はAI・ML自動判定を除き、確認済みML判定は本人に畳む。
 * `nExpected` は従来どおり「人」単位（AIを除き、ML判定は本人に畳む）で数える。
 * 状態の判定（teamStatus）では停止基準の除外も本人の票として数え、従来の規則を変えない
 * （担当者の一部だけが一括除外した文献は、残りの担当者を待つ incomplete のまま）。
 * `excludedByStoppingRule` は、人の票が ML の停止基準による未読の一括除外だけの文献で true になる。
 * 分母（`nExpected`）は `assignmentConfig` から名簿（`ref.screening_set` の担当者）が
 * 決まればそれを使い、決まらない場合（未設定のプロジェクト・名簿に無いセットなど）は
 * `reviewerKeys` から得られる「判定実績のある人間」の集合にフォールバックする。
 * AI(`llm:`)は分母には入らないが、conflict の判定には従来どおり参加する
 * （AIの `reviewer_id` は実行バッチごとに変わるため、分母に入れると全行 incomplete になってしまう）。
 */
export function summarizeTeamDecision(
    ref: ReferenceWithStatus,
    reviewerKeys: string[],
    treatMlAsManual: boolean,
    assignmentConfig?: AssignmentConfig | null
): TeamDecisionSummary {
    // reviewerKeys が既にフォールバック込みの実効集合のため、こちらから実効レビュアー集合を作る
    const effectiveReviewers = new Set(reviewerKeys);
    const byReviewer = buildReviewerDecisionMap(ref, effectiveReviewers, treatMlAsManual);

    const roster = assignmentConfig ? getExpectedReviewersForRef(assignmentConfig, ref) : null;
    const expected = (roster && roster.size > 0) ? roster : personsOf(reviewerKeys);
    const nExpected = expected.size;

    const judgedPersons = personsOf([...byReviewer]
        .filter(([, d]) => !isMlAutoDecision(d.client_version))
        .map(([key]) => key));
    let nJudged = 0;
    for (const person of judgedPersons) {
        if (expected.has(person)) nJudged++;
    }
    const nEffective = [...personsOf(byReviewer.keys())].filter(person => expected.has(person)).length;
    const status = teamStatusOf(byReviewer, nEffective, nExpected);

    const humanVotes = [...byReviewer].filter(([key]) => !key.startsWith('llm:')).map(([, d]) => d);
    const excludedByStoppingRule = humanVotes.length > 0
        && humanVotes.every(d => isMlAutoDecision(d.client_version) && d.decision === 'exclude');
    return excludedByStoppingRule
        ? { teamStatus: status, nJudged, nExpected, byReviewer, excludedByStoppingRule }
        : { teamStatus: status, nJudged, nExpected, byReviewer };
}

/** teamStatus の規則（上の表）。nEffective は停止基準の除外も本人の票として数えた人数。 */
function teamStatusOf(byReviewer: Map<string, Decision>, nEffective: number, nExpected: number): TeamStatus {
    if (byReviewer.size === 0) return 'pending';
    // 人間が誰も判定していない（AIだけが判定している場合を含む）
    if (nEffective === 0) return 'pending';
    // nExpected === 0 のときは nEffective も必ず 0 になり、上の分岐で return 済みのため、
    // ここに到達する時点で nExpected > 0 が保証されている（ガード不要）
    if (nEffective < nExpected) return 'incomplete';

    const uniqueDecisions = new Set([...byReviewer.values()].map(d => d.decision));
    if (uniqueDecisions.size > 1) return 'conflict';
    return [...uniqueDecisions][0] as TeamStatus;
}

/**
 * 票のメモ表示用テキスト。LLM判定の note は evidence 等を含む JSON 文字列
 * （TiAb の `LlmDecisionNote` は `reasons: string[]`、フルテキストの
 * `FulltextLlmDecisionNote` は `reason: string`）のため、そのまま出すとJSONが丸見えになる。
 * その場合は人間可読な reason(s) フィールドだけを取り出す。
 * パース失敗時・reason(s) が取り出せない場合は生テキストにフォールバックする。
 *
 * （`features/fulltext/results.ts` から移設。フルテキスト側の挙動（`reason` 単数）は変えていない）
 */
export function voteNoteText(judge: string, note: string | undefined): string {
    if (!note) return '';
    if (judge.startsWith('llm:') && note.trim().startsWith('{')) {
        try {
            const parsed = JSON.parse(note);
            if (typeof parsed.reason === 'string' && parsed.reason.trim()) return parsed.reason;
            if (Array.isArray(parsed.reasons)) {
                const joined = parsed.reasons
                    .filter((r: unknown): r is string => typeof r === 'string' && r.trim().length > 0)
                    .join('; ');
                if (joined) return joined;
            }
        } catch {
            // JSON以外・想定外の形の note はそのまま表示にフォールバックする
        }
    }
    return note;
}

/**
 * 全判定者の理由・メモを1列にまとめる。
 * reviewerKeys の順に `key: [reason] メモ本文` を ' / ' で連結する。
 * reason・メモ本文がどちらも空の判定はスキップする。
 */
export function formatDecisionNotes(byReviewer: Map<string, Decision>, reviewerKeys: string[]): string {
    const parts: string[] = [];
    for (const key of reviewerKeys) {
        const d = byReviewer.get(key);
        if (!d) continue;

        const noteText = voteNoteText(key, d.note);
        let text = '';
        if (d.reason && d.reason.trim()) {
            text += `[${d.reason}] `;
        }
        text += noteText;
        text = text.trim();
        if (!text) continue;

        parts.push(`${key}: ${text}`);
    }
    return parts.join(' / ');
}

/**
 * 全文の結果 CSV の reviewer_notes 列。判定によらず、メモのある判定者を「名前: メモ」で連結する。
 * judges と labels は同じ並び（CSV の判定者列と同じ）で渡す。
 */
export function formatReviewerNotes(
    byReviewer: Map<string, Decision>,
    judges: readonly string[],
    labels: readonly string[]
): string {
    return judges
        .map((judge, i) => ({ label: labels[i], text: voteNoteText(judge, byReviewer.get(judge)?.note).trim() }))
        .filter(({ text }) => text)
        .map(({ label, text }) => `${label}: ${text}`)
        .join(' / ');
}
