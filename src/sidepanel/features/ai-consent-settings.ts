import { loadAiDataConsent, clearAiDataConsent, isCurrentAiDataConsent } from '../../lib/ai-data-consent';
import { t } from '../../lib/i18n';
import { showToast } from '../ui/feedback';

export function setupAiConsentSettings(): void {
    const item = document.getElementById('ai-consent-settings-item');
    const status = document.getElementById('ai-consent-settings-status');
    const revoke = document.getElementById('ai-consent-revoke-btn') as HTMLButtonElement | null;
    if (!item || !status || !revoke) return;
    item.classList.remove('hidden');
    const render = async () => {
        const record = await loadAiDataConsent().catch(() => null);
        const accepted = isCurrentAiDataConsent(record);
        status.textContent = accepted && record
            ? t('llmExt_aiConsent_settingsAccepted', record.acceptedAt.slice(0, 10))
            : t('llmExt_aiConsent_settingsNone');
        revoke.disabled = !accepted;
    };
    document.addEventListener('tiab-guide', event => {
        if ((event as CustomEvent<string>).detail === 'settings-opened') void render();
    });
    revoke.addEventListener('click', async () => {
        await clearAiDataConsent();
        await render();
        showToast(t('llmExt_aiConsent_revoked'));
    });
    void render();
}
