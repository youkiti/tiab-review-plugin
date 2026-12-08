import test from 'node:test';
import assert from 'node:assert/strict';
import { createTourRunner } from '../src/guide-ui/tour-runner';
import { createNodePlatform } from '../src/platform/node';
import { setPlatform } from '../src/platform';

/** 配置と表示状態に必要な DOM だけを代用し、実際のランナーを動かす。 */
class ElementStub {
    id = '';
    dataset: Record<string, string> = {};
    style: Record<string, string> = {};
    textContent = '';
    children: ElementStub[] = [];
    classes = new Set<string>();
    visible = true;
    offsetWidth = 300;
    offsetHeight = 80;
    handlers: Record<string, () => void> = {};
    queries: string[] = [];
    classList = {
        add: (...names: string[]) => { names.forEach(name => this.classes.add(name)); },
        remove: (...names: string[]) => { names.forEach(name => this.classes.delete(name)); },
        contains: (name: string) => this.classes.has(name),
        toggle: (name: string, force: boolean) => {
            if (force) this.classes.add(name);
            else this.classes.delete(name);
            return force;
        },
    };
    set className(value: string) { this.classes = new Set(value.split(' ')); }
    get className(): string { return [...this.classes].join(' '); }
    append(...children: ElementStub[]): void { this.children.push(...children); }
    contains(node: ElementStub): boolean {
        return node === this || this.children.some(child => child.contains(node));
    }
    all(): ElementStub[] { return this.children.flatMap(child => [child, ...child.all()]); }
    querySelector(selector: string): ElementStub | null {
        this.queries.push(selector);
        return this.all().find(child => selector.startsWith('.')
            ? child.classes.has(selector.slice(1))
            : selector === `[data-guide-action="${child.dataset.guideAction}"]`) ?? null;
    }
    setAttribute(): void {}
    removeAttribute(name: string): void {
        if (name === 'data-guide-waiting') delete this.dataset.guideWaiting;
        if (name === 'data-guide-waiting-reason') delete this.dataset.guideWaitingReason;
        if (name === 'data-guide-compact') delete this.dataset.guideCompact;
    }
    addEventListener(name: string, handler: () => void): void { this.handlers[name] = handler; }
    remove(): void {}
    scrollIntoView(): void {}
    getClientRects(): object[] { return this.visible ? [{}] : []; }
    getBoundingClientRect() {
        return { top: 100, bottom: 400, left: 0, right: 300, width: 300, height: 300 };
    }
}

test('追加ダイアログの出現中はダイアログ待ちとなり、削除すると元に戻る', async t => {
    const body = new ElementStub();
    const target = new ElementStub();
    body.append(target);
    const backdrop = new ElementStub();
    backdrop.id = 'modal-backdrop';
    backdrop.visible = false;
    body.append(backdrop);
    const overlay = new ElementStub();
    overlay.id = 'ai-data-consent';
    const panel = new ElementStub();
    panel.className = 'consent-panel';
    const footer = new ElementStub();
    footer.className = 'consent-actions';
    panel.append(footer);
    overlay.append(panel);
    let notifyMutation: ((records: Array<{ target: ElementStub }>) => void) | undefined;
    let observed: { target: ElementStub; options: MutationObserverInit } | undefined;
    const frames: Array<() => void> = [];
    const globals: Record<string, unknown> = {
        document: {
            body,
            documentElement: { clientWidth: 400 },
            createElement: () => new ElementStub(),
            getElementById: (id: string) => body.all().find(element => element.id === id) ?? null,
            querySelectorAll: () => [target],
        },
        window: {
            innerHeight: 800,
            addEventListener: () => {}, removeEventListener: () => {},
            setInterval: () => 1, clearInterval: () => {},
        },
        getComputedStyle: () => ({ visibility: 'visible' }),
        requestAnimationFrame: (callback: () => void) => { frames.push(callback); return frames.length; },
        cancelAnimationFrame: () => {},
        MutationObserver: class {
            constructor(callback: typeof notifyMutation) { notifyMutation = callback; }
            observe(target: ElementStub, options: MutationObserverInit) { observed = { target, options }; }
            disconnect() {}
        },
    };
    const restoreGlobals: Array<() => void> = [];
    let endTour: (() => void) | undefined;
    t.after(() => {
        endTour?.();
        restoreGlobals.forEach(restore => restore());
    });
    for (const [name, value] of Object.entries(globals)) {
        const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
        restoreGlobals.push(() => {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        });
    }
    setPlatform(createNodePlatform({
        getAccessToken: async () => '', forceReauth: async () => '', clearAuth: async () => {},
        messages: {}, fallbackMessages: {}, version: 'test',
    }));
    const runner = createTourRunner({
        page: 'sidepanel', computeConditions: () => ({}),
        platformContext: () => ({ platform: 'extension', capabilities: { createProject: true } }),
        modal: { backdropId: 'modal-backdrop', contentSelector: '.modal-content', footerSelector: '.modal-footer' },
        extraModals: [{ backdropId: 'ai-data-consent', contentSelector: '.consent-panel', footerSelector: '.consent-actions' }],
    });
    await runner.start('join-project', 'read');
    const card = body.all().find(element => element.id === 'guide-tour-card')!;
    endTour = () => card.querySelector('[data-guide-action="end"]')!.handlers.click();
    assert.equal(card.dataset.guideWaitingReason, undefined);
    assert.equal(card.querySelector('[data-guide-action="next"]')!.classList.contains('hidden'), false);
    assert.equal(observed?.target, body);
    assert.equal(observed?.options.childList, true);
    assert.equal(observed?.options.subtree, true);
    const refresh = () => {
        notifyMutation!([{ target: body }]);
        while (frames.length) frames.shift()!();
    };
    body.append(overlay);
    refresh();
    assert.equal(card.dataset.guideWaitingReason, 'modal');
    assert.equal(card.classList.contains('guide-tour-card--over-modal'), true);
    for (const id of ['guide-tour-highlight', 'guide-tour-block']) {
        assert.equal(body.all().find(element => element.id === id)!.classList.contains('hidden'), true);
    }
    assert.ok(overlay.queries.includes('.consent-panel'));
    assert.ok(overlay.queries.includes('.consent-actions'));
    assert.equal(card.querySelector('[data-guide-action="next"]')!.classList.contains('hidden'), true);
    backdrop.visible = true;
    overlay.queries = [];
    refresh();
    assert.ok(overlay.queries.includes('.consent-panel'), '追加のダイアログの内容を先に選ぶ');
    assert.ok(overlay.queries.includes('.consent-actions'), '追加のダイアログのボタン領域を先に選ぶ');
    assert.equal(backdrop.queries.includes('.modal-content'), false);
    assert.equal(backdrop.queries.includes('.modal-footer'), false);
    backdrop.visible = false;
    overlay.visible = false;
    refresh();
    assert.equal(card.dataset.guideWaitingReason, undefined, '非表示の追加ダイアログは待たない');
    overlay.visible = true;
    refresh();
    assert.equal(card.dataset.guideWaitingReason, 'modal');
    body.children = body.children.filter(element => element !== overlay);
    refresh();
    assert.equal(card.dataset.guideWaitingReason, undefined);
    assert.equal(card.classList.contains('guide-tour-card--over-modal'), false);
    assert.equal(card.querySelector('[data-guide-action="next"]')!.classList.contains('hidden'), false);
    assert.equal(body.all().find(element => element.id === 'guide-tour-highlight')!.classList.contains('hidden'), false);
});
