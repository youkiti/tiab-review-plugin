// fulltext-criterion-findings.ts - 全文 AI 判定の「項目ごとの説明」（純粋関数）
//
// プロジェクトの除外理由リスト（PICO / PCC 等）を項目として使い、項目ごとに
// 「本文に何が書いてあるか」を AI に書かせる。文章は 2 つに分ける。
//   - finding:    本文の記述の要約だけ。合う・合わないを書かせないので、Blind 中も見せてよい
//   - assessment: 基準に照らした評価。結論が推測できるので、AI 判定の開示中だけ見せる

import type { ExcludeReasonItem } from './exclude-reasons';
import type { CriterionStatus, FulltextCriterionFinding } from './types';

const STATUSES: readonly CriterionStatus[] = ['met', 'not_met', 'unclear'];

/** 説明の対象にする項目。末尾（どれにも当たらないときの受け皿）と「重複」は基準ではないので除く。 */
export function criterionItems(items: readonly ExcludeReasonItem[]): ExcludeReasonItem[] {
    return items.slice(0, -1).filter(item => item.key !== 'duplicate');
}

/** 除外理由のラベルから「不適合」「Ineligible」を外し、基準の項目名にする。 */
export function criterionLabel(
    key: string,
    items: readonly ExcludeReasonItem[],
    language: 'ja' | 'en' = 'ja'
): string {
    const item = items.find(i => i.key === key);
    if (!item) return key;
    const source = language === 'en' ? item.labelEn.trim() || item.label : item.label;
    const name = source.replace(/\s*不適合$/, '').replace(/^Ineligible\s+/i, '').trim() || source;
    return name.charAt(0).toUpperCase() + name.slice(1);
}

/** 応答スキーマに足す criterion_findings。 */
export function criterionFindingsSchema(items: readonly ExcludeReasonItem[]) {
    return {
        type: 'array',
        description: '組み入れ基準の項目ごとの説明。指定された全項目を1件ずつ返す。',
        items: {
            type: 'object',
            properties: {
                criterion: { type: 'string', enum: criterionItems(items).map(i => i.key) },
                requirements: {
                    type: 'array',
                    description: '基準がこの項目に求める要素を1つずつ。全要素を返す。',
                    items: {
                        type: 'object',
                        properties: {
                            requirement: { type: 'string', description: '基準が求める要素（短い語句）' },
                            location: { type: 'string', description: '直接の記述があるページと節。無ければ空文字。' },
                            found: { type: 'boolean', description: '直接の記述が本文にあれば true。推測しかできなければ false。' },
                        },
                        required: ['requirement', 'location', 'found'],
                    },
                },
                finding: {
                    type: 'string',
                    description: '本文の記述の要約だけ。基準に合うかどうかは書かない。',
                },
                status: { type: 'string', enum: [...STATUSES] },
                assessment: { type: 'string', description: '基準に照らした評価とその理由。' },
            },
            required: ['criterion', 'requirements', 'finding', 'status', 'assessment'],
        },
    };
}

