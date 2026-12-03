'use strict';
// Saves history.json and image files under ~/.local/share/clipora/. All reads and writes are asynchronous;
// writes are debounced and atomic (Gio replace = temp file + rename) and owner-only (PRIVATE flag).
const { Gio, GLib } = imports.gi;
const ByteArray = imports.byteArray;

const SAVE_DELAY_MS = 500;
const HASH = /^[0-9a-f]{64}$/;

var Store = class Store {
    constructor(dir = GLib.build_filenamev([GLib.get_user_data_dir(), 'clipora'])) {
        this.dir = dir;
        this._images = GLib.build_filenamev([dir, 'images']);
        GLib.mkdir_with_parents(this._images, 0o700); // tiny, once at startup
        try { // keep the data folder private even if it already existed with looser permissions
            Gio.File.new_for_path(dir).set_attribute_uint32('unix::mode', 0o700, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        } catch (e) {
            logError(e, 'Clipora: could not tighten data folder permissions');
        }
        this._file = Gio.File.new_for_path(GLib.build_filenamev([dir, 'history.json']));
        this._timer = 0;
        this._pending = null;
        this._destroyed = false;
    }

    /** { state: 'missing' | 'ok' | 'corrupt' | 'error', json }.
     *  corrupt: not JSON, already kept aside as history.json.bad. error: couldn't read it; the caller must not overwrite it. */
    load() {
        return new Promise(resolve => {
            this._file.load_contents_async(null, (f, res) => {
                let bytes;
                try {
                    [, bytes] = f.load_contents_finish(res);
                } catch (e) {
                    const missing = e.matches && e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND);
                    if (!missing)
                        logError(e, 'Clipora: could not read history.json; not saving until the next start');
                    resolve({ state: missing ? 'missing' : 'error', json: null });
                    return;
                }
                try {
                    resolve({ state: 'ok', json: JSON.parse(ByteArray.toString(bytes)) });
                } catch (e) {
                    logError(e, 'Clipora: history.json is damaged; starting empty (kept as history.json.bad)');
                    this.setAside();
                    resolve({ state: 'corrupt', json: null });
                }
            });
        });
    }

    /** Parse any JSON file asynchronously; null when missing or unreadable. */
    readJson(path) {
        return new Promise(resolve => {
            Gio.File.new_for_path(path).load_contents_async(null, (f, res) => {
                try {
                    const [, bytes] = f.load_contents_finish(res);
                    resolve(JSON.parse(ByteArray.toString(bytes)));
                } catch (e) {
                    resolve(null);
                }
            });
        });
    }

    /** Keep the current history.json as history.json.bad (it will not be overwritten). */
    setAside() {
        const bad = Gio.File.new_for_path(`${this._file.get_path()}.bad`);
        this._file.move_async(bad, Gio.FileCopyFlags.OVERWRITE, GLib.PRIORITY_DEFAULT, null, null, (f, res) => {
            try {
                f.move_finish(res);
            } catch (e) {
                logError(e, 'Clipora: could not set the damaged history aside');
            }
        });
    }

    /** Queue a save of `json`; several quick changes become one write. */
    save(json) {
        this._pending = json;
        if (this._timer)
            return;
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SAVE_DELAY_MS, () => {
            this._timer = 0;
            this._write();
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Write any pending save now (used when the extension is disabled). */
    flush() {
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = 0;
        }
        this._write();
    }

    _write() {
        if (!this._pending)
            return;
        const bytes = new GLib.Bytes(ByteArray.fromString(JSON.stringify(this._pending)));
        this._pending = null;
        this._file.replace_contents_bytes_async(bytes, null, false,
            Gio.FileCreateFlags.REPLACE_DESTINATION | Gio.FileCreateFlags.PRIVATE, null, (f, res) => {
                try {
                    f.replace_contents_finish(res);
                } catch (e) {
                    logError(e, 'Clipora: could not save history');
                }
            });
    }

    imagePath(hash) {
        if (!HASH.test(hash))
            throw new Error('bad image hash');
        return GLib.build_filenamev([this._images, `${hash}.png`]);
    }

    saveImage(hash, bytes) {
        return new Promise(resolve => {
            const file = Gio.File.new_for_path(this.imagePath(hash));
            file.replace_contents_bytes_async(bytes, null, false,
                Gio.FileCreateFlags.REPLACE_DESTINATION | Gio.FileCreateFlags.PRIVATE, null, (f, res) => {
                    try {
                        f.replace_contents_finish(res);
                        resolve(true);
                    } catch (e) {
                        logError(e, 'Clipora: could not save image');
                        resolve(false);
                    }
                });
        });
    }

    loadImage(hash) {
        return new Promise(resolve => {
            Gio.File.new_for_path(this.imagePath(hash)).load_contents_async(null, (f, res) => {
                try {
                    const [, data] = f.load_contents_finish(res);
                    resolve(new GLib.Bytes(data));
                } catch (e) {
                    resolve(null);
                }
            });
        });
    }

    deleteImage(hash) {
        if (!HASH.test(hash))
            return;
        Gio.File.new_for_path(this.imagePath(hash)).delete_async(GLib.PRIORITY_DEFAULT, null, (f, res) => {
            try {
                f.delete_finish(res);
            } catch (e) { /* already gone */ }
        });
    }

    /** Delete image files no history item refers to. `inUse` is a function returning the current set. */
    pruneImages(inUse) {
        const dir = Gio.File.new_for_path(this._images);
        dir.enumerate_children_async('standard::name', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, null, (d, res) => {
            let en;
            try {
                en = d.enumerate_children_finish(res);
            } catch (e) {
                return;
            }
            const next = () => en.next_files_async(50, GLib.PRIORITY_LOW, null, (e2, r2) => {
                let infos = [];
                try {
                    infos = e2.next_files_finish(r2);
                } catch (e) { /* ignore */ }
                if (!infos.length)
                    return;
                const used = inUse();
                for (const info of infos) {
                    const m = /^([0-9a-f]{64})\.png$/.exec(info.get_name());
                    if (m && !used.has(m[1]))
                        this.deleteImage(m[1]);
                }
                next();
            });
            next();
        });
    }
};
