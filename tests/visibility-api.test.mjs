import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { onActivate, onDisable } from '../index.js';

const request = 'hide-primary-lorebooks:request-api';
const available = 'hide-primary-lorebooks:api';
const character = world => ({ data: { extensions: { world } } });

// Exercise the public lifecycle and the actual Select2 matcher with a small host.
function createHost(t) {
    const eventSource = new EventEmitter();
    const eventTypes = {
        APP_INITIALIZED: 'init', APP_READY: 'ready',
        CHARACTER_EDITED: 'edit', CHARACTER_PAGE_LOADED: 'page',
    };
    const books = ['A', 'B', 'a', 'Extra'];
    const characters = [character('A'), character('A'), character('missing'), {}];
    const context = {
        eventSource, eventTypes, characters,
        isMobile: () => false,
        getWorldInfoNames: () => books.slice(),
        t: strings => strings[0],
    };
    const original = (_params, data) => data;
    const widget = { dataAdapter: { matches: original }, close: t.mock.fn() };
    function select(widget) {
        const source = new EventEmitter();
        source[0] = source;
        source.data = () => widget;
        return source;
    }
    const editor = select(widget);
    const globalSelect = select();
    let checkbox;
    const nodes = {
        world_editor_select: editor, world_info: globalSelect,
        wiTopBlock: { after(label) { checkbox = label.children[0]; } },
    };
    const globals = {
        SillyTavern: { getContext: () => context },
        window: { jQuery: node => node },
        document: {
            getElementById: id => nodes[id],
            createElement: () => Object.assign(new EventTarget(), {
                checked: false,
                append(...children) { this.children = children; },
                remove() { checkbox = null; },
            }),
        },
        MutationObserver: class {
            constructor(callback) { this.callback = callback; }
            observe(source) { source.on('mutation', this.callback); }
            disconnect() {
                editor.off('mutation', this.callback);
                globalSelect.off('mutation', this.callback);
            }
        },
    };
    Object.assign(globalThis, globals);
    t.after(() => {
        onDisable();
        for (const name of Object.keys(globals)) delete globalThis[name];
    });
    const announcements = [];
    eventSource.on(available, api => announcements.push(api));
    return {
        eventSource, books, characters, editor, globalSelect, widget, original, announcements,
        get checkbox() { return checkbox; },
        start() {
            onActivate();
            eventSource.emit('init');
            return announcements.at(-1);
        },
        matches(index) {
            const data = { element: { value: String(index) } };
            return widget.dataAdapter.matches({}, data) === data;
        },
    };
}

test('discovery works before and after readiness and publishes only once per activation', t => {
    const host = createHost(t);
    const { eventSource, announcements } = host;
    eventSource.emit(request);
    onActivate();
    onActivate();
    eventSource.emit(request);
    assert.deepEqual(announcements, []);
    const jquery = window.jQuery;
    window.jQuery = null;
    eventSource.emit('init');
    assert.deepEqual(announcements, []);
    window.jQuery = jquery;
    eventSource.emit('ready');
    eventSource.emit('ready');
    assert.equal(announcements.length, 1);
    const api = announcements[0];
    assert.equal(api.version, 1);
    assert.deepEqual(api.getState(), { showPrimary: false, primaryNames: ['A'] });
    eventSource.emit(request);
    assert.equal(announcements.length, 2);
    assert.equal(announcements[1], api);
});

test('both checkbox and API update the picker once and return independent snapshots', t => {
    const host = createHost(t);
    const api = host.start();
    assert.equal(host.matches(0), false);
    assert.equal(host.matches(2), true); // case-sensitive
    assert.equal(host.matches(3), true);
    api.getState().primaryNames.length = 0;
    api.subscribe(state => state.primaryNames.push('Extra'));
    const changes = [];
    const unsubscribe = api.subscribe(state => changes.push(state));
    api.setShowPrimary(true);
    assert.equal(host.checkbox.checked, true);
    assert.equal(host.matches(0), true);
    api.setShowPrimary(true);
    api.setShowPrimary('false');
    host.checkbox.dispatchEvent(new Event('change'));
    assert.deepEqual(changes, [{ showPrimary: true, primaryNames: ['A'] }]);
    host.checkbox.checked = false;
    host.checkbox.dispatchEvent(new Event('change'));
    assert.deepEqual(changes[1], { showPrimary: false, primaryNames: ['A'] });
    assert.equal(host.matches(0), false);
    unsubscribe();
    api.setShowPrimary(true);
    assert.equal(changes.length, 2);
    assert.deepEqual(host.books, ['A', 'B', 'a', 'Extra']);
});

