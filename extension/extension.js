'use strict';
// Clipora: clipboard history in the GNOME top bar. Ctrl+Shift+2 opens it.
const { GObject, St, GLib, Gio, Meta, Shell } = imports.gi;
const Main = imports.ui.main;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;
const ExtensionUtils = imports.misc.extensionUtils;
const Me = ExtensionUtils.getCurrentExtension();
const { History } = Me.imports.history;
const { Store } = Me.imports.store;
const { Watcher } = Me.imports.watcher;
const { CliporaMenu } = Me.imports.menu;

const Indicator = GObject.registerClass(
class CliporaIndicator extends PanelMenu.Button {
    _init(ctx) {
        super._init(0.0, 'Clipora', false);
        const gicon = Gio.icon_new_for_string(Me.dir.get_child('icons').get_child('clipora-symbolic.svg').get_path());
        this.add_child(new St.Icon({ gicon, style_class: 'system-status-icon' }));
        this.body = new CliporaMenu(Object.assign(ctx, { close: () => this.menu.close() }));
        // Reactive (so GNOME doesn't dim it as insensitive) but not activatable (clicks don't close the menu).
        const item = new PopupMenu.PopupBaseMenuItem({ reactive: true, activate: false, hover: false, can_focus: false,
            style_class: 'clipora-item' });
        if (item._ornamentLabel)
            item._ornamentLabel.hide(); // no empty check-mark gutter on the left
        item.add_child(this.body.actor);
        this.menu.addMenuItem(item);
        this.menu.actor.add_style_class_name('clipora-popup');
        this.menu.connect('open-state-changed', (_m, open) => {
            if (open)
                this.body.open();
        });
    }

    _onDestroy() {
        this.body.destroy();
        super._onDestroy();
    }
});

/** History survives disable/enable within one GNOME Shell session (the screen lock disables extensions),
 *  so unpinned items aren't lost on every lock when "Save only pinned" is on, and nothing is re-read from disk. */
let _session = null;

class Extension {
    enable() {
        this._settings = ExtensionUtils.getSettings();
        this._store = new Store();
        const opts = { max: this._settings.get_uint('history-size'), sort: this._settings.get_string('sort') };
        if (!_session)
            _session = { history: new History(opts), loaded: false, writable: false, loading: null };
        this._s = _session;
        this._history = _session.history;
        this._history.setMax(opts.max);
        this._history.setSort(opts.sort);

        this._watcher = new Watcher(
            (text, source) => this._change(() => this._history.addText(text, source)),
            (bytes, hash, w, h, source) => {
                this._store.saveImage(hash, bytes).then(ok => {
                    if (ok && this._history)
                        this._change(() => this._history.addImage(hash, w, h, source));
                });
            });
        this._watcher.pause(this._settings.get_boolean('paused'));

        this._indicator = new Indicator({
            history: this._history, settings: this._settings, store: this._store,
            copy: item => this._copy(item), save: () => this._save(),
            remove: item => this._change(() => this._history.remove(item.id)),
            clear: () => this._change(() => this._history.clear()),
        });
        Main.panel.addToStatusArea('clipora', this._indicator);

        this._settingsIds = [
            this._settings.connect('changed::history-size', () =>
                this._change(() => this._history.setMax(this._settings.get_uint('history-size')))),
            this._settings.connect('changed::sort', () => this._history.setSort(this._settings.get_string('sort'))),
            this._settings.connect('changed::paused', () => this._watcher.pause(this._settings.get_boolean('paused'))),
            this._settings.connect('changed::save-only-pinned', () => this._save()),
        ];

        Main.wm.addKeybinding('toggle-clipora', this._settings, Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this._indicator && this._indicator.menu.toggle());

        if (!_session.loaded && !_session.loading)
            _session.loading = this._load(_session);
    }