/** プロンプトの末尾に足す指示。 */
export function criterionFindingsPrompt(items: readonly ExcludeReasonItem[], languageName: string): string {
    const list = criterionItems(items).map(i => `${i.key}（${criterionLabel(i.key, items)}）`).join(' / ');
    return `

## 項目ごとの説明

判定とは別に、次の項目を1つずつ、すべて **criterion_findings** に書いてください: ${list}
人のレビュアーが、自分で判定する前の下読みに使います。

- **criterion**: 項目の英数字キー（括弧の前）
- **requirements**: 上記の組み入れ基準がその項目に求める要素を、1つずつに分けてすべて挙げる（例: 「Xを引き出し、共有し、作り直す介入」なら3つ）。どれか1つを満たせばよいものは、まとめて1つにする。基準に指定が無ければ空の配列にする。
  - **found**: その要素を直接述べた記述が本文にあるときだけ true。似た話題、一般論、著者の所属、介入の名前からの推測しかできないときは false にする。迷ったら false にする。
  - **location**: その記述があるページと節。false のときは空文字にする。
- **finding**: 上記の組み入れ基準のうち、その項目に関係する記述が本文のどこにあり、何と書いてあるかを、${languageName}で1〜3文にまとめる。
  - 本文に書いてあることだけを書く。「基準に合う」「合わない」「組み入れ」「除外」など、判定や評価が分かる言葉は使わない。
  - 基準の文や用語を、論文の記述であるかのように書かない。論文に書かれていない年齢、場所、査読の有無なども補わない。
  - found が false の要素は、「〜についての記述は見つからない」と、要素の名前を挙げて言い切る。「示唆される」「含まれると考えられる」などとぼかさない。
- **status**: すべての要素の found が true で、基準を満たすなら met。基準に反する記述が本文にあるなら not_met。found が false の要素が残る、または基準に指定が無いなら unclear
- **assessment**: status の理由を${languageName}で1〜2文。基準のどの点に、本文のどの記述がどう当てはまるか（外れるか）を書く。根拠の無い要素があれば、どの要素に根拠が無いかを最初に書く。
- **decision** と **reason** も、この結果に合わせる。found が false の要素が残る項目があれば、include にせず maybe か exclude にし、reason にどの要素の根拠が無いかを書く。
- **evidence** の各抜粋には **criterion** を付け、どの項目の根拠かを同じキーで示す。関係する記述がある項目には、抜粋を少なくとも1件付ける（抜粋は全体で最大10件）。`;
}

/**
 * モデルの出力を整える。リストに無い項目・重複・空の説明は捨て、項目の並びにそろえる。
 * 根拠の無い要素が残る項目、要素が返っていない項目、引用が 1 件も無い項目は、モデルが met と答えても unclear に下げる。
 * @param quoted 引用が結びついた項目のキー。引用の打ち切りなどで分からないときは null
 */
export function normalizeCriterionFindings(
    raw: unknown,
    items: readonly ExcludeReasonItem[],
    quoted: ReadonlySet<string> | null = null
): FulltextCriterionFinding[] {
    if (!Array.isArray(raw)) return [];
    const byKey = new Map<string, FulltextCriterionFinding>();
    for (const value of raw as unknown[]) {
        if (!value || typeof value !== 'object') continue;
        const v = value as Record<string, unknown>;
        const finding = typeof v.finding === 'string' ? v.finding.trim() : '';
        if (typeof v.criterion !== 'string' || !finding || byKey.has(v.criterion)) continue;
        const missing = missingRequirements(v.requirements);
        const supported = Array.isArray(v.requirements) && v.requirements.length > 0 && missing.length === 0;
        const noQuote = quoted !== null && !quoted.has(v.criterion);
        const status = STATUSES.find(s => s === v.status) ?? 'unclear';
        byKey.set(v.criterion, {
            criterion: v.criterion,
            ...(missing.length > 0 ? { missing } : {}),
            ...(noQuote ? { no_quote: true } : {}),
            finding,
            status: status === 'met' && (!supported || noQuote) ? 'unclear' : status,
            assessment: typeof v.assessment === 'string' ? v.assessment.trim() : '',
        });
    }
    return criterionItems(items).flatMap(i => byKey.get(i.key) ?? []);
}

/** 根拠となる記述が見つからなかった要素の名前。found が true と明示されていないものは、無いとみなす。 */
function missingRequirements(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    return (raw as unknown[]).flatMap(value => {
        const r = (value ?? {}) as Record<string, unknown>;
        const name = typeof r.requirement === 'string' ? r.requirement.trim() : '';
        return name && r.found !== true ? [name] : [];
    });
}

/** 根拠を項目ごとにまとめる。説明の無い項目の根拠と、項目の無い根拠は rest に入れる。 */
export function groupByCriterion<T extends { criterion?: string }>(
    findings: readonly FulltextCriterionFinding[],
    items: readonly T[]
): { groups: { finding: FulltextCriterionFinding; items: T[] }[]; rest: T[] } {
    const keys = new Set(findings.map(f => f.criterion));
    return {
        groups: findings.map(finding => ({ finding, items: items.filter(i => i.criterion === finding.criterion) })),
        rest: items.filter(i => !i.criterion || !keys.has(i.criterion)),
    };
}
