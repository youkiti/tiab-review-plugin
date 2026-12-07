import test from 'node:test';
import assert from 'node:assert/strict';
import { setPlatform, platform } from '../src/platform';
import type { PlatformAdapter } from '../src/platform/types';
import {
    SIGN_IN_DATA_CONSENT_STORAGE_KEY, SIGN_IN_DATA_CONSENT_VERSION,
    loadSignInDataConsent, saveSignInDataConsent, clearSignInDataConsent, isCurrentSignInDataConsent,
} from '../src/lib/sign-in-data-consent';

function createMemoryPlatform(): PlatformAdapter {
    // 保存領域の代役はテストごとに独立させる。
    const store = new Map<string, unknown>();
    return {
        getAuthToken: async () => 'test-token',
        forceReauth: async () => 'test-token',
        clearAuth: async () => {},
        storageGet: async (keys: string[]) => {
            const result: Record<string, unknown> = {};
            keys.forEach((key) => {
                if (store.has(key)) result[key] = store.get(key);
            });
            return result;
        },
        storageSet: async (items: Record<string, unknown>) => {
            Object.entries(items).forEach(([key, value]) => store.set(key, value));
        },
        storageRemove: async (keys: string | string[]) => {
            (Array.isArray(keys) ? keys : [keys]).forEach((key) => store.delete(key));
        },
        storageClear: async () => { store.clear(); },
        onMessage: () => {},
        emitMessage: () => {},
        getMessage: (key: string) => key,
        openExternal: () => {},
        getVersionString: () => 'test',
        capabilities: { llm: true, ml: true, fulltext: true, importExport: true, createProject: true },
    };
}

const record = { version: SIGN_IN_DATA_CONSENT_VERSION, acceptedAt: '2026-12-07T00:00:00.000Z' };

test('サインインの同意を保存・読込・削除する', async () => {
    setPlatform(createMemoryPlatform());
    assert.equal(await loadSignInDataConsent(), null);
    await saveSignInDataConsent(record);
    assert.deepEqual(await loadSignInDataConsent(), record);
    assert.equal(isCurrentSignInDataConsent(await loadSignInDataConsent()), true);
    await clearSignInDataConsent();
    assert.equal(await loadSignInDataConsent(), null);
});

test('未保存・版の不一致は現在の同意として扱わない', () => {
    assert.equal(isCurrentSignInDataConsent(null), false);
    assert.equal(isCurrentSignInDataConsent({ ...record, version: SIGN_IN_DATA_CONSENT_VERSION - 1 }), false);
    assert.equal(isCurrentSignInDataConsent(record), true);
});

test('壊れた記録は null として読む', async () => {
    setPlatform(createMemoryPlatform());
    for (const value of [null, [], { ...record, version: '1' }, { ...record, acceptedAt: '' }, { version: 1 }]) {
        await platform().storageSet({ [SIGN_IN_DATA_CONSENT_STORAGE_KEY]: value });
        assert.equal(await loadSignInDataConsent(), null);
    }
});
