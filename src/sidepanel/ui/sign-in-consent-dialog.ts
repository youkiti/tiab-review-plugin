import { SIGN_IN_DATA_CONSENT_VERSION, saveSignInDataConsent } from '../../lib/sign-in-data-consent';
import { t } from '../../lib/i18n';

export function openSignInConsentDialog(doc: Document): Promise<boolean> {
    return new Promise(resolve => {
        const previous = doc.activeElement as HTMLElement | null;
        const overlay = doc.createElement('div');
        overlay.id = 'sign-in-consent';
        overlay.className = 'consent-overlay';
        const panel = doc.createElement('div');
        panel.className = 'consent-panel';
        panel.tabIndex = -1;
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-labelledby', 'sign-in-consent-title');
        panel.setAttribute('aria-describedby', 'sign-in-consent-body');
        const title = doc.createElement('h2');
        title.id = 'sign-in-consent-title';
        title.textContent = t('signInConsent_title');
        const body = doc.createElement('p');
        body.id = 'sign-in-consent-body';
        body.textContent = t('signInConsent_body');
        const link = doc.createElement('a');
        link.href = 'https://youkiti.github.io/tiab-review-plugin/privacy-policy.html';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = t('signInConsent_privacyLink');
        const error = doc.createElement('p');
        error.setAttribute('role', 'alert');
        const actions = doc.createElement('div');
        actions.className = 'consent-actions';
        const accept = doc.createElement('button');
        accept.id = 'sign-in-consent-accept';
        accept.type = 'button';
        accept.className = 'btn btn-primary';
        accept.textContent = t('signInConsent_accept');
        const logout = doc.createElement('button');
        logout.id = 'sign-in-consent-logout';
        logout.type = 'button';
        logout.className = 'btn btn-outline';
        logout.textContent = t('auth_logout');
        const close = (accepted: boolean) => {
            doc.removeEventListener('keydown', onKeydown, true);
            overlay.remove();
            previous?.focus();
            resolve(accepted);
        };
        const onKeydown = (event: KeyboardEvent) => {
            event.stopPropagation();
            if (event.key === 'Escape') event.preventDefault();
            if (event.key !== 'Tab') return;
            const focusable = [link, accept, logout].filter(node => !('disabled' in node && node.disabled));
            const index = focusable.indexOf(doc.activeElement as HTMLAnchorElement | HTMLButtonElement);
            event.preventDefault();
            focusable[event.shiftKey ? (index <= 0 ? focusable.length - 1 : index - 1) : (index + 1) % focusable.length].focus();
        };
        accept.addEventListener('click', async () => {
            accept.disabled = true;
            logout.disabled = true;
            try {
                await saveSignInDataConsent({ version: SIGN_IN_DATA_CONSENT_VERSION, acceptedAt: new Date().toISOString() });
                close(true);
            } catch {
                error.textContent = t('signInConsent_saveFailed');
                accept.disabled = false;
                logout.disabled = false;
                accept.focus();
            }
        });
        logout.addEventListener('click', () => close(false));
        actions.append(accept, logout);
        panel.append(title, body, link, error, actions);
        overlay.append(panel);
        doc.body.append(overlay);
        doc.addEventListener('keydown', onKeydown, true);
        panel.focus();
    });
}
