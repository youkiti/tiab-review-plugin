// 全文の判定ページのメモ（Issue #388）: 下書きの保存・復元と、結果 CSV の reviewer_notes 列
import test from 'node:test';
import assert from 'node:assert/strict';
import { setPlatform } from '../src/platform';
import type { PlatformAdapter } from '../src/platform/types';
import { clearNoteDraft, loadNoteDraft, noteDraftKey, resolveNoteText, saveNoteDraft } from '../src/fulltext/note-draft';
import { appendToNote, formatQuote, normalizeQuote } from '../src/fulltext/note-quote';
import { formatReviewerNotes } from '../src/lib/decision-summary';
import type { Decision } from '../src/lib/types';

function decision(overrides: Partial<Decision>): Decision {
    return {
        decision_id: 'd', ref_id: 'ref-1', reviewer_id: 'a@example.com', decision: 'include',
        decided_at: '2026-12-27T00:00:00.000Z', client_version: 'test-human', screening_phase: 'fulltext',
        ...overrides,
    };
}

function useStorage(fail = false): Map<string, unknown> {
    const store = new Map<string, unknown>();
    const guard = (): void => { if (fail) throw new Error('storage unavailable'); };
    setPlatform({
        async storageGet(keys: string[]) {
            guard();
            return Object.fromEntries(keys.filter(k => store.has(k)).map(k => [k, store.get(k)]));
        },
        async storageSet(items: Record<string, unknown>) { guard(); Object.entries(items).forEach(([k, v]) => store.set(k, v)); },
        async storageRemove(keys: string | string[]) { guard(); [keys].flat().forEach(k => store.delete(k)); },
    } as unknown as PlatformAdapter);
    return store;
}

test('下書きは文献ごとに残り、別の文献には混ざらず、消すと無くなる', async () => {
    useStorage();
    const first = noteDraftKey('sheet', 'a@example.com', 'ref-1');
    const second = noteDraftKey('sheet', 'a@example.com', 'ref-2');
    await saveNoteDraft(first, 'RQ1: p.5');
    assert.equal((await loadNoteDraft(first))?.text, 'RQ1: p.5');
    assert.equal(await loadNoteDraft(second), null);
    await clearNoteDraft(first);
    assert.equal(await loadNoteDraft(first), null);
});

test('下書きのキーはプロジェクトと利用者でも分かれる', () => {
    const keys = [
        noteDraftKey('s1', 'a@example.com', 'r'),
        noteDraftKey('s2', 'a@example.com', 'r'),
        noteDraftKey('s1', 'b@example.com', 'r'),
    ];
    assert.equal(new Set(keys).size, 3);
});

test('ストレージが使えなくても例外を出さない（判定画面を止めない）', async (t) => {
    t.mock.method(console, 'warn', () => {});
    useStorage(true);
    await saveNoteDraft('k', 'x');
    await clearNoteDraft('k');
    assert.equal(await loadNoteDraft('k'), null);
});

test('メモ欄の中身: 下書きも判定も無ければ空、判定前は下書き、判定済みなら新しい方', () => {
    const older = { text: '古い下書き', updatedAt: '2026-12-26T00:00:00.000Z' };
    const newer = { text: '書き足した下書き', updatedAt: '2026-12-28T00:00:00.000Z' };
    const saved = decision({ note: '保存済み' });
    assert.equal(resolveNoteText(null, null), '');
    assert.equal(resolveNoteText(older, null), '古い下書き');
    assert.equal(resolveNoteText(null, saved), '保存済み');
    assert.equal(resolveNoteText(older, saved), '保存済み');
    assert.equal(resolveNoteText(newer, saved), '書き足した下書き');
    // メモを消したという下書きも、消したまま復元する
    assert.equal(resolveNoteText({ ...newer, text: '' }, saved), '');
});

test('reviewer_notes: 組み入れのメモも含め、メモのある判定者だけを判定者列の順に並べる', () => {
    const map = new Map<string, Decision>([
        ['b@example.com', decision({ decision: 'exclude', reason: 'population', note: '対象が違う' })],
        ['a@example.com', decision({ note: 'RQ1: p.5' })],
        ['c@example.com', decision({ note: '  ' })],
        ['llm:x', decision({ note: '{"reason":"基準に合う","evidence":[]}' })],
        ['off@example.com', decision({ note: '集計に含めない人' })],
    ]);
    const judges = ['a@example.com', 'b@example.com', 'c@example.com', 'llm:x'];
    assert.equal(
        formatReviewerNotes(map, judges, ['自分', 'b', 'c', 'AI']),
        '自分: RQ1: p.5 / b: 対象が違う / AI: 基準に合う'
    );
    assert.equal(formatReviewerNotes(new Map(), judges, judges), '');
});

test('引用: 改行を詰め、日本語どうしには空白を入れず、行末のハイフンは残す', () => {
    assert.equal(normalizeQuote(' Patients told\ntheir  stories\r\nagain. '), 'Patients told their stories again.');
    assert.equal(normalizeQuote('語りを\n再構築する'), '語りを再構築する');
    assert.equal(normalizeQuote('long-\nterm care'), 'long-term care');
    assert.equal(normalizeQuote('PPS の\nnarrative'), 'PPS の narrative');
    assert.equal(normalizeQuote(' \n '), '');
});

test('引用: ページ番号を付け、書きかけのメモの末尾に行を改めて足す', () => {
    assert.equal(formatQuote('text', 5, 5), 'PDF p.5: “text”');
    assert.equal(formatQuote('text', 5, 6), 'PDF p.5-6: “text”');
    assert.equal(appendToNote('', 'x'), 'x');
    assert.equal(appendToNote('RQ1\n', 'x'), 'RQ1\nx');
});
