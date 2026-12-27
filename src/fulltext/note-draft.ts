// note-draft.ts - まだ保存していないメモの下書きをブラウザ内に残す（Issue #388）。
// 全文を読む間に別の文献へ移ったりタブを閉じたりしても、書きかけのメモを失わないためのもの。
// スプレッドシートへは書かない。判定の保存に成功したら消す。ログアウト時は storageClear で消える。

import { platform } from '../platform';
import type { Decision } from '../lib/types';

export interface NoteDraft {
    text: string;
    /** 最後に書いた日時（ISO 8601）。保存済みの判定と新旧を比べる */
    updatedAt: string;
}

/** 文献ごとに別のキーにする（1つのオブジェクトにまとめると、2つのタブで開いたとき互いの下書きを消し合う） */
export function noteDraftKey(spreadsheetId: string, userEmail: string, refId: string): string {
    return `ftNoteDraft:${spreadsheetId}:${userEmail}:${refId}`;
}

/** メモ欄に出す文字。下書きが保存済みの判定より新しければ下書き、そうでなければ保存済みのメモ。 */
export function resolveNoteText(draft: NoteDraft | null, saved: Decision | null): string {
    if (draft && (!saved || draft.updatedAt > (saved.decided_at || ''))) return draft.text;
    return saved?.note ?? '';
}

/** 下書きを読む。読めないときは「下書きなし」として扱い、判定画面は止めない。 */
export async function loadNoteDraft(key: string): Promise<NoteDraft | null> {
    try {
        const value = (await platform().storageGet([key]))[key] as Partial<NoteDraft> | undefined;
        return typeof value?.text === 'string' && typeof value.updatedAt === 'string'
            ? { text: value.text, updatedAt: value.updatedAt }
            : null;
    } catch (err) {
        console.warn('[fulltext] メモの下書きを読めませんでした:', err);
        return null;
    }
}

export async function saveNoteDraft(key: string, text: string): Promise<void> {
    try {
        const draft: NoteDraft = { text, updatedAt: new Date().toISOString() };
        await platform().storageSet({ [key]: draft });
    } catch (err) {
        console.warn('[fulltext] メモの下書きを残せませんでした:', err);
    }
}

export async function clearNoteDraft(key: string): Promise<void> {
    try {
        await platform().storageRemove(key);
    } catch (err) {
        console.warn('[fulltext] メモの下書きを消せませんでした:', err);
    }
}
