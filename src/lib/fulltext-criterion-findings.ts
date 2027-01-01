// fulltext-criterion-findings.ts - 全文 AI 判定の「項目ごとの説明」（純粋関数）
//
// プロジェクトの除外理由リスト（PICO / PCC 等）を項目として使い、項目ごとに
// 「本文に何が書いてあるか」を AI に書かせる。文章は 2 つに分ける。
//   - finding:    本文の記述の要約だけ。合う・合わないを書かせないので、Blind 中も見せてよい
//   - assessment: 基準に照らした評価。結論が推測できるので、AI 判定の開示中だけ見せる

import type { ExcludeReasonItem } from './exclude-reasons';
import type { CriterionElement, CriterionStatus, FulltextCriterionFinding } from './types';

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

/** 項目のキー → 基準がその項目に求める要素の名前。分け方は AI に任せず、人が確かめた一覧を渡す。 */
export type CriterionElements = Readonly<Record<string, readonly string[]>>;

/** 要素に「項目のキー.番号」の id を振る。対象の項目だけを、項目の並びで返す。 */
export function elementList(
    items: readonly ExcludeReasonItem[],
    elements: CriterionElements
): { id: string; criterion: string; name: string }[] {
    return criterionItems(items).flatMap(i =>
        (elements[i.key] ?? []).map((name, n) => ({ id: `${i.key}.${n + 1}`, criterion: i.key, name })));
}

/** 応答スキーマに足す criterion_findings。 */
export function criterionFindingsSchema(items: readonly ExcludeReasonItem[], elements: CriterionElements = {}) {
    const ids = elementList(items, elements).map(e => e.id);
    return {
        type: 'array',
        description: '組み入れ基準の項目ごとの説明。指定された全項目を1件ずつ返す。',
        items: {
            type: 'object',
            properties: {
                criterion: { type: 'string', enum: criterionItems(items).map(i => i.key) },
                ...(ids.length > 0 ? {
                    elements: {
                        type: 'array',
                        description: 'この項目に指定された要素を、1つも省かずに返す。指定が無い項目は空の配列。',
                        items: {
                            type: 'object',
                            properties: {
                                element: { type: 'string', enum: ids },
                                note: { type: 'string', description: '本文のどの記述がその要素を直接述べているか。無ければ、確かめた節。' },
                                found: { type: 'boolean', description: '直接の記述が本文にあれば true。推測しかできなければ false。' },
                            },
                            required: ['element', 'note', 'found'],
                        },
                    },
                } : {}),
                finding: {
                    type: 'string',
                    description: '本文の記述の要約だけ。基準に合うかどうかは書かない。',
                },
                status: { type: 'string', enum: [...STATUSES] },
                assessment: { type: 'string', description: '基準に照らした評価とその理由。' },
            },
            required: ['criterion', ...(ids.length > 0 ? ['elements'] : []), 'finding', 'status', 'assessment'],
        },
    };
}

/** プロンプトの末尾に足す指示。 */
export function criterionFindingsPrompt(
    items: readonly ExcludeReasonItem[],
    languageName: string,
    elements: CriterionElements = {}
): string {
    const list = criterionItems(items).map(i => `${i.key}（${criterionLabel(i.key, items)}）`).join(' / ');
    const parts = elementList(items, elements);
    return `

## 項目ごとの説明

判定とは別に、次の項目を1つずつ、すべて **criterion_findings** に書いてください: ${list}
人のレビュアーが、自分で判定する前の下読みに使います。

- **criterion**: 項目の英数字キー（括弧の前）${parts.length > 0 ? elementsPrompt(parts) : ''}
- **finding**: 上記の組み入れ基準のうち、その項目に関係する記述が本文のどこにあり、何と書いてあるかを、${languageName}で1〜3文にまとめる。
  - 本文に書いてあることだけを書く。「基準に合う」「合わない」「組み入れ」「除外」など、判定や評価が分かる言葉は使わない。
  - 基準の文や用語を、論文の記述であるかのように書かない。論文に書かれていない年齢、場所、査読の有無なども補わない。
  - 基準が求めているのに本文に直接の記述が無い点は、「〜についての記述は見つからない」と、名前を挙げて言い切る。「示唆される」「含まれると考えられる」などとぼかさない。
- **status**: 本文の直接の記述で基準を満たすと示せるなら met、基準に反する記述が本文にあるなら not_met、直接の記述が足りない、または基準に指定が無いなら unclear
- **assessment**: status の理由を${languageName}で1〜2文。根拠の無い点があれば、それを最初に書く。基準に指定が無い項目は「基準に指定なし」とだけ書く。
- **include_probability** と **reason** には、根拠の無い点も反映する。根拠の無い点が残るのに「基準をすべて満たす」と書かない。
- **evidence** の各抜粋には **criterion** を付け、どの項目の根拠かを同じキーで示す。関係する記述がある項目には、抜粋を少なくとも1件付ける（抜粋は全体で最大${parts.length > 0 ? 15 : 10}件）。`;
}

