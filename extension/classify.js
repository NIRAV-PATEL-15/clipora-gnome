'use strict';
// What kind of clipboard text is this? Drives the row icon, monospace font and masking.
// Pure logic: no Shell imports, so it runs under plain gjs in tests.

const COMMAND_WORDS = [
    'sudo', 'git', 'npm', 'npx', 'yarn', 'make', 'cd', 'ls', 'ssh', 'scp', 'kubectl', 'docker', 'podman', 'python', 'python3',
    'pip', 'pip3', 'node', 'cat', 'grep', 'curl', 'wget', 'apt', 'apt-get', 'systemctl', 'journalctl', 'chmod', 'chown',
    'cp', 'mv', 'mkdir', 'echo', 'export', 'gnome-extensions', 'gsettings', 'SELECT', 'INSERT', 'UPDATE', 'DELETE',
    'CREATE', 'ALTER', 'const', 'let', 'var', 'function', 'def', 'import', 'from', 'class', 'return', 'if', 'for', 'while',
];
const COMMAND = new RegExp(`^\\s*(${COMMAND_WORDS.join('|')})\\b`, 'i');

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
    const letter = /[A-Za-z]/.test(t), digit = /\d/.test(t);
    const symbol = /[^A-Za-z0-9]/.test(t), mixed = /[a-z]/.test(t) && /[A-Z]/.test(t);
    return letter && digit && (symbol || mixed);
}

function isCode(t) {
    if (/[{};|$`]|=>|&&|\|\||::|^\s*#!/.test(t) || COMMAND.test(t))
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
    const line = String(text).split('\n').map(l => l.trim()).find(l => l) || '';
    return line.length > 200 ? `${line.slice(0, 200)}…` : line;
}
