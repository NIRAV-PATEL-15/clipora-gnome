// Plain-gjs tests for store.js (real files in a temp dir). Usage: gjs tests/store_test.js
imports.searchPath.unshift('extension');
const { GLib, Gio } = imports.gi;
const ByteArray = imports.byteArray;
const { Store } = imports.store;

const loop = new GLib.MainLoop(null, false);
let exitCode = 0;
const assert = (ok, msg) => { if (!ok) throw new Error(`FAIL: ${msg}`); print(`ok - ${msg}`); };
const sleep = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { r(); return false; }));
const mode = p => Gio.File.new_for_path(p).query_info('unix::mode', 0, null).get_attribute_uint32('unix::mode') & 0o777;

(async () => {
    try {
        const dir = GLib.build_filenamev([GLib.dir_make_tmp('clipora-XXXXXX'), 'data']);
        let s = new Store(dir);
        assert(mode(dir) === 0o700, 'data folder is 0700');
        assert((await s.load()).state === 'missing', 'no file yet -> missing');

        s.save({ version: 1, items: [{ id: 'a' }] });
        s.save({ version: 1, items: [{ id: 'b' }] }); // debounced: only the last one is written
        await sleep(700);
        const path = GLib.build_filenamev([dir, 'history.json']);
        assert(JSON.parse(ByteArray.toString(GLib.file_get_contents(path)[1])).items[0].id === 'b', 'debounced save wrote latest');
        assert(mode(path) === 0o600, 'history.json is 0600');
        assert((await new Store(dir).load()).json.items[0].id === 'b', 'load reads it back');

        GLib.file_set_contents(path, '{not json');
        s = new Store(dir);
        assert((await s.load()).state === 'corrupt', 'unparseable file -> corrupt');
        await sleep(200);
        assert(GLib.file_test(`${path}.bad`, GLib.FileTest.EXISTS), 'corrupt file kept as history.json.bad');

        GLib.file_set_contents(path, '{"version":1,"items":5}');
        const r = await new Store(dir).load();
        assert(r.state === 'ok', 'valid JSON is returned for the caller to check its shape');
        s.setAside();
        await sleep(200);
        assert(!GLib.file_test(path, GLib.FileTest.EXISTS) && GLib.file_test(`${path}.bad`, GLib.FileTest.EXISTS), 'setAside moves it to .bad');
        GLib.file_set_contents(path, '{}');
        Gio.File.new_for_path(path).set_attribute_uint32('unix::mode', 0o000, 0, null);
        assert((await new Store(dir).load()).state === 'error', 'unreadable file -> error (caller must not overwrite it)');
        Gio.File.new_for_path(path).set_attribute_uint32('unix::mode', 0o600, 0, null);

        let threw = false;
        try { s.imagePath('../../etc/passwd'); } catch (e) { threw = true; }
        assert(threw, 'imagePath rejects non-hash names');

        const hash = 'a'.repeat(64);
        await s.saveImage(hash, new GLib.Bytes(ByteArray.fromString('png-bytes')));
        assert(mode(s.imagePath(hash)) === 0o600, 'image saved 0600');
        assert(ByteArray.toString((await s.loadImage(hash)).get_data()) === 'png-bytes', 'image loads back');
        s.pruneImages(() => new Set());
        await sleep(300);
        assert(!GLib.file_test(s.imagePath(hash), GLib.FileTest.EXISTS), 'pruneImages removes unused images');
        print('ALL PASSED');
    } catch (e) {
        printerr(e.message || e);
        exitCode = 1;
    } finally {
        loop.quit();
    }
})();
loop.run();
imports.system.exit(exitCode);
