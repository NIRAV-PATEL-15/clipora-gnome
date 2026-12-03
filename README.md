# Clipora

A clean, keyboard-friendly **clipboard history** for the GNOME top bar. Press **Ctrl+Shift+2**, type a few letters,
and press **Enter**: whatever you copied earlier is back on your clipboard.

![Clipora: pinned items on top, then recent copies with type, source app and age](images/preview.png)

It's the sibling of [Authora](https://github.com/NIRAV-PATEL-15/authora-gnome), the 2FA authenticator for the top bar.

## Features
- **History** of everything you copy: text and screenshots and other images. 100 items by default, adjustable from 25 to 500.
- **Pinned items** stay at the top and are never removed.
- **Search** as you type. Order by **recent** or **most used**.
- **Each item shows what it is:** link, code, text, image (with thumbnail), colour (with a swatch), or secret.
  The second line shows the app you copied from and when.
- **Secrets are hidden.** Passwords, tokens and 6–8 digit codes show as `••••••••••••`. Copying still pastes the real text.
  Reveal one with 👁 or **Ctrl+R**.
- **Copying the same thing twice** moves it to the top instead of making a duplicate.
- **Pause recording** whenever you like.
- **Smooth:** saving and loading happen in the background, so the desktop never stutters.

## Requirements
- **GNOME Shell 42**, on Wayland or X11. This is Ubuntu 22.04, with either the default "Ubuntu" (Wayland) session or
  "Ubuntu on Xorg".
  - Check with `gnome-shell --version`; `echo $XDG_SESSION_TYPE` shows which session you're in.
- Nothing else to install.

## Install
**From a release** (no git needed):
```bash
wget https://github.com/NIRAV-PATEL-15/clipora-gnome/releases/latest/download/clipora@niravpatel15.zip
gnome-extensions install --force clipora@niravpatel15.zip
```

**From source:**
```bash
git clone https://github.com/NIRAV-PATEL-15/clipora-gnome.git
cd clipora-gnome
make install
```

Then:
1. Load it into GNOME Shell:
   - **Wayland** (Ubuntu's default): log out and log back in.
   - **X11** ("Ubuntu on Xorg"): press **Alt+F2**, type **`r`**, press **Enter**. Your windows stay open.
2. Enable it, first time only: `gnome-extensions enable clipora@niravpatel15`

The 📋 icon appears in the top bar.

`--force` lets the same command also update an existing install.

**Coming from gnome-clipboard?** Clipora imports its history automatically the first time it starts, keeping pinned
items, use counts and times, and shows a notification with the count. Then turn the old one off so the two don't both
record everything: `gnome-extensions disable gnome-clipboard@b00f.github.io`.
The old file (`~/.cache/gnome-clipboard@b00f.github.io/history.json`) is left as it was; delete it once you're happy.

**Uninstall:**
```bash
gnome-extensions uninstall clipora@niravpatel15
rm -rf ~/.local/share/clipora      # deletes your saved history
```

## Using it
| To… | Do this |
|---|---|
| Open or close | **Ctrl+Shift+2**, or click 📋 |
| Find something | Just type |
| Move | **↑ / ↓** |
| Copy it back | **Enter**, or click the item |
| Pin or unpin | **Ctrl+P**, or hover and click 📌 |
| Delete | **Delete**, or hover and click ✕ |
| Reveal a hidden secret | **Ctrl+R**, or 👁 |
| Close | **Esc** |
| Settings | ⚙ at the bottom |

**Settings:**
- history size (25–500);
- order (recent / most used);
- save only pinned items;
- hide secrets;
- notifications when copying;
- pause recording;
- clear history (pinned items stay).

**Change the shortcut** (it takes effect immediately):
```bash
gsettings --schemadir ~/.local/share/gnome-shell/extensions/clipora@niravpatel15/schemas \
  set org.gnome.shell.extensions.clipora toggle-clipora "['<Super>v']"
# turn it off: ... toggle-clipora "[]"     back to Ctrl+Shift+2: ... reset ... toggle-clipora
```

## Where your history lives
- **Text history:** `~/.local/share/clipora/history.json`
- **Images:** `~/.local/share/clipora/images/`

The folder and files are readable only by you.

**Privacy note:** like most clipboard managers, Clipora stores your history **unencrypted**. Hiding secrets only
changes what's shown on screen. If you copy sensitive things often:
- turn on **Save only pinned**, so everything else is forgotten when you log out;
- or **Pause recording** while you work with them;
- or delete single items.

**Limits:**
- Text items longer than 262,144 characters are kept truncated.
- Images over 8 MB are skipped, and at most 50 images are kept (the oldest unpinned go first).
- A damaged `history.json` is set aside as `history.json.bad` and history starts fresh.

## Troubleshooting
- **No 📋 icon:** load the new code (log out and in on Wayland, or Alt+F2 → `r` on X11). Then check
  `gnome-extensions info clipora@niravpatel15` and the logs:
  `journalctl --user -b -o cat /usr/bin/gnome-shell | grep -i clipora`.
- **Shortcut does nothing:** another app or extension may already use Ctrl+Shift+2. Pick another one (see above).

## Develop
```bash
make test          # logic and storage tests (plain gjs)
make check         # JavaScript syntax check
make test-wayland  # load the extension in a hidden Wayland-only GNOME Shell and check it enables cleanly
make install       # copy into ~/.local/share/gnome-shell/extensions
make zip           # build build/clipora@niravpatel15.zip for a release
```

**Layout:**
- `extension/extension.js`: wiring and shortcut
- `menu.js`, `row.js`, `settingsView.js`: the UI
- `watcher.js`: clipboard watching
- `store.js`: saving
- `history.js`, `classify.js`: the logic
- `tests/`: the tests

## License
MIT. See [LICENSE](LICENSE). Clipora is an independent implementation; it doesn't contain code from other clipboard
extensions.
