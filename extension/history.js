'use strict';
// The clipboard history model: add/dedupe, pin, trim, sort, search, (de)serialise.
// Pure logic: no Shell imports, so it runs under plain gjs in tests.
const { GLib } = imports.gi;

function _classifier() {
    try {
        return imports.misc.extensionUtils.getCurrentExtension().imports.classify.classify;
    } catch (e) {
        return imports.classify.classify; // plain gjs (tests): extension/ is on the search path
    }
}
const classify = _classifier();

var MAX_TEXT = 262144;   // characters kept per text item
var MAX_IMAGES = 50;     // images kept in history
const SEARCH_CHARS = 8192; // search looks at the start of each text only (keeps typing instant)
const HASH = /^[0-9a-f]{64}$/;

var History = class History {
    constructor({ max = 100, now = Date.now, sort = 'recent' } = {}) {
        this._max = max;
        this._now = now;
        this._sort = sort;
        this._items = [];
        this._keys = new Map(); // id -> lowercased start of the text, for fast search
    }

    /** Display order: pinned first (most recently used first), then unpinned by the chosen sort. */
    get items() {
        const byRecent = (a, b) => b.lastUsed - a.lastUsed;
        const byUsed = (a, b) => b.uses - a.uses || b.lastUsed - a.lastUsed;
        const pinned = this._items.filter(i => i.pinned).sort(byRecent);
        const rest = this._items.filter(i => !i.pinned).sort(this._sort === 'used' ? byUsed : byRecent);
        return [...pinned, ...rest];
    }

    get(id) {
        return this._items.find(i => i.id === id) || null;
    }

    _bump(item, source) {
        item.uses += 1;
        item.lastUsed = this._now();
        if (source)
            item.source = source;
        return item;
    }

    addText(text, source = '') {
        let t = String(text);
        if (!t.trim())
            return null;
        let truncated = false;
        if (t.length > MAX_TEXT) {
            t = t.slice(0, MAX_TEXT);
            truncated = true;
        }
        const same = this._items.find(i => i.kind === 'text' && i.text === t);
        if (same)
            return this._bump(same, source);
        const now = this._now();
        const item = { id: GLib.uuid_string_random(), kind: 'text', type: classify(t), text: t, created: now, lastUsed: now,
            uses: 1, pinned: false, source };
        if (truncated)
            item.truncated = true;
        this._items.push(item);
        this._trim();
        return item;
    }

    addImage(hash, w, h, source = '') {
        const same = this._items.find(i => i.kind === 'image' && i.hash === hash);
        if (same)
            return this._bump(same, source);
        const now = this._now();
        const item = { id: GLib.uuid_string_random(), kind: 'image', type: 'image', hash, w, h, created: now, lastUsed: now,
            uses: 1, pinned: false, source };
        this._items.push(item);
        this._trim();
        return item;
    }

    /** Import gnome-clipboard's history.json list ({text, pinned, usage, copiedAt, usedAt} with ms timestamps).
     *  Duplicates merge into the existing item (pins kept, higher use count, newer time). Returns how many were new. */
    importOld(list) {
        if (!Array.isArray(list))
            return 0;
        const num = (v, d) => (Number.isFinite(v) && v >= 0 ? v : d);
        let added = 0;
        for (const r of list) {
            if (!r || typeof r !== 'object' || typeof r.text !== 'string' || !r.text.trim())
                continue;
            const text = r.text.slice(0, MAX_TEXT);
            const created = num(r.copiedAt, 0), lastUsed = num(r.usedAt, created), uses = Math.max(1, Math.floor(num(r.usage, 1)));
            const same = this._items.find(i => i.kind === 'text' && i.text === text);
            if (same) {
                same.pinned = same.pinned || r.pinned === true;
                same.uses = Math.max(same.uses, uses);
                same.lastUsed = Math.max(same.lastUsed, lastUsed);
                continue;
            }
            const item = { id: GLib.uuid_string_random(), kind: 'text', type: classify(text), text, created, lastUsed, uses,
                pinned: r.pinned === true, source: '' };
            if (r.text.length > MAX_TEXT)
                item.truncated = true;
            this._items.push(item);
            added++;
        }
        this._trim();
        return added;
    }

    /** Copied again from Clipora. */
    touch(id) {
        const it = this.get(id);
        if (it)
            this._bump(it, '');
        return it;
    }

    remove(id) {
        this._items = this._items.filter(i => i.id !== id);
        this._keys.delete(id);
    }

    togglePin(id) {
        const it = this.get(id);
        if (it) {
            it.pinned = !it.pinned;
            this._trim();
        }
        return it;
    }

    /** Remove everything except pinned items. */
    clear() {
        this._items = this._items.filter(i => i.pinned);
    }

    setMax(n) {
        this._max = n;
        this._trim();
    }

    setSort(s) {
        this._sort = s === 'used' ? 'used' : 'recent';
    }

    _key(i) {
        let k = this._keys.get(i.id);
        if (k === undefined) {
            k = i.kind === 'text' ? i.text.slice(0, SEARCH_CHARS).toLowerCase() : '';
            this._keys.set(i.id, k);
        }
        return k;
    }

    /** Matches the start of each text (first 8192 characters), the source app, and "image" for images. */
    search(q) {
        const s = String(q || '').trim().toLowerCase();
        if (!s)
            return this.items;
        const imageWord = s.length >= 2 && ('image'.startsWith(s) || s.includes('image'));
        const matches = i => (i.kind === 'text' ? this._key(i).includes(s) : imageWord) || (i.source || '').toLowerCase().includes(s);
        return this.items.filter(matches);
    }

    /** Pinned items are never dropped and don't count toward `max`; unpinned are dropped oldest-first
     *  to fit `max` and the image cap. */
    _trim() {
        const oldestFirst = (a, b) => a.lastUsed - b.lastUsed;
        const unpinned = this._items.filter(i => !i.pinned).sort(oldestFirst);
        const keep = Math.max(0, this._max);
        const drop = new Set(unpinned.slice(0, Math.max(0, unpinned.length - keep)).map(i => i.id));
        const images = this._items.filter(i => i.kind === 'image' && !i.pinned && !drop.has(i.id)).sort(oldestFirst);
        const pinnedImages = this._items.filter(i => i.kind === 'image' && i.pinned).length;
        const extra = images.length + pinnedImages - MAX_IMAGES;
        for (const i of images.slice(0, Math.max(0, extra)))
            drop.add(i.id);
        if (drop.size) {
            this._items = this._items.filter(i => !drop.has(i.id));
            for (const id of drop)
                this._keys.delete(id);
        }
    }

    imageHashesInUse() {
        return new Set(this._items.filter(i => i.kind === 'image').map(i => i.hash));
    }

    toJSON(onlyPinned = false) {
        return { version: 1, items: this.items.filter(i => !onlyPinned || i.pinned).map(i => Object.assign({}, i)) };
    }

    /** 'empty' (nothing saved yet), 'ok', or 'invalid' (wrong shape: keep the file aside, don't overwrite it). */
    static check(obj) {
        if (obj === null || obj === undefined)
            return 'empty';
        if (typeof obj !== 'object' || Array.isArray(obj) || obj.version !== 1 || !Array.isArray(obj.items))
            return 'invalid';
        if (!obj.items.length)
            return 'empty';
        return History.fromJSON(obj).items.length ? 'ok' : 'invalid';
    }

    /** Rebuild from saved JSON, skipping anything malformed (the file is never trusted). */
    static fromJSON(obj, opts = {}) {
        const h = new History(opts);
        const list = obj && Array.isArray(obj.items) ? obj.items : [];
        const num = (v, d) => (Number.isFinite(v) && v >= 0 ? v : d);
        const seen = new Set();
        for (const r of list) {
            if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || r.id.length > 64 || seen.has(r.id))
                continue;
            seen.add(r.id);
            const base = {
                id: r.id, created: num(r.created, 0), lastUsed: num(r.lastUsed, 0), uses: Math.max(1, Math.floor(num(r.uses, 1))),
                pinned: r.pinned === true, source: typeof r.source === 'string' ? r.source.slice(0, 128) : '',
            };
            if (r.kind === 'text' && typeof r.text === 'string' && r.text.trim()) {
                const text = r.text.slice(0, MAX_TEXT);
                const item = Object.assign(base, { kind: 'text', type: classify(text), text });
                if (r.truncated === true || r.text.length > MAX_TEXT)
                    item.truncated = true;
                h._items.push(item);
            } else if (r.kind === 'image' && typeof r.hash === 'string' && HASH.test(r.hash)) {
                h._items.push(Object.assign(base, { kind: 'image', type: 'image', hash: r.hash,
                    w: Math.floor(num(r.w, 0)), h: Math.floor(num(r.h, 0)) }));
            }
        }
        h._trim();
        return h;
    }
};
