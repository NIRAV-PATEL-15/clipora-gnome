# Clipora: Design

## Intent
A clipboard history manager for the GNOME top bar. It has the features of gnome-clipboard (which the user runs today),
with a new, modern and minimal UI and a keyboard shortcut, which gnome-clipboard lacks. It is the user's own project:
new code, MIT license. Only the *features* are copied; no gnome-clipboard (GPL-3.0) code may be reused.
It is the sibling of Authora for GNOME and shares its quality bar: smooth, never blocks the shell, tested.

## Target
- **Platform:** GNOME Shell 42 on Wayland and X11 (Ubuntu 22.04). Legacy `imports` API, like Authora for GNOME.
- **UUID and repo:** UUID `clipora@niravpatel15`; repo `NIRAV-PATEL-15/clipora-gnome` (public); MIT license.
- **No helper process:** pure GJS. The clipboard history isn't treated as secret, as the user decided.

## Look (approved)
Direction 3, "Refined drop-down", from `2026-12-02-clipora-mockup.html` (section 3). The user approved this
screenshot as "perfect".
- **Indicator:** a 📋-style clipboard icon in the top bar. The menu is a ~360 px dark glass panel with 14 px corners.
- **Search box at the top,** focused when the menu opens.
- **Pinned section first, then Recent,** each with a small uppercase grey label. Pinned items always stay on top.
- **Each row:**
  - a 28 px rounded square with a monochrome type icon (link, code, secret/lock, text, image); a colour item shows a
    real colour swatch instead;
  - line 1: a one-line preview, monospace for code and secrets;
  - line 2, grey: "Type · Source app · age" (e.g. "Code · Terminal · 2 min").
- **Hover or keyboard-selected row:** a subtle highlight, plus 📌 pin/unpin and ✕ delete icons on the right. Secret rows
  also get a 👁 reveal icon.
- **Scrollbar:** thin overlay only, with a slim rounded grey thumb and no visible track.
- **Footer:** "N items · M pinned" plus key hints (↵ copy, Ctrl P pin), and a ⚙ entry for Settings.
- **Colour:** neutral monochrome, no rainbow. Animations: a fade/drop on open and a short flash when an item is copied.

## Features
1. **Recording.** Watch the CLIPBOARD selection (`Meta.Selection` `owner-changed`) and store new **text** and
   **images** (`image/png`).
   - The source app is the focused app at the moment of the change (`Shell.WindowTracker`).
   - Re-copying an existing item, including one copied from Clipora, moves it to the top and bumps its use count.
     It is never duplicated.
2. **History.** Default 100 items, settable to 25, 50, 100, 200 or 500. The oldest *unpinned* items are dropped first.
   **Clear history** keeps pinned items.
3. **Pick to copy.** Click, or Enter, copies the item back to the clipboard (text, or image content) and closes the menu.
4. **Pin and unpin, delete.** Pinned items are never trimmed.
5. **Search.** Live filter on the text (images match "image" or their source app).
6. **Sort.** Recent (default) or Most used; pinned items stay on top either way.
7. **Type detection.**
   - link: `^https?://`;
   - colour: `#rgb`/`#rrggbb`/`rgb()`/`hsl()`;
   - secret: one word, 10–128 characters, with letters and digits, not a URL; or a 6–8 digit code;
   - code: shell/SQL/JSON-like heuristics: `{}`, `;`, `|`, `$`, `=>`, a leading command word, or several lines with
     indentation;
   - image;
   - otherwise text.
8. **Masking.** Secrets show as ••••••••••••. 👁 or Ctrl+R reveals one; copying always uses the real text.
   A setting turns masking off.
9. **Pause recording.** A setting and a footer toggle.
10. **Keyboard.**
    - Ctrl+Shift+2 toggles the menu (GSettings `toggle-menu`, changeable like Authora's).
    - Type to search; ↑/↓ move; Enter copies; Delete removes; Ctrl+P pins; Ctrl+R reveals; Esc closes.
11. **Notifications** when copying from Clipora. Off by default, as in gnome-clipboard.
12. **Settings sub-view inside the menu:** history size, sort, save only pinned, masking, notifications, pause, and the
    current shortcut (read-only).

## Persistence
- **Data folder:** `~/.local/share/clipora/` (0700).
  - `history.json` (0600): items with id, type, text, created, lastUsed, uses, pinned, source.
  - `images/<sha256>.png` (0600).
- **"Save only pinned"** (off by default, as in gnome-clipboard) keeps unpinned items in memory only.
- **All file I/O is asynchronous** (Gio `replace_contents_async` / `load_contents_async`). Writes are debounced
  (~500 ms) and atomic (temp file + rename). Unknown or invalid entries in `history.json` are skipped; a corrupt file is
  renamed `history.json.bad` and history starts empty.
- **Limits:** text items over 256 KB are stored truncated to 256 KB with a "truncated" mark; images over 8 MB are
  skipped; at most 50 images. Images are stored once, deduplicated by hash.

## Non-goals
- Sync, cloud, PRIMARY selection, rich text or HTML, files, and GNOME 43+.
- Integration with Authora: the user decided against special handling for passwords.

## Anti-goals
- Any stutter in the shell: no synchronous file I/O and no hashing big images on the main loop (`GLib.compute_checksum_for_bytes`
  is fast, but run it only on new image copies).
- Reusing gnome-clipboard code.
- Losing pinned items.

## Testing
- **Logic modules** (classifier, history model: add, dedupe, trim, pin, sort, search; serialisation) have no Shell
  imports and run under plain `gjs` in `tests/logic_test.js`.
- **`make test-wayland`:** the same headless Wayland-only sandbox approach as Authora. The extension must report
  ENABLED with no errors.
- **Manual check by the user** on the real desktop.

## Approaches considered
1. Fork gnome-clipboard: rejected; GPL, their design.
2. New pure-GJS extension (chosen).
3. Shelf or palette UIs: shown, and the user picked the refined drop-down.

## Calls made by the designer (the user can override)
Images and source-app tracking included (the approved mockup shows both); the masking rules above; the limits above;
notifications off by default; history size choices; Ctrl+R to reveal.
