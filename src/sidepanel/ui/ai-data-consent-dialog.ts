import type { LlmProviderId } from '../../lib/llm-provider';
import { loadAiDataConsent, saveAiDataConsent } from '../../lib/ai-data-consent';
import { createAiDataConsentGate } from '../../lib/ai-data-consent-gate';
import { t } from '../../lib/i18n';
import { providerNames } from '../features/llm/providers';

export function openAiDataConsentDialog(doc: Document, providerId: LlmProviderId): Promise<boolean> {
    return new Promise(resolve => {
        const previous = doc.activeElement as HTMLElement | null;
        const overlay = doc.createElement('div');
        overlay.id = 'ai-data-consent';
        overlay.className = 'consent-overlay';
        const panel = doc.createElement('div');
        panel.className = 'consent-panel';
        panel.tabIndex = -1;
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-labelledby', 'ai-data-consent-title');
        panel.setAttribute('aria-describedby', 'ai-data-consent-body');
        const title = doc.createElement('h2');
        title.id = 'ai-data-consent-title';
        title.textContent = t('llmExt_aiConsent_title');
        const body = doc.createElement('div');
        body.id = 'ai-data-consent-body';
        const paragraph = (key: string, substitutions?: string) => {
            const p = doc.createElement('p');
            p.textContent = t(key, substitutions);
            body.append(p);
        };
        paragraph('llmExt_aiConsent_intro', providerNames[providerId]);
        const list = doc.createElement('ul');
        for (const key of ['itemReferences', 'itemCriteria', 'itemFulltext', 'itemConsult']) {
            const item = doc.createElement('li');
            item.textContent = t(`llmExt_aiConsent_${key}`);
            list.append(item);
        }
        body.append(list);
        for (const key of ['providerTerms', 'geminiFree', 'record']) paragraph(`llmExt_aiConsent_${key}`);
        const link = doc.createElement('a');
        link.href = 'https://youkiti.github.io/tiab-review-plugin/privacy-policy.html';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = t('llmExt_aiConsent_privacyLink');
        body.append(link);
        paragraph('llmExt_aiConsent_reviewLater');
        const actions = doc.createElement('div');
        actions.className = 'consent-actions';
        const accept = doc.createElement('button');
        accept.id = 'ai-data-consent-accept';
        accept.type = 'button';
        accept.className = 'btn btn-primary';
        accept.textContent = t('llmExt_aiConsent_accept');
        const cancel = doc.createElement('button');
        cancel.id = 'ai-data-consent-cancel';
        cancel.type = 'button';
        cancel.className = 'btn btn-outline';
        cancel.textContent = t('llmExt_aiConsent_cancel');
        const close = (accepted: boolean) => {
            doc.removeEventListener('keydown', onKeydown, true);
            overlay.remove();
            previous?.focus();
            resolve(accepted);
        };
        const onKeydown = (event: KeyboardEvent) => {
            event.stopPropagation();
            if (event.key === 'Escape') {
                event.preventDefault();
                close(false);
            } else if (event.key === 'Tab') {
                const focusable = [link, accept, cancel];
                const index = focusable.indexOf(doc.activeElement as HTMLAnchorElement | HTMLButtonElement);
                const next = event.shiftKey
                    ? (index <= 0 ? focusable.length - 1 : index - 1)
                    : (index + 1) % focusable.length;
                event.preventDefault();
                focusable[next].focus();
            }
        };
        accept.addEventListener('click', () => close(true));
        cancel.addEventListener('click', () => close(false));
        actions.append(accept, cancel);
        panel.append(title, body, actions);
        overlay.append(panel);
        doc.body.append(overlay);
        doc.addEventListener('keydown', onKeydown, true);
        panel.focus();
    });
}

export function createAiDataConsentGateForSidepanel(doc: Document) {
    return createAiDataConsentGate({
        loadConsent: loadAiDataConsent,
        saveConsent: saveAiDataConsent,
        openDialog: providerId => openAiDataConsentDialog(doc, providerId),
    });
}

let gate: ReturnType<typeof createAiDataConsentGateForSidepanel> | undefined;

export function ensureAiDataConsent(providerId: LlmProviderId): Promise<boolean> {
    gate ??= createAiDataConsentGateForSidepanel(document);
    return gate(providerId);
}
