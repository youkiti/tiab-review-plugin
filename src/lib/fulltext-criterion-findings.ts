// fulltext-criterion-findings.ts - 全文 AI 判定の「項目ごとの説明」（純粋関数）
//
// プロジェクトの除外理由リスト（PICO / PCC 等）を項目として使い、項目ごとに
// 「本文に何が書いてあるか」を AI に書かせる。文章は 2 つに分ける。
//   - finding:    本文の記述の要約だけ。合う・合わないを書かせないので、Blind 中も見せてよい
//   - assessment: 基準に照らした評価。結論が推測できるので、AI 判定の開示中だけ見せる

import type { ExcludeReasonItem } from './exclude-reasons';
import type { CriterionStatus, FulltextCriterionFinding } from './types';

const STATUSES: readonly CriterionStatus[] = ['met', 'not_met', 'unclear'];

/**
 * 組み入れ・除外を判定していない、下読みだけの結果か。
 * decision が pending の AI 行は説明と引用だけを持つので、組入確率・評価・組入/除外の色分けを出さない
 * （出すと「未判定・組入確率 0%」となり、除外寄りの判定に見える）。
 */
export function isPrereadOnly(decision: { decision: string }): boolean {
    return decision.decision === 'pending';
}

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
                finding: {
                    type: 'string',
                    description: '本文の記述の要約だけ。基準に合うかどうかは書かない。',
                },
                status: { type: 'string', enum: [...STATUSES] },
                assessment: { type: 'string', description: '基準に照らした評価とその理由。' },
            },
            required: ['criterion', 'finding', 'status', 'assessment'],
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
- **finding**: 上記の組み入れ基準のうち、その項目に関係する記述が本文のどこにあり、何と書いてあるかを、${languageName}で1〜3文にまとめる。
  - 本文に書いてあることだけを書く。「基準に合う」「合わない」「組み入れ」「除外」など、判定や評価が分かる言葉は使わない。
  - 関係する記述が見つからないときは、そのことと、確かめた節を書く。
- **status**: 基準を満たすなら met、満たさないなら not_met、本文から決められない、または基準に指定が無いなら unclear
- **assessment**: status の理由を${languageName}で1〜2文。基準のどの点に、本文のどの記述がどう当てはまるか（外れるか）を書く。
- **evidence** の各抜粋には **criterion** を付け、どの項目の根拠かを同じキーで示す。関係する記述がある項目には、抜粋を少なくとも1件付ける（抜粋は全体で最大10件）。`;
}

/** モデルの出力を整える。リストに無い項目・重複・空の説明は捨て、項目の並びにそろえる。 */
export function normalizeCriterionFindings(
    raw: unknown,
    items: readonly ExcludeReasonItem[]
): FulltextCriterionFinding[] {
    if (!Array.isArray(raw)) return [];
    const byKey = new Map<string, FulltextCriterionFinding>();
    for (const value of raw as unknown[]) {
        if (!value || typeof value !== 'object') continue;
        const v = value as Record<string, unknown>;
        const finding = typeof v.finding === 'string' ? v.finding.trim() : '';
        if (typeof v.criterion !== 'string' || !finding || byKey.has(v.criterion)) continue;
        byKey.set(v.criterion, {
            criterion: v.criterion,
            finding,
            status: STATUSES.find(s => s === v.status) ?? 'unclear',
            assessment: typeof v.assessment === 'string' ? v.assessment.trim() : '',
        });
    }
    return criterionItems(items).flatMap(i => byKey.get(i.key) ?? []);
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