    /** First enable in this shell session: read history.json and merge anything copied meanwhile. */
    async _load(session) {
        const { state, json } = await new Store().load();
        if (session !== _session)
            return; // a newer session replaced this one
        const check = state === 'ok' ? History.check(json) : 'empty';
        if (state === 'ok' && check === 'invalid') {
            logError(new Error('history.json has an unexpected layout'), 'Clipora: keeping it as history.json.bad and starting empty');
            new Store().setAside();
        }
        const saved = check === 'ok' ? History.fromJSON(json, { max: this._settings ? this._settings.get_uint('history-size') : 100 })
            : new History();
        const fresh = session.history.items.slice().reverse(); // copied before the load finished, oldest first
        session.history._items = saved._items.concat(fresh.filter(f => !saved._items.some(s => s.id === f.id)));
        session.history._keys.clear();
        for (const f of fresh) // drop duplicates of things already in the saved history (keeps the saved entry)
            if (session.history._items.filter(i => i.kind === f.kind && (f.kind === 'text' ? i.text === f.text : i.hash === f.hash)).length > 1)
                session.history.remove(f.id);
        session.history.setMax(session.history._max);
        session.loaded = true;
        session.writable = state !== 'error'; // never overwrite a file we could not read
        session.loading = null;
        if (this._store) {
            this._store.pruneImages(() => session.history.imageHashesInUse());
            this._save();
            this._importOld();
        }
    }

    /** One-time import of gnome-clipboard's history, so switching to Clipora keeps what you had. */
    async _importOld() {
        if (!this._settings || this._settings.get_boolean('imported-gnome-clipboard'))
            return;
        const path = GLib.build_filenamev([GLib.get_user_cache_dir(), 'gnome-clipboard@b00f.github.io', 'history.json']);
        const old = await this._store.readJson(path);
        if (!this._settings)
            return;
        this._settings.set_boolean('imported-gnome-clipboard', true);
        if (!Array.isArray(old))
            return;
        const added = this._change(() => this._history.importOld(old));
        if (added)
            Main.notify('Clipora', `Imported ${added} item${added === 1 ? '' : 's'} from your old clipboard history (gnome-clipboard)`);
    }

    /** Apply a change to the history, delete image files it dropped, and save. */
    _change(fn) {
        if (!this._history)
            return null;
        const before = this._history.imageHashesInUse();
        const result = fn();
        const after = this._history.imageHashesInUse();
        for (const h of before)
            if (!after.has(h))
                this._store.deleteImage(h);
        this._save();
        return result;
    }

    _save() {
        if (this._s && this._s.loaded && this._s.writable && this._store)
            this._store.save(this._history.toJSON(this._settings.get_boolean('save-only-pinned')));
    }

    _copy(item) {
        const cb = St.Clipboard.get_default();
        const done = () => {
            this._history.touch(item.id);
            this._save();
            if (this._settings.get_boolean('notifications'))
                Main.notify('Clipora', item.kind === 'image' ? 'Image copied' : item.type === 'secret' ? 'Copied (hidden item)' : 'Copied');
        };
        if (item.kind === 'image') {
            this._store.loadImage(item.hash).then(bytes => {
                if (!this._watcher)
                    return;
                if (!bytes) {
                    Main.notify('Clipora', 'That image file is missing; removed it from history');
                    this._change(() => this._history.remove(item.id));
                    return;
                }
                this._watcher.expect(item.hash);
                cb.set_content(St.ClipboardType.CLIPBOARD, 'image/png', bytes);
                done();
            });
        } else {
            this._watcher.expect(item.text);
            cb.set_text(St.ClipboardType.CLIPBOARD, item.text);
            done();
        }
    }

    disable() {
        Main.wm.removeKeybinding('toggle-clipora');
        if (this._settingsIds)
            this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._settingsIds = null;
        if (this._watcher)
            this._watcher.destroy();
        this._watcher = null;
        if (this._indicator)
            this._indicator.destroy();
        this._indicator = null;
        if (this._store && this._s && this._s.loaded && this._s.writable)
            this._store.flush();
        this._store = null;
        this._history = null;
        this._s = null;
        this._settings = null;
    }
}

function init() {
    return new Extension();
}
