import { platform } from '../platform';

export const SIGN_IN_DATA_CONSENT_STORAGE_KEY = 'signInDataConsent';
export const SIGN_IN_DATA_CONSENT_VERSION = 1;

export interface SignInDataConsentRecord {
    version: number;
    acceptedAt: string;
}

export async function loadSignInDataConsent(): Promise<SignInDataConsentRecord | null> {
    const stored = await platform().storageGet([SIGN_IN_DATA_CONSENT_STORAGE_KEY]);
    const value = stored[SIGN_IN_DATA_CONSENT_STORAGE_KEY];
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const record = value as Partial<SignInDataConsentRecord>;
    if (!Number.isInteger(record.version) || typeof record.acceptedAt !== 'string'
        || !/^\d{4}-\d{2}-\d{2}T/.test(record.acceptedAt) || !Number.isFinite(Date.parse(record.acceptedAt))) return null;
    return { version: record.version as number, acceptedAt: record.acceptedAt };
}

export async function saveSignInDataConsent(record: SignInDataConsentRecord): Promise<void> {
    await platform().storageSet({ [SIGN_IN_DATA_CONSENT_STORAGE_KEY]: record });
}

export async function clearSignInDataConsent(): Promise<void> {
    await platform().storageRemove(SIGN_IN_DATA_CONSENT_STORAGE_KEY);
}

export function isCurrentSignInDataConsent(record: SignInDataConsentRecord | null): boolean {
    return record?.version === SIGN_IN_DATA_CONSENT_VERSION;
}

