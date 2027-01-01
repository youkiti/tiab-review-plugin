import test from 'node:test';
import assert from 'node:assert/strict';
import { EXCLUDE_REASON_PRESETS } from '../src/lib/exclude-reason-config';
import { criterionFindingsPrompt, criterionItems, criterionLabel, groupByCriterion, normalizeCriterionFindings, verifyElementQuotes } from '../src/lib/fulltext-criterion-findings';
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
    const f = (criterion: unknown, finding: unknown, status: unknown = 'met') => ({ criterion, finding, status, assessment: ' 理由 ' });
    assert.deepEqual(normalizeCriterionFindings([
        f('context', ' 家庭医療 ', 'bad'), f('population', '患者20人'), f('population', '二つめ'),
        f('unknown', 'x'), f('concept', '  '), f('other', 'x'), null,
    ], pcc), [
        { criterion: 'population', finding: '患者20人', status: 'met', assessment: '理由' },
        { criterion: 'context', finding: '家庭医療', status: 'unclear', assessment: '理由' },
    ]);
    assert.deepEqual(normalizeCriterionFindings(undefined, pcc), []);
});

const elements = { concept: ['語りを引き出す', '語りを再構築する'] };

test('要素は1つずつ示し、引用の無い要素が残る項目は met と答えても unclear に下げる', () => {
    const f = (criterion: string, parts: unknown, status = 'met') => ({ criterion, elements: parts, finding: 'x', status, assessment: '' });
    const yes = (id: string) => ({ element: id, found: true, note: ' p.5 ' });
    const quoted = (...ids: string[]) => ({ criteria: new Set(['population', 'concept']), elements: new Set(ids) });
    const view = (parts: unknown, q: ReturnType<typeof quoted> | null, status?: string) => {
        const [x] = normalizeCriterionFindings([f('concept', parts, status)], pcc, elements, q);
        return [x.status, ...x.elements!.map(e => e.state)];
    };
    const both = [yes('concept.1'), yes('concept.2')];
    assert.deepEqual(view(both, quoted('concept.1', 'concept.2')), ['met', 'quoted', 'quoted']);
    // あると答えても、その要素の引用が無ければ、無いとみなす
    assert.deepEqual(view(both, quoted('concept.1')), ['unclear', 'quoted', 'missing']);
    assert.deepEqual(view([yes('concept.1'), { element: 'concept.2', found: false }], quoted('concept.1', 'concept.2')), ['unclear', 'quoted', 'missing']);
    assert.deepEqual(view(undefined, quoted()), ['unclear', 'missing', 'missing']);
    assert.deepEqual(view(both, quoted('concept.1'), 'not_met'), ['not_met', 'quoted', 'missing']);
    // 引用が打ち切られたときは、無いと言い切らない
    assert.deepEqual(view(both, null), ['unclear', 'unverified', 'unverified']);
    // 要素の指定が無い項目は、引用の有無だけを見る
    const rest = normalizeCriterionFindings([f('population', undefined), f('context', undefined)], pcc, elements, quoted());
    assert.deepEqual(rest.map(x => [x.status, x.no_quote, x.elements]), [['met', undefined, undefined], ['unclear', true, undefined]]);
});

test('本文に無い引用と、文字の無いPDFの引用は、照合できずと示す', () => {
    const findings = normalizeCriterionFindings([{
        criterion: 'concept', finding: 'x', status: 'met', assessment: '',
        elements: [{ element: 'concept.1', found: true }, { element: 'concept.2', found: true }],
    }], pcc, elements, { criteria: new Set(['concept']), elements: new Set(['concept.1', 'concept.2']) });
    const evidence = [{ quote: 'aa', element: 'concept.1' }, { quote: 'zz', element: 'concept.2' }];
    const view = (m: ((q: string) => boolean) | null) => {
        const [x] = verifyElementQuotes(findings, evidence, m);
        return [x.status, ...x.elements!.map(e => e.state)];
    };
    assert.deepEqual(view(() => true), ['met', 'quoted', 'quoted']);
    assert.deepEqual(view(q => q === 'aa'), ['unclear', 'quoted', 'unverified']);
    assert.deepEqual(view(null), ['unclear', 'unverified', 'unverified']);
});

test('要素の一覧を渡すと、指示に id 付きで並べる', () => {
    const prompt = buildFulltextPrompt('基準', 'ja', pcc, true, elements);
    assert.match(prompt, /concept\.1（語りを引き出す） \/ concept\.2（語りを再構築する）/);
    assert.doesNotMatch(buildFulltextPrompt('基準', 'ja', pcc, true), /\*\*elements\*\*/);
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
        criterion_findings: [{ criterion: 'concept', elements: [{ element: 'concept.1', found: true }], finding: '語りを扱う', status: 'met', assessment: '合う' }],
        evidence: [{ quote: 'a', page: 2, element: 'concept.1' }, { quote: 'b', page: 3, criterion: 'other' }],
    };
    globalThis.fetch = async (_url, init) => {
        bodies.push(String(init?.body));
        return new Response(JSON.stringify([{ candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] }, finishReason: 'STOP' }] }]),
            { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    try {
        const run = (on: boolean) => judgeFulltext(new Uint8Array([1]), '基準', DEFAULT_MODEL_CONFIG, 'ja', undefined, pcc, on, elements);
        const off = (await run(false)).output;
        assert.equal('criterion_findings' in off, false);
        assert.equal(off.evidence.some(e => 'criterion' in e), false);
        assert.doesNotMatch(bodies[0], /criterion_findings/);
        const on = (await run(true)).output;
        assert.equal(on.criterion_findings?.[0].finding, '語りを扱う');
        assert.deepEqual(on.criterion_findings?.[0].elements?.map(e => e.state), ['quoted', 'missing']);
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
