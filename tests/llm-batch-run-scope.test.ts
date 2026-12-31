import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Decision, ReferenceWithStatus } from '../src/lib/types';
import { mergeRunDecisions } from '../src/lib/llm-batch-target';
import { getDecisionsByReviewerId } from '../src/lib/sheets/decisions';
import { getDecisionsForBatches } from '../src/lib/sheets/llm-history';
import { judgeValidation } from '../src/lib/llm-validation';
import { AVAILABLE_MODELS } from '../src/lib/gemini-api';
import { initializeStore } from '../src/sidepanel/store';
import { setFailedRefIds, setIsKeyOpened, setReferences, setSpreadsheetId } from '../src/sidepanel/store/compat';
import { state } from '../src/sidepanel/state';
import { dom } from '../src/sidepanel/features/llm/dom';
import { handleRetryFailed, handleStartBatch } from '../src/sidepanel/features/llm/batch/run';
import { computeCurrentValidation } from '../src/sidepanel/features/llm/validation';

const first = 'llm:model@first';
const second = 'llm:model@second';

function ai(batch: string, ref: string, probability: number): Decision {
    return {
        decision_id: batch + ref, reviewer_id: batch, ref_id: ref, decision: 'pending',
        decided_at: '2026-10-20T00:00:00Z', client_version: '1-llm',
        note: JSON.stringify({ type: 'llm', include_probability: probability }),
    };
}

const previous = [ai(first, 'a', 0.1), ai(first, 'b', 0.1)];
const fallback = ai(second, 'c', 1);
const saved = ai(second, 'c', 0.9);

test('Run の判定の結合は空配列と重なりのない判定を扱える', () => {
    assert.deepEqual(mergeRunDecisions([], []), []);
    assert.deepEqual(mergeRunDecisions(previous, []), previous);
    assert.deepEqual(mergeRunDecisions(previous, [saved]), [...previous, saved]);
});

test('同じバッチ・文献は保存分の最後を採り、別バッチの同じ文献は残す', () => {
    const other = ai(first, 'c', 0.2);
    assert.deepEqual(mergeRunDecisions([fallback, other], [saved]), [other, saved]);
    assert.deepEqual(mergeRunDecisions([other], [fallback, saved]), [other, saved]);
});

test('プレビューと閾値の確定は空行と全文判定を除き、前後に空白がある TiAb 判定も拾う', async context => {
    const padded = `  ${first}  `;
    context.mock.method(require('../src/lib/sheets/transport'), 'getSheetValues', async () => [
        ['ref_id', 'reviewer_id', 'screening_phase'],
        ['a', first],
        [],
        ['b', padded, 'tiab'],
        ['c', first, 'fulltext'],
        ['d', second, 'tiab'],
    ]);

    const expected = [
        { ref_id: 'a', reviewer_id: first, screening_phase: undefined },
        { ref_id: 'b', reviewer_id: padded, screening_phase: 'tiab' },
    ];
    assert.deepEqual(await getDecisionsForBatches('sheet', new Set([first])), expected);
    assert.deepEqual(await getDecisionsByReviewerId('sheet', first), [
        { decision: expected[0], rowIndex: 2 },
        { decision: expected[1], rowIndex: 4 },
    ]);
});

function element() {
    const classes = new Set<string>();
    return {
        value: '', textContent: '',
        classList: {
            add: (name: string) => classes.add(name),
            remove: (name: string) => classes.delete(name),
            contains: (name: string) => classes.has(name),
            toggle() {},
        },
        querySelector: () => null, appendChild() {}, replaceChildren() {},
    };
}

