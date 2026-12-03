// Plain-gjs tests for the pure logic modules. Usage: gjs tests/logic_test.js (from the repo root)
imports.searchPath.unshift('extension');
const { classify } = imports.classify;
const { History, MAX_TEXT, MAX_IMAGES } = imports.history;

let clock = 1000;
const now = () => clock;
const tick = () => (clock += 1000);
function assert(ok, msg) { if (!ok) { printerr(`FAIL: ${msg}`); imports.system.exit(1); } }
function test(name, fn) { fn(); print(`ok - ${name}`); }

test('classify', () => {
    assert(classify('https://x.io/a') === 'link', 'link');
    for (const c of ['#3584E4', '#fff', 'rgb(1,2,3)', 'hsl(210, 70%, 50%)']) assert(classify(c) === 'colour', `colour ${c}`);
    for (const s of ['Tr0ub4dor&3xQ!', 'ghp_8fK2mZq9TzLw1XyV4bN7cRd0eHs6Pj3Ua5Yt', '482913']) assert(classify(s) === 'secret', `secret ${s}`);
    assert(classify('kubectl logs -n prod | grep ERROR') === 'code', 'code kubectl');
    assert(classify('SELECT id FROM users;') === 'code', 'code sql');
    assert(classify('Meeting moved to 4:30') === 'text', 'text');
});

test('classify_secret_vs_not', () => {
    for (const s of ['hello', 'https://a.b/c123def456', 'abcdefghij', 'Hello world 123'])
        assert(classify(s) !== 'secret', `not secret: ${s}`);
});

test('readd_moves_to_top', () => {
    const h = new History({ now });
    h.addText('a', 'X'); tick(); h.addText('b', 'Y'); tick(); h.addText('a', 'Z');
    assert(h.items.length === 2, 'two items');
    assert(h.items[0].text === 'a' && h.items[0].uses === 2, 'a on top with uses 2');
    h.addImage('h1', 10, 10, 'S'); tick(); h.addImage('h1', 10, 10, 'S');
    assert(h.items.filter(i => i.kind === 'image').length === 1, 'image dedupe');
});

test('trim_respects_max_and_pins', () => {
    const h = new History({ max: 3, now });
    const first = h.addText('first', '');
    h.togglePin(first.id);
    for (let i = 0; i < 5; i++) { tick(); h.addText(`n${i}`, ''); }
    assert(h.items.length === 4, `3 unpinned + 1 pinned, got ${h.items.length}`);
    assert(h.items.some(i => i.id === first.id), 'pinned kept');
});

test('trim_never_drops_pinned', () => {
    const h = new History({ max: 10, now });
    for (let i = 0; i < 4; i++) { tick(); h.togglePin(h.addText(`p${i}`, '').id); }
    tick(); h.addText('u', '');
    h.setMax(3);
    assert(h.items.filter(i => i.pinned).length === 4, 'all pinned kept');
    assert(h.items.filter(i => !i.pinned).length === 1, 'unpinned kept too (size counts unpinned only)');
});

test('sort_used', () => {
    const h = new History({ now });
    const p = h.addText('pinned', ''); h.togglePin(p.id);
    const mk = (t, n) => { tick(); const it = h.addText(t, ''); for (let i = 1; i < n; i++) h.touch(it.id); };
    mk('five', 5); mk('one', 1); mk('three', 3);
    h.setSort('used');
    assert(h.items.map(i => i.text).join(',') === 'pinned,five,three,one', h.items.map(i => i.text).join(','));
});

test('search', () => {
    const h = new History({ now });
    h.addText('Hello World', 'Firefox'); tick(); h.addImage('hh', 4, 3, 'Screenshot');
    assert(h.search('hello').length === 1, 'text search case-insensitive');
    assert(h.search('screenshot').length === 1, 'image by source');
    assert(h.search('image').length === 1, 'image by word');
    assert(h.search('').length === 2, 'empty query = all');
});

test('clear_keeps_pinned', () => {
    const h = new History({ now });
    h.togglePin(h.addText('keep', '').id); tick(); h.addText('drop', '');
    h.clear();
    assert(h.items.length === 1 && h.items[0].text === 'keep', 'only pinned left');
});

test('add_truncates_huge_text', () => {
    const h = new History({ now });
    const it = h.addText('x'.repeat(300000), '');
    assert(it.text.length === MAX_TEXT && MAX_TEXT === 262144 && it.truncated === true, 'truncated');
});

test('json_roundtrip_and_only_pinned', () => {
    const h = new History({ now });
    h.togglePin(h.addText('p', 'A').id); tick(); h.addText('u', 'B');
    const all = History.fromJSON(JSON.parse(JSON.stringify(h.toJSON(false))), { now });
    assert(all.items.length === 2 && all.items.some(i => i.pinned && i.text === 'p'), 'roundtrip');
    const pinned = h.toJSON(true);
    assert(pinned.items.length === 1 && pinned.items[0].text === 'p', 'only pinned');
});