function elementsPrompt(parts: readonly { id: string; name: string }[]): string {
    return `
- **elements**: 基準を次の要素に分けてある。1つずつ別々に確かめ、すべて返す: ${parts.map(e => `${e.id}（${e.name}）`).join(' / ')}
  - **found**: その要素そのものを、その論文の介入や対象について直接述べた記述が本文にあるときだけ true。ほかの要素に根拠があることは理由にならない。似た話題、一般論、ほかの研究の紹介、介入の名前からの推測しかできないときは false。迷ったら false。
  - **note**: true なら、どのページのどの記述か。false なら、確かめた節。
  - true にした要素には、その要素を直接述べた抜粋を **evidence** に入れ、**element** に同じ id を付ける。1つの抜粋に付けられる id は1つだけ。抜粋を示せない要素は false にする。`;
}

/** 要素ごとの根拠の有無を決めるための、引用の側の情報。 */
export interface QuotedKeys {
    criteria: ReadonlySet<string>;
    elements: ReadonlySet<string>;
}

/**
 * モデルの出力を整える。リストに無い項目・重複・空の説明は捨て、項目の並びにそろえる。
 * 根拠を示せない要素が残る項目と、引用が 1 件も無い項目は、モデルが met と答えても unclear に下げる。
 * @param elements 項目ごとに確かめさせた要素。返ってこなかった要素は、根拠が無いとみなす
 * @param quoted 引用が結びついた項目と要素。引用の打ち切りなどで分からないときは null
 */
export function normalizeCriterionFindings(
    raw: unknown,
    items: readonly ExcludeReasonItem[],
    elements: CriterionElements = {},
    quoted: QuotedKeys | null = null
): FulltextCriterionFinding[] {
    if (!Array.isArray(raw)) return [];
    const list = elementList(items, elements);
    const answers = elementAnswers(raw);
    const byKey = new Map<string, FulltextCriterionFinding>();
    for (const value of raw as unknown[]) {
        if (!value || typeof value !== 'object') continue;
        const v = value as Record<string, unknown>;
        const finding = typeof v.finding === 'string' ? v.finding.trim() : '';
        if (typeof v.criterion !== 'string' || !finding || byKey.has(v.criterion)) continue;
        const parts = list.filter(e => e.criterion === v.criterion).map((e): CriterionElement => {
            const answer = answers.get(e.id);
            const state = !answer?.found ? 'missing'
                : quoted === null ? 'unverified'
                    : quoted.elements.has(e.id) ? 'quoted' : 'missing';
            return { id: e.id, name: e.name, state, ...(answer?.note ? { note: answer.note } : {}) };
        });
        const noQuote = quoted !== null && !quoted.criteria.has(v.criterion);
        const status = STATUSES.find(s => s === v.status) ?? 'unclear';
        byKey.set(v.criterion, {
            criterion: v.criterion,
            ...(parts.length > 0 ? { elements: parts } : {}),
            ...(noQuote ? { no_quote: true } : {}),
            finding,
            status: status === 'met' && (noQuote || parts.some(e => e.state !== 'quoted')) ? 'unclear' : status,
            assessment: typeof v.assessment === 'string' ? v.assessment.trim() : '',
        });
    }
    return criterionItems(items).flatMap(i => byKey.get(i.key) ?? []);
}

/** 要素の id ごとの答え。別の項目の中に返ってきた要素も拾う。 */
function elementAnswers(raw: readonly unknown[]): Map<string, { found: boolean; note: string }> {
    const answers = new Map<string, { found: boolean; note: string }>();
    for (const value of raw) {
        const list = (value as { elements?: unknown } | null)?.elements;
        if (!Array.isArray(list)) continue;
        for (const entry of list as unknown[]) {
            const e = (entry ?? {}) as Record<string, unknown>;
            if (typeof e.element !== 'string' || answers.has(e.element)) continue;
            answers.set(e.element, { found: e.found === true, note: typeof e.note === 'string' ? e.note.trim() : '' });
        }
    }
    return answers;
}

/**
 * 引用が本文にあるかを確かめ、1 件も一致しない要素を「照合できず」にする。
 * @param matches 引用が本文にあるか。文字の無い PDF では null を渡し、すべて「照合できず」にする
 */
export function verifyElementQuotes(
    findings: readonly FulltextCriterionFinding[],
    evidence: readonly { quote: string; element?: string }[],
    matches: ((quote: string) => boolean) | null
): FulltextCriterionFinding[] {
    return findings.map(f => {
        if (!f.elements) return f;
        const elements = f.elements.map(e => e.state === 'quoted'
            && !(matches && evidence.some(ev => ev.element === e.id && matches(ev.quote)))
            ? { ...e, state: 'unverified' as const } : e);
        const open = elements.some(e => e.state !== 'quoted');
        return { ...f, elements, status: f.status === 'met' && open ? 'unclear' : f.status };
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
