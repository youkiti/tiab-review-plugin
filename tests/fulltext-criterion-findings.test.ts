import test from 'node:test';
import assert from 'node:assert/strict';
import { EXCLUDE_REASON_PRESETS } from '../src/lib/exclude-reason-config';
import { criterionFindingsPrompt, criterionItems, criterionLabel, groupByCriterion, normalizeCriterionFindings } from '../src/lib/fulltext-criterion-findings';
import { buildFulltextPrompt, judgeFulltext } from '../src/lib/gemini-fulltext';
import { buildPromptFromReviewCriteria, DEFAULT_SCREENING_PROMPT, lacksScreeningCriteria } from '../src/lib/prompt-templates';
import { DEFAULT_MODEL_CONFIG } from '../src/lib/gemini-api';
import { clearSessionApiKey, setSessionApiKey } from '../src/lib/storage';

const pcc = EXCLUDE_REASON_PRESETS.find(p => p.id === 'pcc')!.items;

test('項目は重複と末尾の受け皿を除き、ラベルから不適合を外す', () => {
    assert.deepEqual(criterionItems(pcc).map(i => i.key), ['population', 'concept', 'context', 'source_type']);
    assert.deepEqual(criterionItems(pcc).map(i => criterionLabel(i.key, pcc)), ['Population', 'Concept', 'Context', '文献タイプ']);
    assert.equal(criterionLabel('source_type', pcc, 'en'), 'Source type');
    assert.equal(criterionLabel('r9', pcc), 'r9');
});

test('説明を頼まないときの文面は変えず、頼むと末尾に足す', () => {
    const base = buildFulltextPrompt('基準', 'ja', pcc);
    assert.equal(buildFulltextPrompt('基準', 'ja', pcc, false), base);
    assert.equal(buildFulltextPrompt('基準', 'ja', pcc, true), base + criterionFindingsPrompt(pcc, '日本語'));
    const en = buildFulltextPrompt('criteria', 'en', pcc, true);
    assert.match(en, /英語で1〜3文/);
    assert.doesNotMatch(en, /日本語/);
});

test('出力は項目の並びにそろえ、未知の項目・重複・空の説明を捨てる', () => {
    const f = (criterion: unknown, finding: unknown, status: unknown = 'met') => ({ criterion, finding, status, requirements: [{ requirement: 'a', found: true }], assessment: ' 理由 ' });
    assert.deepEqual(normalizeCriterionFindings([
        f('context', ' 家庭医療 ', 'bad'), f('population', '患者20人'), f('population', '二つめ'),
        f('unknown', 'x'), f('concept', '  '), f('other', 'x'), null,
    ], pcc), [
        { criterion: 'population', finding: '患者20人', status: 'met', assessment: '理由' },
        { criterion: 'context', finding: '家庭医療', status: 'unclear', assessment: '理由' },
    ]);
    assert.deepEqual(normalizeCriterionFindings(undefined, pcc), []);
});

test('根拠の無い要素が残る項目と、引用の無い項目は、met と答えても unclear に下げる', () => {
    const f = (criterion: string, requirements: unknown, status = 'met') => ({ criterion, requirements, finding: 'x', status, assessment: '' });
    const raw = [
        f('population', [{ requirement: '成人', found: true }]),
        f('concept', [{ requirement: '語りを聴く', found: true }, { requirement: ' 語りの再構築 ', found: false }, { requirement: '共有' }, { found: false }]),
        f('context', [{ requirement: '一次診療', found: true }]),
        f('source_type', [{ requirement: '原著', found: false }], 'not_met'),
    ];
    const view = (quoted: Set<string> | null) => normalizeCriterionFindings(raw, pcc, quoted)
        .map(x => [x.criterion, x.status, x.missing, x.no_quote]);
    assert.deepEqual(view(new Set(['population', 'concept'])), [
        ['population', 'met', undefined, undefined],
        ['concept', 'unclear', ['語りの再構築', '共有'], undefined],
        ['context', 'unclear', undefined, true],
        ['source_type', 'not_met', ['原著'], true],
    ]);
    assert.equal(normalizeCriterionFindings([f('context', undefined)], pcc)[0].status, 'unclear');
    assert.equal(normalizeCriterionFindings([f('context', [])], pcc)[0].status, 'unclear');
    // 引用が打ち切られたときは、引用の有無では下げない
    assert.deepEqual(view(null)[2], ['context', 'met', undefined, undefined]);
});

test('空欄と初期値のままのプロンプトだけを、基準なしとみなす', () => {
    assert.equal(lacksScreeningCriteria('  '), true);
    assert.equal(lacksScreeningCriteria(`${DEFAULT_SCREENING_PROMPT}\n`), true);
    assert.equal(lacksScreeningCriteria(buildPromptFromReviewCriteria('P: 成人')), false);
    assert.match(buildPromptFromReviewCriteria(' P: 成人 '), /P: 成人$/);
});

test('judgeFulltext は頼んだときだけスキーマに項目を足し、根拠を項目に結びつける', async () => {
    const originalFetch = globalThis.fetch;
    const originalChrome = globalThis.chrome;
    globalThis.chrome = { i18n: { getMessage: (key: string) => key } } as typeof chrome;
    setSessionApiKey('test-api-key');
    const bodies: string[] = [];
    const output = {
        decision: 'include', include_probability: 0.9, reason: '理由',
        criterion_findings: [{ criterion: 'concept', requirements: [{ requirement: '語りの再構築', found: false }], finding: '語りを扱う', status: 'met', assessment: '合う' }],
        evidence: [{ quote: 'a', page: 2, criterion: 'concept' }, { quote: 'b', page: 3, criterion: 'other' }],
    };
    globalThis.fetch = async (_url, init) => {
        bodies.push(String(init?.body));
        return new Response(JSON.stringify([{ candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] }, finishReason: 'STOP' }] }]),
            { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    try {
        const run = (on: boolean) => judgeFulltext(new Uint8Array([1]), '基準', DEFAULT_MODEL_CONFIG, 'ja', undefined, pcc, on);
        const off = (await run(false)).output;
        assert.equal('criterion_findings' in off, false);
        assert.equal(off.evidence.some(e => 'criterion' in e), false);
        assert.doesNotMatch(bodies[0], /criterion_findings/);
        const on = (await run(true)).output;
        assert.equal(on.criterion_findings?.[0].finding, '語りを扱う');
        assert.deepEqual([off.decision, on.decision], ['include', 'maybe']);
        assert.deepEqual(on.evidence.map(e => e.criterion), ['concept', undefined]);
        assert.match(bodies[1], /criterion_findings/);
        // 引用の打ち切りからの復元は evidence が最後にある前提
        assert.ok(bodies[1].indexOf('"criterion_findings":{') < bodies[1].indexOf('"evidence":{'));
    } finally {
        globalThis.fetch = originalFetch;
        globalThis.chrome = originalChrome;
        clearSessionApiKey();
    }
});

test('根拠を項目ごとにまとめ、結びつかない根拠は最後に残す', () => {
    const finding = (criterion: string) => ({ criterion, finding: 'x', status: 'met' as const, assessment: '' });
    const items = [{ id: 1, criterion: 'concept' }, { id: 2 }, { id: 3, criterion: 'population' }, { id: 4, criterion: 'context' }, { id: 5, criterion: 'concept' }];
    const { groups, rest } = groupByCriterion([finding('population'), finding('concept')], items);
    assert.deepEqual(groups.map(g => g.items.map(i => i.id)), [[3], [1, 5]]);
    assert.deepEqual(rest.map(i => i.id), [2, 4]);
});