test('load_rejects_invalid', () => {
    const good = { id: 'x1', kind: 'text', type: 'text', text: 'ok', created: 1, lastUsed: 1, uses: 1, pinned: false, source: '' };
    assert(History.fromJSON({ items: [{ bad: 1 }, good, { kind: 'text', text: 5 }] }, { now }).items.length === 1, 'skips invalid');
    assert(History.fromJSON(null, { now }).items.length === 0, 'null -> empty');
    assert(History.fromJSON({ items: 'nope' }, { now }).items.length === 0, 'non-array -> empty');
});

test('image_cap', () => {
    const h = new History({ max: 500, now });
    for (let i = 0; i < 52; i++) { tick(); h.addImage(`img${i}`, 1, 1, ''); }
    const imgs = h.items.filter(i => i.kind === 'image');
    assert(MAX_IMAGES === 50 && imgs.length === 50, `50 images, got ${imgs.length}`);
    assert(!imgs.some(i => i.hash === 'img0'), 'oldest dropped');
    assert(h.imageHashesInUse().size === 50, 'hashes in use');
});

test('prose_is_text_not_code', () => {
    for (const t of ['If you want', 'For real', 'Let me know', 'From now on', 'Return to sender', 'Class starts at 9',
        'cat is cute', 'Update the doc please', 'Make it nicer', 'Select a colour', 'Import the file tomorrow'])
        assert(classify(t) === 'text', `text: ${t} -> ${classify(t)}`);
    for (const t of ['git status', 'sudo apt install zenity', 'SELECT id FROM users;', 'const x = 1', 'import os',
        'def foo(x):', 'function f() {', 'ls -la', 'make test'])
        assert(classify(t) === 'code', `code: ${t} -> ${classify(t)}`);
});

test('secret_follows_spec', () => {
    for (const t of ['hunter2password', 'AKIAIOSFODNN7EXAMPLE', '0123456789abcdef0123456789abcdef', 'a1b2c3d4e5'])
        assert(classify(t) === 'secret', `secret: ${t} -> ${classify(t)}`);
});

test('history_size_counts_unpinned_only', () => {
    const h = new History({ max: 25, now });
    for (let i = 0; i < 25; i++) { tick(); h.togglePin(h.addText(`p${i}`, '').id); }
    tick();
    const fresh = h.addText('fresh copy', '');
    assert(h.get(fresh.id) !== null, 'a new copy is kept even when pins fill history-size');
    assert(h.items.length === 26, 'pinned + 1');
});

test('image_search_needs_a_real_word', () => {
    const h = new History({ now });
    h.addImage('h', 1, 1, 'Screenshot'); tick(); h.addText('apple', '');
    assert(h.search('a').length === 1, 'single letter does not match every image');
    assert(h.search('ima').length === 1 && h.search('ima')[0].kind === 'image', 'prefix of "image" matches images');
});

test('check_json_shape', () => {
    const good = { id: 'x1', kind: 'text', text: 'ok', created: 1, lastUsed: 1, uses: 1, pinned: false, source: '' };
    assert(History.check(null) === 'empty', 'null -> empty');
    assert(History.check({ version: 1, items: [] }) === 'empty', 'no items -> empty');
    assert(History.check({ version: 1, items: [good] }) === 'ok', 'valid');
    for (const bad of [[], { items: 5 }, { version: 2, items: [good] }, { version: 1, items: [{ x: 1 }, { y: 2 }] }, 'x'])
        assert(History.check(bad) === 'invalid', `invalid: ${JSON.stringify(bad)}`);
});

test('search_and_preview_ignore_huge_tails', () => {
    const { preview } = imports.classify;
    const h = new History({ now });
    h.addText('needle at start ' + 'x'.repeat(200000), '');
    assert(h.search('needle').length === 1, 'finds text near the start');
    assert(preview('line one\n' + 'y'.repeat(200000)) === 'line one', 'preview from the first line');
});

test('import_from_gnome_clipboard', () => {
    const h = new History({ max: 100, now });
    h.addText('already here', 'Firefox');
    const old = [
        { text: 'pinned one', pinned: true, usage: 3, copiedAt: 1000, usedAt: 5000 },
        { text: 'already here', pinned: true, usage: 2, copiedAt: 10, usedAt: 20 },
        { text: 'plain', pinned: false, usage: 1, copiedAt: 100, usedAt: 200 },
        { text: '   ', pinned: false, usage: 1, copiedAt: 1, usedAt: 1 },
        { bogus: true }, 'string', null,
    ];
    const n = h.importOld(old);
    assert(n === 2, `2 new items imported, got ${n}`);
    const byText = t => h.items.find(i => i.text === t);
    assert(byText('pinned one').pinned && byText('pinned one').uses === 3 && byText('pinned one').lastUsed === 5000, 'pinned, uses, time kept');
    assert(byText('already here').pinned === true && h.items.filter(i => i.text === 'already here').length === 1, 'duplicate merged, pin kept');
    assert(byText('plain').created === 100, 'created time kept');
    assert(h.importOld('nope') === 0 && h.importOld(null) === 0, 'non-list input imports nothing');
});

print('ALL PASSED');
