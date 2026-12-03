'use strict';
// Settings inside the drop-down: history size, sort, save-only-pinned, masking, notifications, pause, shortcut, clear.
const { St, Clutter } = imports.gi;

const SIZES = [25, 50, 100, 200, 500];

function shortcutText(settings) {
    const a = settings.get_strv('toggle-clipora')[0];
    if (!a)
        return 'None';
    const names = { Control: 'Ctrl', Primary: 'Ctrl', Alt: 'Alt', Super: 'Super', Shift: 'Shift' };
    const mods = [...a.matchAll(/<([^>]+)>/g)].map(m => names[m[1]] || m[1]);
    const key = a.replace(/<[^>]+>/g, '');
    return [...mods, key.length === 1 ? key.toUpperCase() : key].join('+');
}

var SettingsView = class SettingsView {
    /** ctx: { settings, onBack(), onClear() } */
    constructor(ctx) {
        const s = ctx.settings;
        this.actor = new St.BoxLayout({ vertical: true, style_class: 'clipora-settings', x_expand: true });
        const back = new St.Button({ label: '‹  Settings', style_class: 'clipora-back', x_align: Clutter.ActorAlign.START });
        back.connect('clicked', () => ctx.onBack());
        this.actor.add_child(back);

        const row = (title, sub, control) => {
            const line = new St.BoxLayout({ style_class: 'clipora-setting', x_expand: true });
            const t = new St.BoxLayout({ vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER });
            t.add_child(new St.Label({ text: title, style_class: 'clipora-l1' }));
            if (sub)
                t.add_child(new St.Label({ text: sub, style_class: 'clipora-l2' }));
            line.add_child(t);
            line.add_child(control);
            this.actor.add_child(line);
        };
        const chip = (labelFn, onClick) => {
            const b = new St.Button({ style_class: 'clipora-chip', y_align: Clutter.ActorAlign.CENTER, label: labelFn() });
            b.connect('clicked', () => {
                onClick();
                b.label = labelFn();
            });
            return b;
        };
        const toggle = key => chip(() => (s.get_boolean(key) ? 'On' : 'Off'), () => s.set_boolean(key, !s.get_boolean(key)));

        row('History size', 'Pinned items are always kept', chip(() => `${s.get_uint('history-size')} items`, () => {
            const i = SIZES.indexOf(s.get_uint('history-size'));
            s.set_uint('history-size', SIZES[(i + 1) % SIZES.length]);
        }));
        row('Order', 'Unpinned items', chip(() => (s.get_string('sort') === 'used' ? 'Most used' : 'Recent'),
            () => s.set_string('sort', s.get_string('sort') === 'used' ? 'recent' : 'used')));
        row('Save only pinned', 'Others are forgotten on restart', toggle('save-only-pinned'));
        row('Hide secrets', 'Passwords, tokens and codes show as dots', toggle('mask-secrets'));
        row('Notifications', 'When copying from Clipora', toggle('notifications'));
        row('Pause recording', 'Stop saving new copies', toggle('paused'));
        row('Shortcut', 'Change with gsettings (see README)',
            new St.Label({ text: shortcutText(s), style_class: 'clipora-kbd', y_align: Clutter.ActorAlign.CENTER }));

        let armed = false;
        const clear = new St.Button({ label: 'Clear history', style_class: 'clipora-danger', x_align: Clutter.ActorAlign.START });
        clear.connect('clicked', () => {
            if (!armed) {
                armed = true;
                clear.label = 'Click again to clear (pinned items stay)';
                return;
            }
            ctx.onClear();
            clear.label = 'Cleared';
        });
        this.actor.add_child(clear);
    }

    destroy() {
        this.actor.destroy();
    }
};
