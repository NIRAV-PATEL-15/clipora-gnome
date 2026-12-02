'use strict';
// The drop-down body: search, Pinned/Recent list, footer; keyboard control; settings sub-view.
const { St, Clutter, GLib } = imports.gi;
const Util = imports.misc.util;
const Me = imports.misc.extensionUtils.getCurrentExtension();
const { Row } = Me.imports.row;
const { SettingsView } = Me.imports.settingsView;
const { fadeIn, flash } = Me.imports.anim;

const BATCH = 40;        // rows drawn at a time; more are added as you scroll (keeps opening instant)
const SEARCH_DELAY = 90; // ms of typing pause before filtering

var CliporaMenu = class CliporaMenu {
    /** ctx: { history, settings, store, copy(item), save(), remove(item), clear(), close() } */
    constructor(ctx) {
        this._ctx = ctx;
        this._rows = [];
        this._sel = 0;
        this._revealed = new Set();
        this._sources = new Set();
        this.actor = new St.BoxLayout({ vertical: true, style_class: 'clipora-panel', x_expand: true });

        this._search = new St.Entry({ style_class: 'clipora-search', hint_text: 'Search', can_focus: true, x_expand: true });
        this._search.set_primary_icon(new St.Icon({ icon_name: 'edit-find-symbolic', icon_size: 14, style_class: 'clipora-search-icon' }));
        this._search.clutter_text.connect('text-changed', () => {
            if (this._quiet)
                return;
            if (this._searchTimer)
                GLib.source_remove(this._searchTimer);
            this._searchTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SEARCH_DELAY, () => {
                this._searchTimer = 0;
                this._sel = 0;
                this.refresh();
                return GLib.SOURCE_REMOVE;
            });
        });
        this._search.clutter_text.connect('key-press-event', (_a, ev) => this._key(ev));

        this._list = new St.BoxLayout({ vertical: true, style_class: 'clipora-list', x_expand: true });
        this._scroll = new St.ScrollView({ style_class: 'clipora-scroll', hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC, overlay_scrollbars: true, x_expand: true });
        this._scroll.add_actor(this._list);
        this._scroll.vscroll.adjustment.connect('notify::value', adj => {
            if (adj.value + adj.page_size >= adj.upper - 80)
                this._more();
        });

        this._count = new St.Label({ style_class: 'clipora-foot-text', y_align: Clutter.ActorAlign.CENTER, x_expand: true });
        const hints = new St.Label({ text: '↵ copy   Ctrl P pin', style_class: 'clipora-foot-text', y_align: Clutter.ActorAlign.CENTER });
        this._pause = new St.Button({ style_class: 'clipora-ib', y_align: Clutter.ActorAlign.CENTER, accessible_name: 'Pause recording',
            child: new St.Icon({ icon_size: 14 }) });
        this._pause.connect('clicked', () => {
            const s = this._ctx.settings;
            s.set_boolean('paused', !s.get_boolean('paused'));
            this._syncFooter();
        });
        const gear = new St.Button({ style_class: 'clipora-ib', child: new St.Icon({ icon_name: 'emblem-system-symbolic', icon_size: 14 }),
            accessible_name: 'Settings', y_align: Clutter.ActorAlign.CENTER });
        gear.connect('clicked', () => this._showSettings());
        this._foot = new St.BoxLayout({ style_class: 'clipora-foot', x_expand: true });
        [this._count, hints, this._pause, gear].forEach(a => this._foot.add_child(a));

        this._main = new St.BoxLayout({ vertical: true, x_expand: true });
        [this._search, this._scroll, this._foot].forEach(a => this._main.add_child(a));
        this.actor.add_child(this._main);
        this._settingsView = null;
    }

    _later(ms, fn) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._sources.delete(id);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._sources.add(id);
    }

    /** Called when the menu opens. */
    open() {
        this._closeSettings();
        this._quiet = true; // clearing the search must not trigger a second refresh
        this._search.text = '';
        this._quiet = false;
        this._sel = 0;
        this._revealed.clear();
        this.refresh();
        fadeIn(this.actor);
        this._later(30, () => global.stage.set_key_focus(this._search.clutter_text));
    }

    refresh() {
        const { history, settings } = this._ctx;
        this._items = history.search(this._search.text);
        this._list.destroy_all_children();
        this._rows = [];
        this._drawn = 0;
        this._pinnedCount = this._items.filter(i => i.pinned).length;
        this._more();
        if (!this._items.length)
            this._list.add_child(new St.Label({ text: this._search.text ? 'Nothing matches' : 'Copy something: it shows up here',
                style_class: 'clipora-empty' }));
        this._select(Math.min(this._sel, this._rows.length - 1), false);
        this._syncFooter();
    }

    _syncFooter() {
        const { history, settings } = this._ctx;
        const all = history.items;
        const paused = settings.get_boolean('paused');
        this._count.text = paused ? 'Recording paused'
            : `${all.length} item${all.length === 1 ? '' : 's'} · ${all.filter(i => i.pinned).length} pinned`;
        this._pause.child.icon_name = paused ? 'media-playback-start-symbolic' : 'media-playback-pause-symbolic';
        this._pause.accessible_name = paused ? 'Resume recording' : 'Pause recording';
    }

    /** Draw the next batch of rows (called on refresh and when scrolling near the end). */
    _more() {
        if (!this._items || this._drawn >= this._items.length)
            return;
        const { settings } = this._ctx;
        const mask = settings.get_boolean('mask-secrets');
        const label = text => this._list.add_child(new St.Label({ text, style_class: 'clipora-section' }));
        const end = Math.min(this._items.length, this._drawn + BATCH);
        for (let i = this._drawn; i < end; i++) {
            const item = this._items[i];
            if (i === 0 && this._pinnedCount)
                label('PINNED');
            if (i === this._pinnedCount && this._items.length > this._pinnedCount)
                label(settings.get_string('sort') === 'used' ? 'MOST USED' : 'RECENT');
            const row = new Row(item, {
                masked: mask && item.type === 'secret' && !this._revealed.has(item.id),
                imagePath: h => this._ctx.store.imagePath(h),
                onCopy: r => this._copy(r),
                onPin: it => this._pin(it),
                onDelete: it => this._delete(it),
                onReveal: it => this._reveal(it),
            });
            row.actor.connect('notify::hover', () => {
                if (row.actor.hover)
                    this._select(this._rows.indexOf(row), false);
            });
            this._rows.push(row);
            this._list.add_child(row.actor);
        }
        this._drawn = end;
    }

    _select(i, scroll = true) {
        if (i < 0 || !this._rows.length)
            return;
        this._rows.forEach((r, j) => r.setSelected(j === i));
        this._sel = i;
        if (scroll)
            Util.ensureActorVisibleInScrollView(this._scroll, this._rows[i].actor);
    }

    _key(ev) {
        const sym = ev.get_key_symbol();
        const ctrl = (ev.get_state() & Clutter.ModifierType.CONTROL_MASK) !== 0;
        const row = this._rows[this._sel];
        if (sym === Clutter.KEY_Down) {
            if (this._sel >= this._rows.length - 2)
                this._more();
            this._select(Math.min(this._sel + 1, this._rows.length - 1));
            return Clutter.EVENT_STOP;
        }
        if (sym === Clutter.KEY_Up) {
            this._select(Math.max(this._sel - 1, 0));
            return Clutter.EVENT_STOP;
        }
        if ((sym === Clutter.KEY_Return || sym === Clutter.KEY_KP_Enter) && row) {
            this._copy(row);
            return Clutter.EVENT_STOP;
        }
        if (sym === Clutter.KEY_Delete && row && !this._search.text) {
            this._delete(row.item);
            return Clutter.EVENT_STOP;
        }
        if (ctrl && (sym === Clutter.KEY_p || sym === Clutter.KEY_P) && row) {
            this._pin(row.item);
            return Clutter.EVENT_STOP;
        }
        if (ctrl && (sym === Clutter.KEY_r || sym === Clutter.KEY_R) && row && row.item.type === 'secret') {
            this._reveal(row.item);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _copy(row) {
        flash(row.actor);
        this._ctx.copy(row.item);
        this._later(160, () => this._ctx.close());
    }

    _pin(item) {
        this._ctx.history.togglePin(item.id);
        this._ctx.save();
        this.refresh();
    }

    _delete(item) {
        this._ctx.remove(item);
        this.refresh();
    }

    _reveal(item) {
        if (this._revealed.has(item.id))
            this._revealed.delete(item.id);
        else
            this._revealed.add(item.id);
        this.refresh();
    }

    _showSettings() {
        this._main.hide();
        this._settingsView = new SettingsView({
            settings: this._ctx.settings,
            onBack: () => {
                this._closeSettings();
                this.refresh();
                global.stage.set_key_focus(this._search.clutter_text);
            },
            onClear: () => this._ctx.clear(),
        });
        this.actor.add_child(this._settingsView.actor);
        fadeIn(this._settingsView.actor, 150);
    }

    _closeSettings() {
        if (this._settingsView) {
            this._settingsView.destroy();
            this._settingsView = null;
        }
        this._main.show();
    }

    destroy() {
        if (this._searchTimer)
            GLib.source_remove(this._searchTimer);
        this._searchTimer = 0;
        for (const id of this._sources)
            GLib.source_remove(id);
        this._sources.clear();
        this.actor.destroy();
    }
};
