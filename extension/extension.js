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

class Extension {
    enable() {
        this._settings = ExtensionUtils.getSettings();
        this._store = new Store();
        this._history = new History({ max: this._settings.get_uint('history-size'), sort: this._settings.get_string('sort') });
        this._loaded = false;

        const save = () => {
            if (this._loaded)
                this._store.save(this._history.toJSON(this._settings.get_boolean('save-only-pinned')));
        };
        this._save = save;

        this._watcher = new Watcher(
            (text, source) => {
                this._history.addText(text, source);
                save();
            },
            (bytes, hash, w, h, source) => {
                this._store.saveImage(hash, bytes).then(ok => {
                    if (!ok || !this._history)
                        return;
                    const before = this._history.imageHashesInUse();
                    this._history.addImage(hash, w, h, source);
                    const after = this._history.imageHashesInUse();
                    for (const old of before)
                        if (!after.has(old))
                            this._store.deleteImage(old);
                    save();
                });
            });
        this._watcher.pause(this._settings.get_boolean('paused'));

        this._indicator = new Indicator({
            history: this._history, settings: this._settings, store: this._store,
            copy: item => this._copy(item), save, clear: () => {
                this._history.clear();
                this._store.pruneImages(this._history.imageHashesInUse());
                save();
            },
        });
        Main.panel.addToStatusArea('clipora', this._indicator);

        this._settingsIds = [
            this._settings.connect('changed::history-size', () => {
                this._history.setMax(this._settings.get_uint('history-size'));
                save();
            }),
            this._settings.connect('changed::sort', () => this._history.setSort(this._settings.get_string('sort'))),
            this._settings.connect('changed::paused', () => this._watcher.pause(this._settings.get_boolean('paused'))),
            this._settings.connect('changed::save-only-pinned', save),
        ];

        Main.wm.addKeybinding('toggle-menu', this._settings, Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this._indicator && this._indicator.menu.toggle());

        // Load saved history (async). Items copied before it finishes are merged in.
        this._store.load().then(json => {
            if (!this._history)
                return;
            const saved = History.fromJSON(json, { max: this._settings.get_uint('history-size'), sort: this._settings.get_string('sort') });
            const fresh = this._history.items;
            this._history._items = saved._items;
            for (const it of fresh.reverse()) {
                if (it.kind === 'text')
                    this._history.addText(it.text, it.source);
                else
                    this._history.addImage(it.hash, it.w, it.h, it.source);
            }
            this._loaded = true;
            this._store.pruneImages(this._history.imageHashesInUse());
            save();
        });
    }

    _copy(item) {
        const cb = St.Clipboard.get_default();
        if (item.kind === 'image') {
            this._store.loadImage(item.hash).then(bytes => {
                if (!bytes || !this._watcher)
                    return;
                this._watcher.expect(item.hash);
                cb.set_content(St.ClipboardType.CLIPBOARD, 'image/png', bytes);
            });
        } else {
            this._watcher.expect(item.text);
            cb.set_text(St.ClipboardType.CLIPBOARD, item.text);
        }
        this._history.touch(item.id);
        this._save();
        if (this._settings.get_boolean('notifications'))
            Main.notify('Clipora', item.kind === 'image' ? 'Image copied' : item.type === 'secret' ? 'Copied (hidden item)' : 'Copied');
    }

    disable() {
        Main.wm.removeKeybinding('toggle-menu');
        if (this._settingsIds)
            this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._settingsIds = null;
        if (this._watcher)
            this._watcher.destroy();
        this._watcher = null;
        if (this._indicator)
            this._indicator.destroy();
        this._indicator = null;
        if (this._store && this._loaded)
            this._store.flush();
        this._store = null;
        this._history = null;
        this._settings = null;
    }
}

function init() {
    return new Extension();
}
