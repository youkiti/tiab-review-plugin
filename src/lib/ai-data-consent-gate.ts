import type { LlmProviderId } from './llm-provider';
import { AI_DATA_CONSENT_VERSION, isCurrentAiDataConsent } from './ai-data-consent';
import type { AiDataConsentRecord } from './ai-data-consent';

export function requiresAiDataConsent(providerId: LlmProviderId): boolean {
    return providerId !== 'local_llm';
}

export type EnsureAiDataConsent = (providerId: LlmProviderId) => Promise<boolean>;

export interface AiDataConsentGateDeps {
    loadConsent: () => Promise<AiDataConsentRecord | null>;
    saveConsent: (record: AiDataConsentRecord) => Promise<void>;
    openDialog: (providerId: LlmProviderId) => Promise<boolean>;
    now?: () => string;
}

export function createAiDataConsentGate(deps: AiDataConsentGateDeps): EnsureAiDataConsent {
    let pending: Promise<boolean> | null = null;
    const check = async (provider: LlmProviderId): Promise<boolean> => {
        let record: AiDataConsentRecord | null = null;
        try {
            record = await deps.loadConsent();
        } catch (error) {
            // 読めないときは未同意として扱う（確認を飛ばす方向へは倒さない）
            console.warn('[consent] 同意の記録の読み込みに失敗:', error);
        }
        if (isCurrentAiDataConsent(record)) return true;
        if (!(await deps.openDialog(provider))) return false;
        const acceptedAt = (deps.now ?? (() => new Date().toISOString()))();
        try {
            await deps.saveConsent({ version: AI_DATA_CONSENT_VERSION, acceptedAt });
        } catch (error) {
            // 今回の操作は同意に基づいて続ける。記録できなかったので次回また確認する
            console.warn('[consent] 同意の記録の保存に失敗:', error);
        }
        return true;
    };
    return (provider) => {
        if (!requiresAiDataConsent(provider)) return Promise.resolve(true);
        if (pending === null) {
            pending = check(provider).finally(() => { pending = null; });
        }
        return pending;
    };
}
