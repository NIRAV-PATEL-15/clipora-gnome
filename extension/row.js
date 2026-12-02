'use strict';
// One history row: type square, two lines of text, hover actions (pin, reveal, delete).
const { St, Clutter, Gio } = imports.gi;
const Me = imports.misc.extensionUtils.getCurrentExtension();
const { preview } = Me.imports.classify;

const TYPE_LABEL = { link: 'Link', colour: 'Colour', secret: 'Secret', code: 'Code', text: 'Text', image: 'Image' };
const TYPE_ICON = {
    link: 'insert-link-symbolic', secret: 'changes-prevent-symbolic', code: 'utilities-terminal-symbolic',
    text: 'format-justify-left-symbolic', image: 'image-x-generic-symbolic',
};
const MASK = '••••••••••••';

function age(ms, now = Date.now()) {
    const s = Math.max(0, Math.floor((now - ms) / 1000));
    if (s < 60)
        return 'now';
    if (s < 3600)
        return `${Math.floor(s / 60)} min`;
    if (s < 86400)
        return `${Math.floor(s / 3600)} h`;
    return `${Math.floor(s / 86400)} d`;
}

function iconButton(name, tooltip, onClick) {
    const b = new St.Button({
        style_class: 'clipora-ib', can_focus: false, reactive: true, track_hover: true, accessible_name: tooltip,
        child: new St.Icon({ icon_name: name, icon_size: 14 }),
    });
    b.connect('clicked', () => onClick());
    return b;
}

var Row = class Row {
    /** opts: { masked, imagePath(hash), onCopy, onPin, onDelete, onReveal } */
    constructor(item, opts) {
        this.item = item;
        const masked = opts.masked;

        const square = new St.Bin({ style_class: 'clipora-ic', y_align: Clutter.ActorAlign.START });
        if (item.type === 'colour') {
            square.set_child(new St.Widget({ style_class: 'clipora-swatch', style: `background-color: ${item.text.trim()};`,
                x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, x_expand: false, y_expand: false }));
        } else if (item.kind === 'image') {
            let child;
            try {
                child = new St.Icon({ gicon: new Gio.FileIcon({ file: Gio.File.new_for_path(opts.imagePath(item.hash)) }),
                    icon_size: 28, style_class: 'clipora-thumb' });
            } catch (e) {
                child = new St.Icon({ icon_name: TYPE_ICON.image, icon_size: 14 });
            }
            square.set_child(child);
        } else {
            square.set_child(new St.Icon({ icon_name: TYPE_ICON[item.type] || TYPE_ICON.text, icon_size: 14 }));
        }

        const mono = item.type === 'code' || item.type === 'secret';
        const first = item.kind === 'image' ? `Image ${item.w}×${item.h}` : masked ? MASK : preview(item.text);
        this._l1 = new St.Label({ text: first, style_class: `clipora-l1${mono ? ' mono' : ''}` });
        const bits = [TYPE_LABEL[item.type] || 'Text'];
        if (item.source)
            bits.push(item.source);
        bits.push(age(item.lastUsed));
        if (item.truncated)
            bits.push('truncated');
        const l2 = new St.Label({ text: bits.join(' · '), style_class: 'clipora-l2' });
        const text = new St.BoxLayout({ vertical: true, x_expand: true, style_class: 'clipora-text' });
        text.add_child(this._l1);
        text.add_child(l2);

        this._acts = new St.BoxLayout({ style_class: 'clipora-acts', y_align: Clutter.ActorAlign.CENTER, opacity: 0 });
        const pin = iconButton('view-pin-symbolic', item.pinned ? 'Unpin' : 'Pin', () => opts.onPin(item));
        if (item.pinned)
            pin.add_style_class_name('on');
        this._acts.add_child(pin);
        if (item.type === 'secret')
            this._acts.add_child(iconButton('view-reveal-symbolic', 'Reveal', () => opts.onReveal(item)));
        this._acts.add_child(iconButton('window-close-symbolic', 'Delete', () => opts.onDelete(item)));

        const line = new St.BoxLayout({ style_class: 'clipora-line', x_expand: true });
        [square, text, this._acts].forEach(a => line.add_child(a));
        this.actor = new St.Button({ style_class: 'clipora-row', child: line, x_expand: true, reactive: true,
            track_hover: true, can_focus: false });
        this.actor.connect('clicked', () => opts.onCopy(this));
        this.actor.connect('notify::hover', () => this._sync());
        this._selected = false;
    }

    setSelected(s) {
        this._selected = s;
        if (s)
            this.actor.add_style_pseudo_class('selected');
        else
            this.actor.remove_style_pseudo_class('selected');
        this._sync();
    }

    _sync() {
        this._acts.opacity = this._selected || this.actor.hover ? 255 : 0;
    }
};
