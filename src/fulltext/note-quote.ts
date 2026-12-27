// note-quote.ts - PDF で選んだ文を、PDF のページ番号付きでメモに入れる（Issue #388）。
// 文字の選択は PDF.js のテキストレイヤーを使うので、文字情報の無いスキャン PDF や
// 埋め込みのプレビュー表示では選べない（呼び出し側が案内を出す）。

const CJK = '[\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef]';
const CJK_LINE_BREAK = new RegExp(`(${CJK})\\s*\\n\\s*(?=${CJK})`, 'g');

/**
 * 選択した文字の改行を詰めて1行にする。日本語どうしの改行には空白を入れない。
 * 行末のハイフンは、語の途中の区切りか元からのハイフンかを見分けられないので残す。
 */
export function normalizeQuote(raw: string): string {
    return raw
        .replace(/\r\n?/g, '\n')
        .replace(CJK_LINE_BREAK, '$1')
        .replace(/(\S-)[ \t]*\n\s*/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

/** メモに入れる1行。ページは論文の頁数ではなく PDF の何枚目かなので「PDF p.」と書く。 */
export function formatQuote(text: string, startPage: number, endPage: number): string {
    const pages = endPage > startPage ? `${startPage}-${endPage}` : String(startPage);
    return `PDF p.${pages}: “${text}”`;
}

/** 書きかけのメモの末尾に、行を改めて足す */
export function appendToNote(note: string, line: string): string {
    const base = note.trimEnd();
    return base ? `${base}\n${line}` : line;
}

function pageOf(node: Node): number | null {
    const element = node instanceof Element ? node : node.parentElement;
    const page = Number(element?.closest<HTMLElement>('.ft-page')?.dataset.page);
    return page > 0 ? page : null;
}

/** いま PDF の上で選んでいる文。選んでいない・PDF の外にはみ出しているときは null。 */
export function readPdfSelection(): string | null {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    const startPage = pageOf(range.startContainer);
    const endPage = pageOf(range.endContainer);
    const text = normalizeQuote(selection.toString());
    if (startPage === null || endPage === null || !text) return null;
    return formatQuote(text, startPage, endPage);
}
