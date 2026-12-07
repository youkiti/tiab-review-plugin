import { platform } from '../platform';
import type { LlmProviderId } from './llm-provider';

export const AI_DATA_CONSENT_STORAGE_KEY = 'aiDataConsent';
export const AI_DATA_CONSENT_VERSION = 1;

export interface AiDataConsentRecord {
    version: number;
    acceptedAt: string;
}

export async function loadAiDataConsent(): Promise<AiDataConsentRecord | null> {
    const stored = await platform().storageGet([AI_DATA_CONSENT_STORAGE_KEY]);
    const value = stored[AI_DATA_CONSENT_STORAGE_KEY];
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const record = value as Partial<AiDataConsentRecord>;
    if (!Number.isInteger(record.version) || typeof record.acceptedAt !== 'string'
        || !/^\d{4}-\d{2}-\d{2}T/.test(record.acceptedAt) || !Number.isFinite(Date.parse(record.acceptedAt))) return null;
    return { version: record.version as number, acceptedAt: record.acceptedAt };
}

export async function saveAiDataConsent(record: AiDataConsentRecord): Promise<void> {
    await platform().storageSet({ [AI_DATA_CONSENT_STORAGE_KEY]: record });
}

export async function clearAiDataConsent(): Promise<void> {
    await platform().storageRemove(AI_DATA_CONSENT_STORAGE_KEY);
}

export function isCurrentAiDataConsent(record: AiDataConsentRecord | null): boolean {
    return record?.version === AI_DATA_CONSENT_VERSION;
}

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
