'use strict';
// Watches the CLIPBOARD selection and reports new text or PNG images, with the app that was focused.
const { GLib, Meta, Shell, St } = imports.gi;

var MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const TEXT_TYPES = ['text/plain;charset=utf-8', 'UTF8_STRING', 'text/plain', 'STRING', 'TEXT'];

/** PNG width/height from the IHDR header, without decoding the image. */
function pngSize(bytes) {
    const d = bytes.get_data();
    if (!d || d.length < 24 || d[0] !== 0x89 || d[1] !== 0x50 || d[2] !== 0x4e || d[3] !== 0x47)
        return null;
    const be = o => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
    return { w: be(16), h: be(20) };
}

var Watcher = class Watcher {
    /** onText(text, source), onImage(bytes, hash, w, h, source) */
    constructor(onText, onImage) {
        this._onText = onText;
        this._onImage = onImage;
        this._paused = false;
        this._expect = null; // what Clipora itself just put on the clipboard
        this._clipboard = St.Clipboard.get_default();
        this._selection = global.display.get_selection();
        this._id = this._selection.connect('owner-changed', (_s, type) => {
            if (type === Meta.SelectionType.SELECTION_CLIPBOARD)
                this._changed();
        });
    }

    pause(p) {
        this._paused = !!p;
        this._expect = null;
    }

    /** Clipora is about to set the clipboard to this text/hash: don't record it as a new copy. */
    expect(key) {
        this._expect = key;
        this._expectAt = GLib.get_monotonic_time();
    }

    _source() {
        const app = Shell.WindowTracker.get_default().focus_app;
        return app ? app.get_name() : '';
    }

    _changed() {
        if (this._paused || !this._id)
            return;
        const source = this._source();
        const types = this._clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD) || [];
        if (types.includes('image/png')) {
            this._clipboard.get_content(St.ClipboardType.CLIPBOARD, 'image/png', (_c, bytes) => {
                if (!this._id || !bytes || !bytes.get_size() || bytes.get_size() > MAX_IMAGE_BYTES)
                    return;
                const size = pngSize(bytes);
                if (!size)
                    return;
                const hash = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
                if (this._consumeExpected(hash))
                    return;
                this._onImage(bytes, hash, size.w, size.h, source);
            });
            return;
        }
        if (!types.some(t => TEXT_TYPES.includes(t)))
            return;
        this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, text) => {
            if (!this._id || typeof text !== 'string' || !text.trim())
                return;
            if (this._consumeExpected(text))
                return;
            this._onText(text, source);
        });
    }

    _consumeExpected(key) {
        const fresh = this._expect !== null && GLib.get_monotonic_time() - this._expectAt < 3_000_000; // 3 s
        if (fresh && this._expect === key) {
            this._expect = null;
            return true;
        }
        if (!fresh)
            this._expect = null;
        return false;
    }

    destroy() {
        if (this._id)
            this._selection.disconnect(this._id);
        this._id = 0;
    }
};
