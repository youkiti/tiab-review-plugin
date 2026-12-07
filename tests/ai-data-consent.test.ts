import test from 'node:test';
import assert from 'node:assert/strict';
import { setPlatform, platform } from '../src/platform';
import type { PlatformAdapter } from '../src/platform/types';
import {
    AI_DATA_CONSENT_STORAGE_KEY, AI_DATA_CONSENT_VERSION,
    loadAiDataConsent, saveAiDataConsent, clearAiDataConsent, isCurrentAiDataConsent,
} from '../src/lib/ai-data-consent';
import type { AiDataConsentRecord } from '../src/lib/ai-data-consent';
import { requiresAiDataConsent, createAiDataConsentGate } from '../src/lib/ai-data-consent-gate';
import type { AiDataConsentGateDeps } from '../src/lib/ai-data-consent-gate';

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

const acceptedAt = '2026-12-07T00:00:00.000Z';
const record = { version: AI_DATA_CONSENT_VERSION, acceptedAt };

function fixture(overrides: Partial<AiDataConsentGateDeps> = {}) {
    let opened = 0;
    let loaded = 0;
    const saved: AiDataConsentRecord[] = [];
    const gate = createAiDataConsentGate({
        loadConsent: async () => { loaded++; return null; },
        saveConsent: async value => { saved.push(value); },
        openDialog: async provider => { assert.equal(provider, 'gemini'); opened++; return true; },
        now: () => acceptedAt,
        ...overrides,
    });
    return { gate, saved, opened: () => opened, loaded: () => loaded };
}

test('未保存なら確認し、現在の版と同意時刻を保存する', async () => {
    const f = fixture();
    assert.equal(await f.gate('gemini'), true);
    assert.equal(f.opened(), 1);
    assert.deepEqual(f.saved, [record]);
});

test('断ったら保存せず false を返す', async () => {
    const f = fixture({ openDialog: async () => false });
    assert.equal(await f.gate('gemini'), false);
    assert.deepEqual(f.saved, []);
});

test('現在の版なら確認を省き、異なる版なら再確認する', async () => {
    const current = fixture({ loadConsent: async () => record });
    assert.equal(await current.gate('gemini'), true);
    assert.equal(current.opened(), 0);
    assert.deepEqual(current.saved, []);
    const old = fixture({ loadConsent: async () => ({ ...record, version: AI_DATA_CONSENT_VERSION - 1 }) });
    assert.equal(await old.gate('gemini'), true);
    assert.equal(old.opened(), 1);
});

test('取り消した後の次の操作で再確認する', async () => {
    setPlatform(createMemoryPlatform());
    let opened = 0;
    const gate = createAiDataConsentGate({
        loadConsent: loadAiDataConsent, saveConsent: saveAiDataConsent,
        openDialog: async () => { opened++; return true; }, now: () => acceptedAt,
    });
    assert.equal(await gate('gemini'), true);
    assert.deepEqual(await loadAiDataConsent(), record);
    assert.equal(await gate('openai'), true);
    assert.equal(opened, 1);
    await clearAiDataConsent();
    assert.equal(await loadAiDataConsent(), null);
    assert.equal(await gate('gemini'), true);
    assert.equal(opened, 2);
});

test('ローカル LLM は保存領域を読まず確認もしない', async () => {
    const f = fixture();
    assert.equal(await f.gate('local_llm'), true);
    assert.equal(f.loaded(), 0);
    assert.equal(f.opened(), 0);
    assert.deepEqual(f.saved, []);
    for (const id of ['gemini', 'openai', 'anthropic', 'openrouter', 'typesafe'] as const) {
        assert.equal(requiresAiDataConsent(id), true);
    }
    assert.equal(requiresAiDataConsent('local_llm'), false);
});

test('並行呼び出しは1回の確認へ合流する', async () => {
    let release!: (accepted: boolean) => void;
    let opened = 0;
    const f = fixture({ openDialog: () => {
        opened++;
        return new Promise<boolean>(resolve => { release = resolve; });
    } });
    const first = f.gate('gemini');
    const second = f.gate('openai');
    assert.equal(first, second);
    await Promise.resolve();
    assert.equal(opened, 1);
    assert.equal(await f.gate('local_llm'), true);
    release(true);
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    assert.deepEqual(f.saved, [record]);
});

test('読み込み失敗時は確認し、保存失敗時も今回の同意は有効にする', async () => {
    const unreadable = fixture({ loadConsent: async () => { throw new Error('読み込みの代役エラー'); } });
    assert.equal(await unreadable.gate('gemini'), true);
    assert.equal(unreadable.opened(), 1);
    const unwritable = fixture({ saveConsent: async () => { throw new Error('保存の代役エラー'); } });
    assert.equal(await unwritable.gate('gemini'), true);
    assert.equal(await unwritable.gate('gemini'), true);
    assert.equal(unwritable.opened(), 2);
});

test('保存領域の壊れた値は null として読む', async () => {
    setPlatform(createMemoryPlatform());
    assert.equal(await loadAiDataConsent(), null);
    for (const value of [null, [], { ...record, version: '1' }, { ...record, acceptedAt: '壊れた時刻' }, { version: 1 }]) {
        await platform().storageSet({ [AI_DATA_CONSENT_STORAGE_KEY]: value });
        assert.equal(await loadAiDataConsent(), null);
    }
    assert.equal(isCurrentAiDataConsent(null), false);
    assert.equal(isCurrentAiDataConsent(record), true);
});