function setup(context: TestContext, mode: 'start' | 'retry' | 'error') {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const elements = new Map<string, ReturnType<typeof element>>();
    Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: {
            createElement: element,
            getElementById(id: string) {
                if (!elements.has(id)) elements.set(id, element());
                return elements.get(id);
            },
        },
    });
    context.after(() => {
        if (original) Object.defineProperty(globalThis, 'document', original);
        else Reflect.deleteProperty(globalThis, 'document');
        state.setAllReferences([]);
    });

    initializeStore();
    setSpreadsheetId('sheet');
    setIsKeyOpened(true);
    const refs: ReferenceWithStatus[] = ['a', 'b', 'c'].map(ref_id => ({
        ref_id, title: ref_id, abstract: '', status: 'pending',
        allDecisions: ['alice', 'bob'].map((reviewer_id): Decision => ({
            decision_id: reviewer_id + ref_id, ref_id, reviewer_id,
            decision: ref_id === 'b' ? 'exclude' : 'include',
            decided_at: '2026-10-19T00:00:00Z', client_version: '1-human',
        })),
    }));
    setReferences(refs);
    state.setAllReferences(refs);
    const model = AVAILABLE_MODELS[0].id;
    dom.llmModelSelect.value = model;
    dom.batchMaxCountSelect.value = 'all';
    dom.thresholdSlider.value = '0.3';
    dom.thresholdSection.classList.add('hidden');
    if (mode === 'retry') setFailedRefIds(['c'], second);

    // 再エクスポート元を差し替え、実際の Run 絞り込みと保存後の画面更新を通す。
    const { mock } = context;
    const history = require('../src/lib/sheets/llm-history');
    const decisions = require('../src/lib/sheets/decisions');
    const run = { run_id: 'run', status: 'pending', include_threshold: 0.3 };
    const execution = { execution_id: second, model, temperature: 0, topP: 1, screening_prompt: 'test' };
    mock.method(history, 'findRunByConfigHash', async () => run);
    mock.method(history, 'getRunForBatchId', async () => run);
    mock.method(history, 'getLlmExecutions', async () => [execution]);
    // 履歴に再試行元の ID がまだ無くても、仮判定を読み込んでから置き換える。
    mock.method(history, 'getBatchIdsForRun', async () => new Set([first]));
    mock.method(history, 'saveLlmExecution', async () => {});
    const update = mock.method(history, 'updateLlmExecution', async () => {});
    const read = mock.method(decisions, 'getDecisions', async () => {
        if (mode === 'error') throw new Error('判定の取得失敗');
        const rows = mode === 'retry' ? [...previous, fallback] : previous;
        return [...rows, ai('llm:other@run', 'c', 0.1)].map((decision, rowIndex) => ({ decision, rowIndex }));
    });
    mock.method(decisions, 'appendDecisions', async () => {});
    mock.method(require('../src/lib/sheets/project-snapshot'), 'loadProjectSnapshot', async () => ({ spreadsheetId: 'sheet' }));
    mock.method(require('../src/lib/sheets/project-snapshot'), 'selectReferencesWithStatus', () => refs);
    mock.method(require('../src/lib/llm-config-hash'), 'computeConfigHash', async () => 'hash');
    mock.method(require('../src/lib/storage'), 'getManualTier', async () => 'free');
    mock.method(require('../src/lib/i18n'), 't', (key: string) => key);
    mock.method(require('../src/sidepanel/features/llm/api-key'), 'getEffectiveApiKeyForProvider', async () => 'test');
    mock.method(require('../src/sidepanel/ui/ai-data-consent-dialog'), 'ensureAiDataConsent', async () => true);
    mock.method(require('../src/sidepanel/ui/feedback'), 'showToast', () => {});
    mock.method(require('../src/sidepanel/features/guide/lazy'), 'emitGuideEvent', () => {});
    mock.method(require('../src/sidepanel/features/llm/batch/history'), 'loadExecutionHistory', async () => {});
    mock.method(require('../src/sidepanel/features/llm/batch/target-count'), 'updateBatchTargetCount', async () => {});
    mock.method(require('../src/sidepanel/features/llm/batch/execution-record'), 'buildBatchExecutionRecord',
        async () => ({ execution, executionId: second, timestamp: new Date() }));
    const beforeSave: Decision[] = [];
    const targets: string[] = [];
    const process = mock.method(require('../src/lib/llm-processor'), 'processBatch', async (
        batch: ReferenceWithStatus[], options: { onSaveBatch: (rows: Decision[]) => Promise<void> },
    ) => {
        targets.push(...batch.map(ref => ref.ref_id));
        beforeSave.push(...state.currentBatchDecisions);
        await options.onSaveBatch([saved]);
        return { failedRefIds: [], successCount: 1, fallbackCount: 0 };
    });
    return { read, process, beforeSave, targets, update };
}

for (const mode of ['start', 'retry'] as const) {
    test(`${mode === 'start' ? '分割実行' : '再試行'}直後の比較と件数は Run 全体を使う`, async context => {
        const { read, beforeSave, targets, update } = setup(context, mode);
        if (mode === 'start') await handleStartBatch();
        else await handleRetryFailed();
        assert.equal(read.mock.callCount(), 1);
        assert.deepEqual(targets, ['c']);
        assert.deepEqual(beforeSave, mode === 'retry' ? [...previous, fallback] : previous);
        assert.deepEqual(state.currentBatchDecisions, [...previous, saved]);
        assert.equal(dom.previewIncludeCount.textContent, '1');
        assert.equal(dom.previewExcludeCount.textContent, '2');
        assert.equal(update.mock.callCount(), 1);
        const result = computeCurrentValidation(state.currentBatchDecisions, 0.3);
        assert.ok(result);
        assert.equal(result.compared, 3);
        assert.equal(result.missRate, 0.5);
        assert.equal(judgeValidation(result, 0.05), 'fail');
    });
}

test('既存の判定を読めないときは AI に送らず閾値の欄も開かない', async context => {
    const { read, process } = setup(context, 'error');
    context.mock.method(console, 'error', () => {});
    await handleStartBatch();
    assert.equal(read.mock.callCount(), 1);
    assert.equal(process.mock.callCount(), 0);
    assert.ok(dom.thresholdSection.classList.contains('hidden'));
});