test('picker index changes and primary name changes are independent', t => {
    const host = createHost(t);
    const api = host.start();
    const changes = [];
    api.subscribe(state => changes.push(state));
    host.books.splice(0, 2, 'B', 'A');
    host.editor.emit('mutation');
    assert.equal(host.matches(0), true);
    assert.equal(host.matches(1), false);
    assert.equal(changes.length, 0);

    // Rename in place and update both cards. The same index remains hidden.
    host.books[1] = '新しい A';
    host.characters.splice(0, 2, character('新しい A'), character('新しい A'));
    host.globalSelect.emit('mutation');
    host.eventSource.emit('edit');
    assert.deepEqual(changes, [{ showPrimary: false, primaryNames: ['新しい A'] }]);
    host.characters.shift();
    host.eventSource.emit('page');
    assert.equal(changes.length, 1);
    host.characters.shift();
    host.eventSource.emit('page');
    assert.deepEqual(changes[1], { showPrimary: false, primaryNames: [] });
    assert.equal(host.matches(1), true);
});

test('metadata refresh stays live when revealed, including changes detected on opening', t => {
    const host = createHost(t);
    const api = host.start();
    api.setShowPrimary(true);
    const changes = [];
    api.subscribe(state => changes.push(state));
    host.characters.push(character('a'));
    host.eventSource.emit('edit');
    assert.deepEqual(changes[0], { showPrimary: true, primaryNames: ['A', 'a'] });
    host.characters.push(character('B'));
    host.editor.emit('select2:opening.hidePrimaryLorebooks');
    assert.deepEqual(changes[1], { showPrimary: true, primaryNames: ['A', 'B', 'a'] });
    assert.equal(host.matches(1), true);
    api.setShowPrimary(false);
    assert.equal(host.matches(1), false);
});

test('a failing subscriber leaves other listeners and the host picker operational', t => {
    const host = createHost(t);
    const api = host.start();
    const warn = t.mock.method(console, 'warn', () => {});
    api.subscribe(() => { throw new Error('other extension'); });
    const listener = t.mock.fn();
    api.subscribe(listener);
    const closes = host.widget.close.mock.callCount();
    api.setShowPrimary(true);
    assert.equal(warn.mock.callCount(), 1);
    assert.equal(listener.mock.callCount(), 1);
    assert.equal(host.widget.close.mock.callCount(), closes + 1);
    assert.equal(host.matches(0), true);
});

test('disable removes listeners, revokes stale setters and restores the original picker', t => {
    const host = createHost(t);
    onActivate();
    onDisable();
    host.eventSource.emit('ready');
    assert.deepEqual(host.announcements, []);
    const old = host.start();
    const staleCheckbox = host.checkbox;
    const listener = t.mock.fn();
    old.subscribe(listener);
    onDisable();
    onDisable();
    host.eventSource.emit(request);
    assert.deepEqual(host.announcements, [old, null]);
    assert.equal(host.checkbox, null);
    assert.equal(host.widget.dataAdapter.matches, host.original);
    assert.deepEqual(host.eventSource.eventNames(), [available]);
    assert.deepEqual(host.editor.eventNames(), []);
    assert.deepEqual(host.globalSelect.eventNames(), []);

    const current = host.start();
    assert.notEqual(current, old);
    old.setShowPrimary(true);
    assert.equal(staleCheckbox.checked, false);
    assert.equal(host.checkbox.checked, false);
    current.setShowPrimary(true);
    assert.equal(listener.mock.callCount(), 0);
});
