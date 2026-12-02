'use strict';
// What kind of clipboard text is this? Drives the row icon, monospace font and masking.
// Pure logic: no Shell imports, so it runs under plain gjs in tests.

// Lowercase shell commands that are never ordinary English words (matched case-sensitively).
const SHELL = [
    'sudo', 'git', 'npm', 'npx', 'yarn', 'pnpm', 'cd', 'ls', 'ssh', 'scp', 'kubectl', 'docker', 'podman', 'python', 'python3',
    'pip', 'pip3', 'node', 'grep', 'curl', 'wget', 'apt', 'apt-get', 'systemctl', 'journalctl', 'chmod', 'chown', 'mkdir',
    'echo', 'export', 'gnome-extensions', 'gsettings', 'rsync', 'tar', 'unzip', 'gjs', 'glib-compile-schemas',
];
const SHELL_RE = new RegExp(`^(${SHELL.join('|')})(\\s|$)`);
// Commands that are also English words: code only with a flag, path or file-like argument.
const WEAK_RE = /^(cat|cp|mv|find|sort|head|tail|kill|less|more|touch|diff|source)\s+(-|[~./]|\S*[./]\S*)/;
const CODE_LINE = [
    /^make(\s+[a-z0-9_.-]+)?\s*$/,                          // make, make test
    /^(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH)\s/, // SQL keywords are written in capitals
    /^(const|let|var)\s+[\w$]+\s*=/,
    /^(function|def)\s+[\w$]+\s*\(/,
    /^import\s+[\w{*]/,
    /^from\s+[\w.]+\s+import\s/,
    /^class\s+\w+\s*[:({]/,
];

function isColour(t) {
    return /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t) ||
        /^(rgb|rgba|hsl|hsla)\(\s*[\d.]+%?\s*[, ]\s*[\d.]+%?\s*[, ]\s*[\d.]+%?\s*([,/]\s*[\d.]+%?\s*)?\)$/i.test(t);
}

/** One "word" that looks like a password, token or 2FA code. Shown masked; copying still uses the real text. */
function isSecret(t) {
    if (/\s/.test(t))
        return false;
    if (/^\d{6,8}$/.test(t))
        return true;
    if (t.length < 10 || t.length > 128)
        return false;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^[~./]/.test(t))
        return false; // URLs and file paths
    if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(t))
        return false; // e-mail addresses
    return /[A-Za-z]/.test(t) && /\d/.test(t); // spec: one word, 10-128 characters, letters and digits
}

function isCode(t) {
    if (/[{};|$`]|=>|&&|\|\||::|^\s*#!/.test(t))
        return true;
    const first = t.split('\n')[0].trim();
    if (SHELL_RE.test(first) || WEAK_RE.test(first) || CODE_LINE.some(re => re.test(first)))
        return true;
    const lines = t.split('\n');
    return lines.length > 2 && lines.slice(1).some(l => /^( {2,}|\t)\S/.test(l));
}

/** 'link' | 'colour' | 'secret' | 'code' | 'text' */
function classify(text) {
    const t = String(text).trim();
    if (/^https?:\/\/\S+$/i.test(t))
        return 'link';
    if (isColour(t))
        return 'colour';
    if (isSecret(t))
        return 'secret';
    if (isCode(t))
        return 'code';
    return 'text';
}

/** First non-empty line, trimmed, at most 200 characters (for the row's first line). */
function preview(text) {
    const line = String(text).slice(0, 4096).split('\n').map(l => l.trim()).find(l => l) || '';
    return line.length > 200 ? `${line.slice(0, 200)}…` : line;
}
