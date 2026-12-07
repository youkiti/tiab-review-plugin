import { platform } from '../platform';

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
