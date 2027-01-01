// criterion-findings-view.ts - 全文 AI 判定の説明と根拠を、項目（P・I・C など）ごとの枠にまとめて描く。
// Blind 中は本文の記述の要約（finding）だけを出し、基準に合うかの評価は開示中だけ出す。

import { t } from '../lib/i18n';
import { criterionLabel, groupByCriterion } from '../lib/fulltext-criterion-findings';
import type { FulltextCriterionFinding } from '../lib/types';
import { session, type HighlightListItem } from './session';

export function criterionName(key: string, findings: readonly FulltextCriterionFinding[] = []): string {
    return findings.find(f => f.criterion === key)?.label || criterionLabel(key, session.excludeReasonItems, t('guide_language') === 'en' ? 'en' : 'ja');
}

function statusLabel(status: FulltextCriterionFinding['status']): string {
    switch (status) {
        case 'met': return t('ftPage_findingMet');
        case 'not_met': return t('ftPage_findingNotMet');
        default: return t('ftPage_findingUnclear');
    }
}

function appendDiv(parent: HTMLElement, className: string, text: string): HTMLElement {
    const div = document.createElement('div');
    div.className = className;
    div.textContent = text;
    parent.appendChild(div);
    return div;
}

/**
 * 項目ごとに「項目名 → 説明 → 根拠の引用」の枠を list へ足す。
 * どの項目にも結びつかない根拠は、最後の「その他の根拠」の枠に入れる。
 */
export function renderCriterionGroups(
    list: HTMLElement,
    findings: readonly FulltextCriterionFinding[],
    items: readonly HighlightListItem[],
    createCard: (item: HighlightListItem) => HTMLElement
): void {
    // 評価は組み入れ・除外の結論を推測させる。色分けを Blind 中も見せる設定（full）でも、開示中だけ DOM に入れる
    const showAssessment = session.aiReveal;
    appendDiv(list, 'ft-annotation-notice', t('ftPage_findingsCaution'));
    const { groups, rest } = groupByCriterion(findings, items);
    for (const { finding, items: own } of groups) {
        const section = document.createElement('section');
        section.className = 'ft-finding';
        appendDiv(section, 'ft-finding-head', criterionName(finding.criterion, findings));
        appendDiv(section, 'ft-finding-text', finding.finding);
        // 「AI が見つけられなかった」という本文側の事実なので、Blind 中も出す
        for (const element of finding.elements ?? []) {
            if (element.state === 'quoted') appendDiv(section, 'ft-finding-text', t('ftPage_findingQuoted', [element.name]));
            else appendDiv(section, 'ft-finding-missing', t(
                element.state === 'missing' ? 'ftPage_findingMissing' : 'ftPage_findingUnverified', [element.name]));
        }
        if (finding.no_quote) appendDiv(section, 'ft-finding-missing', t('ftPage_findingNoQuote'));
        if (showAssessment) {
            appendDiv(section, 'ft-finding-assessment',
                [statusLabel(finding.status), finding.assessment].filter(Boolean).join(': '));
        }
        section.append(...own.map(createCard));
        list.appendChild(section);
    }
    if (rest.length > 0) {
        const section = document.createElement('section');
        section.className = 'ft-finding';
        appendDiv(section, 'ft-finding-head', t('ftPage_findingsOther'));
        section.append(...rest.map(createCard));
        list.appendChild(section);
    }
}
