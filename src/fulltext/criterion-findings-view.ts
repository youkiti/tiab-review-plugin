// criterion-findings-view.ts - 全文 AI 判定の「項目ごとの説明」を根拠一覧の上に描く。
// Blind 中は本文の記述の要約（finding）だけを出し、基準に合うかの評価は開示中だけ出す。

import { t } from '../lib/i18n';
import { criterionLabel } from '../lib/fulltext-criterion-findings';
import type { FulltextCriterionFinding } from '../lib/types';
import { session, effectiveEvidenceLevel, type HighlightListItem } from './session';

export function criterionName(key: string): string {
    return criterionLabel(key, session.excludeReasonItems, t('guide_language') === 'en' ? 'en' : 'ja');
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
 * @param items 描画済みの根拠。項目が同じものへのページのボタンを付ける
 * @param jumpTo 根拠への移動。PDF 上で移動できない表示のときは null
 */
export function renderCriterionFindings(
    findings: readonly FulltextCriterionFinding[],
    items: readonly HighlightListItem[],
    jumpTo: ((item: HighlightListItem) => void) | null
): HTMLElement {
    const section = document.createElement('section');
    section.className = 'ft-findings';
    // 評価は組み入れ・除外の結論を推測させるので、色分けと同じ条件（full）でだけ DOM に入れる
    const showAssessment = effectiveEvidenceLevel() === 'full';
    appendDiv(section, 'ft-findings-title', t('ftPage_findingsTitle'));
    for (const f of findings) {
        const row = document.createElement('div');
        row.className = 'ft-finding';
        const head = appendDiv(row, 'ft-finding-head', criterionName(f.criterion));
        for (const item of items.filter(i => i.criterion === f.criterion)) {
            const page = document.createElement(jumpTo ? 'button' : 'span');
            page.className = 'ft-finding-page';
            page.textContent = `p.${item.page}`;
            if (jumpTo) page.addEventListener('click', () => jumpTo(item));
            head.appendChild(page);
        }
        appendDiv(row, 'ft-finding-text', f.finding);
        if (showAssessment) {
            appendDiv(row, 'ft-finding-assessment', [statusLabel(f.status), f.assessment].filter(Boolean).join(': '));
        }
        section.appendChild(row);
    }
    return section;
}
