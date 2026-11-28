#!/usr/bin/env bash
# H2, the command half: refuse forbidden commands before they run (#111, D10).
#
# This is a string analyser. It never executes the command it is judging, and
# the only thing it does run is git, against a path it resolved itself, to ask
# which branch a checkout is on.
#
# Fail-closed by construction (D7): the guards below all exit 2, an unexpected
# abort exits 2 through the trap, and every undecidable shape (a quote,
# substitution or block comment left open, a substitution in command position,
# a heredoc whose delimiter never comes, a non-literal string handed to
# eval/bash -c/cmd /c/powershell, an encoded command that does not decode,
# nesting deeper than the analyser goes) exits 2 as well. Nothing on the verdict path swallows a non-zero status.
#
# What it takes apart before judging (#838): command substitution `$(...)` and
# backticks, inside double quotes and unquoted heredocs too; `$'...'`; line
# continuations; eval and `sh/bash -c`; `cmd /c`; `powershell`/`pwsh`
# -Command and -EncodedCommand; Invoke-Expression; sudo, env, xargs,
# find -exec and the other wrappers in WRAPPERS; shell keywords such as
# `then` and `do`. What it deliberately leaves alone is printed in LIMITS
# below, and agent-hook-contract.mdx carries the same list.
set -uo pipefail

EXIT_BLOCK=2
# D7 wants any *unexpected* end to become a block. An ERR trap is the wrong
# tool for that without `set -e`: it fires on every non-zero command, so an
# ordinary failing test would refuse a harmless command. A sentinel set
# immediately before each intended exit tells the two apart.
FINISHED=0
on_exit() {
  local rc=$?
  if [ "$FINISHED" != "1" ]; then
    printf 'BLOCK: checker aborted unexpectedly\n' >&2
    hc_cleanup 2>/dev/null
    exit 2
  fi
  hc_cleanup 2>/dev/null
  exit "$rc"
}

HERE=$(cd "$(dirname "$0")" && pwd)

command -v node >/dev/null 2>&1 || {
  printf 'BLOCK: node is not available, so this command cannot be judged\n' >&2; exit "$EXIT_BLOCK"; }
for lib in "$HERE/lib/hook-payload.mjs" "$HERE/lib/hook-common.sh"; do
  [ -r "$lib" ] || {
    printf 'BLOCK: %s is missing or unreadable, so this command cannot be judged\n' "$lib" >&2
    exit "$EXIT_BLOCK"; }
done
. "$HERE/lib/hook-common.sh"
hc_init
trap on_exit EXIT

payload=$(cat)
if ! printf '%s' "$payload" | node "$HERE/lib/hook-payload.mjs" --event PreToolUse \
     > "$HC_BUFFER_DIR/records" 2>"$HC_BUFFER_DIR/perr"; then
  emit_err "BLOCK: payload 無法解析，本次命令不判為通過（$(cat "$HC_BUFFER_DIR/perr" 2>/dev/null | head -1)）"
  FINISHED=1; hc_flush; exit "$EXIT_BLOCK"
fi

CWD=""; COMMAND=""; HAS_COMMAND=0
hc_read_nul_list RECS < "$HC_BUFFER_DIR/records"
for rec in ${RECS+"${RECS[@]}"}; do
  name="${rec%%$'\x1F'*}"; value="${rec#*$'\x1F'}"
  case "$name" in
    cwd)          CWD="$value" ;;
    tool_command) COMMAND="$value"; HAS_COMMAND=1 ;;
  esac
done

# Every PreToolUse payload the reader accepts carries cwd, so a successful
# reader that handed back no cwd did not do its job. Before this guard that
# case fell through to the line below and was read as "no command field":
# on Windows the reader's entry-point test never matched, node exited 0 with
# no records, and `rm -rf` was allowed. Without cwd, "no command" is not a
# finding this checker can trust.
if [ -z "$CWD" ]; then
  emit_err "BLOCK: payload 讀取器沒有回傳 cwd，無法確認這次呼叫有沒有命令，本次命令不判為通過"
  FINISHED=1; hc_flush; exit "$EXIT_BLOCK"
fi

# No command field means this call is not the command half's business.
[ "$HAS_COMMAND" = "1" ] || { FINISHED=1; hc_flush; exit 0; }

REPO=$(git -C "$CWD" rev-parse --show-toplevel 2>/dev/null)
if [ -z "$REPO" ]; then
  emit_err "BLOCK: 無法從 $CWD 定位 git repo，本次命令不判為通過"
  FINISHED=1; hc_flush; exit "$EXIT_BLOCK"
fi

read -r -d '' ANALYSE_JS <<'JS'
// Decides whether one command string is forbidden. Pure analysis: the command
// is never executed. `git symbolic-ref` is the one thing spawned, and only
// against a path resolved here, passed as argv so no shell sees it.
//
// Three small lexers (bash, cmd, PowerShell) turn text into commands. What a
// command hands on to be run - `$(...)`, backticks, `eval`, `bash -c`,
// `cmd /c`, `powershell -Command`/`-EncodedCommand`, `Invoke-Expression`, and
// the wrappers `sudo`/`env`/`xargs`/`find -exec`/... - is analysed again, to
// at most MAX_DEPTH levels. Whatever a lexer cannot take apart is undecidable,
// and undecidable blocks.
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
// Both inputs arrive as files, not argv. Git Bash rewrites an argument that
// starts with `/` into a Windows path before node sees it, so `/bin/rm -rf x`
// passed as argv reached the analyser as `C:/Program Files/Git/usr/bin/rm
// -rf x`, whose first word is `C:/Program`. A file's content is never touched.
const [repoFile, sourceFile] = process.argv.slice(2);
const repo = readFileSync(repoFile, 'utf8');
const source = readFileSync(sourceFile, 'utf8');

const findings = [];
const block = (rule, detail) => findings.push(['BLOCK', rule, detail]);
const undecidable = (detail) => findings.push(['UNDECIDABLE', '', detail]);
const HR10 = 'AGENTS.md 硬性規則 10';
const MAX_DEPTH = 8;

class ParseError extends Error {}
const QUOTE = '引號不成對，無法切詞';

// ── Region readers for the bash lexer ────────────────────────────────

// $'...': bash decodes these escapes, so `$'\x72m' -rf x` is rm.
function readAnsiC(text, start) {
  const simple = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r',
    t: '\t', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
  let out = '';
  for (let j = start; j < text.length;) {
    const c = text[j];
    if (c === "'") return { value: out, end: j + 1 };
    if (c !== '\\') { out += c; j += 1; continue; }
    const e = text[j + 1];
    if (e === undefined) break;
    let m;
    if (Object.hasOwn(simple, e)) { out += simple[e]; j += 2; continue; }
    if ((m = /^[0-7]{1,3}/.exec(text.slice(j + 1, j + 4)))) {
      out += String.fromCharCode(parseInt(m[0], 8) & 0xff); j += 1 + m[0].length; continue;
    }
    const hex = { x: 2, u: 4, U: 8 }[e];
    if (hex && (m = new RegExp(`^[0-9A-Fa-f]{1,${hex}}`).exec(text.slice(j + 2, j + 2 + hex)))) {
      const cp = parseInt(m[0], 16);
      out += cp <= 0x10ffff ? String.fromCodePoint(cp) : '\uFFFD'; j += 2 + m[0].length; continue;
    }
    if (e === 'c' && text[j + 2] !== undefined) {
      out += String.fromCharCode(text[j + 2].toUpperCase().charCodeAt(0) & 0x1f); j += 3; continue;
    }
    out += `\\${e}`; j += 2;
  }
  throw new ParseError(QUOTE);
}

// `...`: inside, a backslash escapes only ` $ and \.
function readBacktick(text, start) {
  let inner = '';
  for (let k = start; k < text.length; k += 1) {
    const d = text[k];
    if (d === '\\' && k + 1 < text.length && '`$\\'.includes(text[k + 1])) { inner += text[k + 1]; k += 1; continue; }
    if (d === '`') return { inner, end: k + 1 };
    inner += d;
  }
  throw new ParseError('反引號沒有成對，無法切詞');
}

// Index just past the quoted region that opens at text[j].
function skipQuoted(text, j) {
  const c = text[j];
  if (c === "'") { const e = text.indexOf("'", j + 1); if (e < 0) throw new ParseError(QUOTE); return e + 1; }
  if (c === '$') return readAnsiC(text, j + 2).end;
  if (c === '`') return readBacktick(text, j + 1).end;
  for (let k = j + 1; k < text.length;) {
    const d = text[k];
    if (d === '\\') { k += 2; continue; }
    if (d === '"') return k + 1;
    if (d === '$' && text[k + 1] === '(') { k = dollarParen(text, k).end; continue; }
    if (d === '$' && text[k + 1] === '{') { k = matchBrace(text, k + 1) + 1; continue; }
    if (d === '`') { k = readBacktick(text, k + 1).end; continue; }
    k += 1;
  }
  throw new ParseError(QUOTE);
}

// The delimiter word of a heredoc operator, read from just after `<<`. Any
// quoting makes the body prose; `$'..'` and `$".."` count as quoting, with
// the `$` dropped, as bash reads them.
function readHeredocDelim(text, i) {
  let strip = false, delim = '', quoted = false;
  if (text[i] === '-') { strip = true; i += 1; }
  while (text[i] === ' ' || text[i] === '\t') i += 1;
  while (i < text.length && !/[\s;&|()<>]/.test(text[i])) {
    let ch = text[i];
    if (ch === '$' && text[i + 1] === "'") { const r = readAnsiC(text, i + 2); delim += r.value; quoted = true; i = r.end; continue; }
    if (ch === '$' && text[i + 1] === '"') { i += 1; ch = '"'; }
    if (ch === "'" || ch === '"') {
      const e = text.indexOf(ch, i + 1);
      if (e < 0) throw new ParseError(QUOTE);
      delim += text.slice(i + 1, e); quoted = true; i = e + 1; continue;
    }
    if (ch === '\\') { delim += text[i + 1] ?? ''; quoted = true; i += 2; continue; }
    delim += ch; i += 1;
  }
  if (!delim) throw new ParseError('heredoc 沒有結束標記，無法切詞');
  return { heredoc: { delim, quoted, strip }, end: i };
}

// Skips the bodies of the pending heredocs, which start at pos; each runs
// through the line equal to its delimiter. A delimiter that never comes is
// undecidable: guessing where the body ends could hide the next command.
// Inside $(...), bash 3.2 also ends a body at the delimiter followed by `)`
// while later versions do not; that line is undecidable rather than a guess.
function skipHeredocBodies(text, pos, pending, onBody, inSubst) {
  for (const h of pending) {
    const body = [];
    let found = false;
    while (pos < text.length) {
      let e = text.indexOf('\n', pos);
      if (e < 0) e = text.length;
      const line = text.slice(pos, e);
      pos = e + 1;
      const cmp = (h.strip ? line.replace(/^\t+/, '') : line).replace(/\r$/, '');
      if (cmp === h.delim) { found = true; break; }
      if (inSubst && cmp.startsWith(h.delim) && cmp[h.delim.length] === ')') {
        throw new ParseError('heredoc 結束標記後緊接 )，各版 bash 讀法不同，無法切詞');
      }
      body.push(line);
    }
    if (!found) throw new ParseError('heredoc 找不到結束標記，無法切詞');
    if (onBody) onBody(h, body.join('\n'));
  }
  pending.length = 0;
  return Math.min(pos, text.length);
}

// Index of the bracket that closes the one at text[open], quotes respected.
// With `shell` set it also reads what a command substitution can hold: a
// heredoc body is skipped whole, so an apostrophe or a stray paren in a
// commit message is prose; `((...))` is arithmetic, where `<<` is a shift;
// and a comment runs to the end of its line.
function matchGroup(text, open, openCh, closeCh, what, shell) {
  let depth = 0;
  const pending = [];
  for (let k = open; k < text.length;) {
    const d = text[k];
    if (d === '\\') { k += 2; continue; }
    if (d === "'" || d === '"' || d === '`' || (d === '$' && text[k + 1] === "'")) { k = skipQuoted(text, k); continue; }
    if (shell && d === '$' && text[k + 1] === '[') { k = dollarBracket(text, k).end; continue; }
    if (shell && k !== open && d === '(' && text[k + 1] === '(') {
      const e = arithEnd(text, k);
      if (e >= 0) { k = e + 1; continue; }
    }
    if (shell && d === '<' && text[k + 1] === '<') {
      if (text[k + 2] === '<') { k += 3; continue; }
      const r = readHeredocDelim(text, k + 2);
      pending.push(r.heredoc); k = r.end; continue;
    }
    if (shell && d === '\n' && pending.length) { k = skipHeredocBodies(text, k + 1, pending, null, true); continue; }
    if (shell && d === '#' && k > open && /[\s;&|(]/.test(text[k - 1])) { while (k < text.length && text[k] !== '\n') k += 1; continue; }
    if (d === openCh) depth += 1;
    else if (d === closeCh) { depth -= 1; if (depth === 0) return k; }
    k += 1;
  }
  throw new ParseError(what);
}
const matchParen = (t, o) => matchGroup(t, o, '(', ')', '命令替換的 $( 沒有對應的 )，無法切詞', true);
const matchBrace = (t, o) => matchGroup(t, o, '{', '}', '${ 沒有對應的 }，無法切詞', false);

// `((` at text[open] is arithmetic only when the inner `(` closes right
// before the outer one, `((...))`. Otherwise, as in `((cmd) )` or
// `((a);(b))`, the shell reads nested subshells. Returns the outer close, or
// -1. zsh finds the closing parens without regard to quotes and bash does
// not, so a quoted span, backslash or $(...) that would move a paren is
// undecidable; see arithSkip.
const ARITH_QUOTED = '(( 或 $[ 裡被引號、反斜線或命令替換包住的括號，bash 與 zsh 讀法不同，無法切詞';
// At text[k] inside (( )) or $[ ]: the index past a quoted span, a
// backslash pair or a $(...), or -1 when none starts here. It throws when
// that span holds one of `closers`, or when the $(...)'s parens only
// balance with quotes respected: there the two shells end the region in
// different places.
function arithSkip(text, k, closers) {
  const d = text[k];
  const holds = (from, to) => [...text.slice(from, to)].some((ch) => closers.includes(ch));
  if (d === '\\') {
    if (closers.includes(text[k + 1] ?? '')) throw new ParseError(ARITH_QUOTED);
    return k + 2;
  }
  if (d === "'" || d === '"' || d === '`' || (d === '$' && text[k + 1] === "'")) {
    const end = skipQuoted(text, k);
    if (holds(k, end)) throw new ParseError(ARITH_QUOTED);
    return end;
  }
  if (d === '$' && text[k + 1] === '(' && text[k + 2] !== '(') {
    const close = matchParen(text, k + 1);
    let depth = 0, blind = -1;
    for (let j = k + 1; j <= close; j += 1) {
      if (text[j] === '(') depth += 1;
      else if (text[j] === ')') { depth -= 1; if (depth === 0) { blind = j; break; } }
    }
    if (blind !== close) throw new ParseError(ARITH_QUOTED);
    return close + 1;
  }
  return -1;
}
function arithEnd(text, open) {
  let depth = 0, inner = -1;
  for (let k = open; k < text.length; k += 1) {
    const skip = arithSkip(text, k, '()');
    if (skip >= 0) { k = skip - 1; continue; }
    const d = text[k];
    if (d === '(') depth += 1;
    else if (d === ')') {
      depth -= 1;
      if (depth === 1 && inner < 0) inner = k;
      if (depth === 0) return inner === k - 1 ? k : -1;
    }
  }
  return -1;
}

// `$[...]`, the old spelling of `$((...))`, opening at text[i]. A paren
// anywhere in it is undecidable: bash 3.2 does not treat $[ as nesting, so
// a `)` inside it closes whatever encloses it, a $(...), a subshell or an
// array, and later versions do not.
function dollarBracket(text, i) {
  let depth = 0;
  for (let k = i + 1; k < text.length; k += 1) {
    const skip = arithSkip(text, k, '()[]');
    if (skip >= 0) { k = skip - 1; continue; }
    const d = text[k];
    if (d === '(' || d === ')') throw new ParseError('$[...] 裡有括號，各版 bash 讀法不同，無法切詞');
    if (d === '[') depth += 1;
    else if (d === ']') { depth -= 1; if (depth === 0) return { end: k + 1, inner: text.slice(i + 2, k) }; }
  }
  throw new ParseError('$[ 沒有對應的 ]，無法切詞');
}

// zsh's ${(e)...} flag and bash's ${x@P} evaluate the value as code.
function checkBraceFlags(inner) {
  if (/^\([^)]*e/.test(inner)) throw new ParseError('zsh 的 ${(e)…} 會把內容當程式碼展開，無法靜態分析');
  if (/@P$/.test(inner)) throw new ParseError('bash 的 ${…@P} 會把內容當提示字串展開並執行命令替換，無法靜態分析');
}

// `$(...)` opening at text[i]. `$((...))` is arithmetic, not a command.
function dollarParen(text, i) {
  const a = text[i + 2] === '(' ? arithEnd(text, i + 1) : -1;
  if (a >= 0) return { end: a + 1, inner: text.slice(i + 3, a - 1), arith: true };
  const e = matchParen(text, i + 1);
  return { end: e + 1, inner: text.slice(i + 2, e), arith: false };
}

// The command substitutions bash still expands where quotes are not quotes:
// an unquoted heredoc body, and the inside of ${...}.
function scanExpansions(text, nested) {
  for (let k = 0; k < text.length;) {
    const d = text[k];
    if (d === '\\') { k += 2; continue; }
    if (d === '$' && text[k + 1] === '(') {
      const r = dollarParen(text, k);
      nested.push(r.arith ? { text: r.inner, arith: true } : r.inner);
      k = r.end; continue;
    }
    if (d === '$' && text[k + 1] === '[') { const r = dollarBracket(text, k); nested.push({ text: r.inner, arith: true }); k = r.end; continue; }
    if (d === '$' && text[k + 1] === '{') {
      const e = matchBrace(text, k + 1);
      checkBraceFlags(text.slice(k + 2, e));
      scanExpansions(text.slice(k + 2, e), nested); k = e + 1; continue;
    }
    if (d === '`') { const r = readBacktick(text, k + 1); nested.push(r.inner); k = r.end; continue; }
    k += 1;
  }
}

// ── Lexers: text -> { commands: [[token]], nested: [text] } ───────────
// A token is { value, literal, subst }: literal turns false once any
// expansion took part in the word, subst turns true when a command
// substitution did. `nested` holds the text of every command substitution,
// to be analysed in the same shell one level down.

function lexer() {
  const s = { commands: [], nested: [], cmd: [], tok: null };
  s.t = () => (s.tok ??= { value: '', literal: true, subst: false });
  s.endTok = () => { if (s.tok) { s.cmd.push(s.tok); s.tok = null; } };
  s.endCmd = () => { s.endTok(); if (s.cmd.length) s.commands.push(s.cmd); s.cmd = []; };
  return s;
}

const ARITH_LEAD = new Set(['for', 'if', 'while', 'until', '!', 'elif', 'then', 'do', 'else', '{', 'time']);
function lexBash(text, arith) {
  const s = lexer();
  const heredocs = [];
  const n = text.length;
  const substParen = (i) => {
    const r = dollarParen(text, i);
    s.nested.push(r.arith ? { text: r.inner, arith: true } : r.inner);
    const tok = s.t();
    tok.literal = false;
    if (!r.arith) tok.subst = true;
    tok.value += text.slice(i, r.end);
    return r.end;
  };
  const substBrace = (i) => {
    const e = matchBrace(text, i + 1);
    checkBraceFlags(text.slice(i + 2, e));
    const before = s.nested.length;
    scanExpansions(text.slice(i + 2, e), s.nested);
    const tok = s.t();
    tok.literal = false;
    if (s.nested.length > before) tok.subst = true;
    tok.value += text.slice(i, e + 1);
    return e + 1;
  };
  const substBracket = (i) => {
    const r = dollarBracket(text, i);
    s.nested.push({ text: r.inner, arith: true });
    s.t().literal = false;
    s.tok.value += text.slice(i, r.end);
    return r.end;
  };
  const substTick = (i) => {
    const r = readBacktick(text, i + 1);
    s.nested.push(r.inner);
    Object.assign(s.t(), { literal: false, subst: true }).value += text.slice(i, r.end);
    return r.end;
  };
  // A heredoc body starts on the line after its operator. A quoted delimiter
  // makes it prose; an unquoted one still expands $(...) and backticks.
  const readHeredocOp = (i) => { const r = readHeredocDelim(text, i); heredocs.push(r.heredoc); return r.end; };
  const readHeredocBodies = (pos) => skipHeredocBodies(text, pos, heredocs,
    (h, body) => { if (!h.quoted) scanExpansions(body, s.nested); });

  let quote = false;
  for (let i = 0; i < n;) {
    const c = text[i];
    if (quote) {
      if (c === '"') { quote = false; i += 1; continue; }
      if (c === '\\') {
        // Inside double quotes a backslash escapes only $ ` " \ and newline,
        // as in bash, and backslash-newline disappears. Before anything else
        // it is a literal, which keeps a quoted "C:\...\rm.exe" intact.
        const nx = text[i + 1];
        if (nx === '\n') { i += 2; continue; }
        if (nx !== undefined && '$`"\\'.includes(nx)) { s.tok.value += nx; i += 2; continue; }
        s.tok.value += c; i += 1; continue;
      }
      if (c === '$' && text[i + 1] === '(') { i = substParen(i); continue; }
      if (c === '$' && text[i + 1] === '{') { i = substBrace(i); continue; }
      if (c === '$' && text[i + 1] === '[') { i = substBracket(i); continue; }
      if (c === '`') { i = substTick(i); continue; }
      if (c === '$') s.tok.literal = false;
      s.tok.value += c; i += 1; continue;
    }
    if (c === '\\') {
      if (text[i + 1] === '\n') { i += 2; continue; }            // line continuation
      s.t().value += text[i + 1] ?? '\\'; i += 2; continue;
    }
    if (c === "'") {
      const e = text.indexOf("'", i + 1);
      if (e < 0) throw new ParseError(QUOTE);
      s.t().value += text.slice(i + 1, e); i = e + 1; continue;
    }
    if (c === '$' && text[i + 1] === "'") { const r = readAnsiC(text, i + 2); s.t().value += r.value; i = r.end; continue; }
    if (c === '$' && text[i + 1] === '"') { i += 1; continue; }   // $"..." reads as "..."
    if (c === '"') { s.t(); quote = true; i += 1; continue; }
    if (c === '$' && text[i + 1] === '(') { i = substParen(i); continue; }
    if (c === '$' && text[i + 1] === '{') { i = substBrace(i); continue; }
    if (c === '$' && text[i + 1] === '[') { i = substBracket(i); continue; }
    if (c === '`') { i = substTick(i); continue; }
    if (c === '$') { s.t().literal = false; s.tok.value += c; i += 1; continue; }
    // Arithmetic has no comments: `#` there is a base, as in 16#ff.
    if (!arith && c === '#' && s.tok === null) { while (i < n && text[i] !== '\n') i += 1; continue; }
    if (!arith && c === '<' && text[i + 1] === '<') {
      if (text[i + 2] === '<') { s.t().value += '<<<'; i += 3; continue; }   // a here-string
      s.endTok(); i = readHeredocOp(i + 2); continue;
    }
    if (c === '\n') { s.endCmd(); i = readHeredocBodies(i + 1); continue; }
    if (c === '&' && ((s.tok && /[<>]$/.test(s.tok.value)) || text[i + 1] === '>')) { s.t().value += c; i += 1; continue; }
    if (c === '(' && text[i + 1] === '(' && s.tok === null && s.cmd.every((t) => t.literal && ARITH_LEAD.has(t.value))
        && arithEnd(text, i) >= 0) {
      // An arithmetic command, `((...))` or `for ((...))`: analysed in
      // arithmetic mode, where `<<` is a shift.
      const e = arithEnd(text, i);
      s.nested.push({ text: text.slice(i + 2, e - 1), arith: true });
      s.endCmd(); i = e + 1; continue;
    }
    if (c === '(' && s.tok !== null && !/[<>=!@?+]$/.test(s.tok.value)) {
      // A paren touching a word: zsh glob qualifiers `*(e:...:)` and
      // `*(+fn)` run code taken from the word. bash extglob `!(...)`,
      // `@(...)` and the like are patterns, and a qualifier comes before
      // any `*` or `|` that a pattern would hold.
      const inner = text.slice(i + 1, matchParen(text, i));
      if (/^[^*|]*?(?:^|[^\\])(?:e[^\w\s|)]|\+[A-Za-z_])/.test(inner)) {
        throw new ParseError('zsh 的 glob 限定式 (e:…:) 或 (+…) 會執行程式碼，無法靜態分析');
      }
    }
    if (';&|()'.includes(c)) { s.endCmd(); i += 1; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { s.endTok(); i += 1; continue; }
    s.t().value += c; i += 1;
  }
  if (quote) throw new ParseError(QUOTE);
  if (heredocs.length) throw new ParseError('heredoc 找不到結束標記，無法切詞');
  s.endCmd();
  return s;
}

// cmd.exe: ^ escapes, "..." groups, %VAR% expands, & | ( ) and newline end a
// command. An unterminated quote runs to the end of the line, as cmd reads it.
function lexCmd(text) {
  const s = lexer();
  let quote = false;
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (quote && c !== '\n') {
      if (c === '"') quote = false;
      else { s.t().value += c; if (c === '%') s.tok.literal = false; }
      i += 1; continue;
    }
    quote = false;
    if (c === '"') { s.t(); quote = true; i += 1; continue; }
    if (c === '^') {
      if (text[i + 1] === '\n') { i += 2; continue; }
      if (text[i + 1] !== undefined) s.t().value += text[i + 1];
      i += 2; continue;
    }
    if (c === '%') { s.t().literal = false; s.tok.value += c; i += 1; continue; }
    if (c === '@' && s.tok === null && s.cmd.length === 0) { i += 1; continue; }
    if (c === '&' && s.tok && /[<>]$/.test(s.tok.value)) { s.tok.value += c; i += 1; continue; }
    if ('&|\n()'.includes(c)) { s.endCmd(); i += 1; continue; }
    if (' \t\r,;'.includes(c)) { s.endTok(); i += 1; continue; }
    s.t().value += c; i += 1;
  }
  s.endCmd();
  return s;
}

// PowerShell: ` escapes, '...' (with '') and "..." (with `, "" and $(...)),
// here-strings and comments; $(...), @(...) and script blocks { } hold
// commands of their own; & at the start of a command is the call operator.
const PS_SQ = "'\u2018\u2019\u201A\u201B";
const PS_DQ = '"\u201C\u201D\u201E';
function matchPsParen(text, open) {
  let depth = 0;
  for (let k = open; k < text.length;) {
    const d = text[k];
    if (d === '`') { k += 2; continue; }
    if (PS_SQ.includes(d)) {
      k += 1;
      for (;;) {
        if (k >= text.length) throw new ParseError(QUOTE);
        if (PS_SQ.includes(text[k])) { if (PS_SQ.includes(text[k + 1] ?? 'x')) { k += 2; continue; } break; }
        k += 1;
      }
      k += 1; continue;
    }
    if (PS_DQ.includes(d)) {
      k += 1;
      for (;;) {
        if (k >= text.length) throw new ParseError(QUOTE);
        if (text[k] === '`') { k += 2; continue; }
        if (text[k] === '$' && text[k + 1] === '(') { k = matchPsParen(text, k + 1) + 1; continue; }
        if (PS_DQ.includes(text[k])) { if (PS_DQ.includes(text[k + 1] ?? 'x')) { k += 2; continue; } break; }
        k += 1;
      }
      k += 1; continue;
    }
    if (d === '(') depth += 1;
    else if (d === ')') { depth -= 1; if (depth === 0) return k; }
    k += 1;
  }
  throw new ParseError('子運算式 $( 沒有對應的 )，無法切詞');
}
function scanPs(text, nested) {
  for (let k = 0; k < text.length;) {
    if (text[k] === '`') { k += 2; continue; }
    if (text[k] === '$' && text[k + 1] === '(') { const e = matchPsParen(text, k + 1); nested.push(text.slice(k + 2, e)); k = e + 1; continue; }
    k += 1;
  }
}
function lexPs(text) {
  const s = lexer();
  const n = text.length;
  for (let i = 0; i < n;) {
    const c = text[i];
    if (c === '`') {
      if (text[i + 1] === '\n') { i += 2; continue; }
      if (text[i + 1] === '\r' && text[i + 2] === '\n') { i += 3; continue; }
      if (text[i + 1] !== undefined) s.t().value += text[i + 1];
      i += 2; continue;
    }
    if (c === '@' && (PS_SQ + PS_DQ).includes(text[i + 1] ?? 'x') && /^\r?\n/.test(text.slice(i + 2))) {
      const dq = PS_DQ.includes(text[i + 1]);
      const close = new RegExp(`\\r?\\n[${dq ? PS_DQ : PS_SQ}]@`).exec(text.slice(i + 2));
      if (!close) throw new ParseError(QUOTE);
      const body = text.slice(i + 2, i + 2 + close.index);
      const tok = s.t();
      if (dq) {
        const before = s.nested.length;
        scanPs(body, s.nested);
        if (body.includes('$')) tok.literal = false;
        if (s.nested.length > before) tok.subst = true;
      }
      tok.value += body;
      i = i + 2 + close.index + close[0].length; continue;
    }
    if (PS_SQ.includes(c)) {
      let k = i + 1, out = '';
      for (;;) {
        if (k >= n) throw new ParseError(QUOTE);
        if (PS_SQ.includes(text[k])) {
          if (PS_SQ.includes(text[k + 1] ?? 'x')) { out += "'"; k += 2; continue; }
          break;
        }
        out += text[k]; k += 1;
      }
      s.t().value += out; i = k + 1; continue;
    }
    if (PS_DQ.includes(c)) {
      const tok = s.t();
      let k = i + 1;
      for (;;) {
        if (k >= n) throw new ParseError(QUOTE);
        const d = text[k];
        if (d === '`') { tok.value += text[k + 1] ?? ''; k += 2; continue; }
        if (PS_DQ.includes(d)) { if (PS_DQ.includes(text[k + 1] ?? 'x')) { tok.value += '"'; k += 2; continue; } break; }
        if (d === '$' && text[k + 1] === '(') {
          const e = matchPsParen(text, k + 1);
          s.nested.push(text.slice(k + 2, e));
          Object.assign(tok, { literal: false, subst: true }).value += text.slice(k, e + 1);
          k = e + 1; continue;
        }
        if (d === '$') tok.literal = false;
        tok.value += d; k += 1;
      }
      i = k + 1; continue;
    }
    if ((c === '$' || c === '@') && text[i + 1] === '(') { s.endCmd(); i += 2; continue; }
    if (c === '$') {
      s.t().literal = false; s.tok.value += c; i += 1;
      if (text[i] === '{') {
        const e = text.indexOf('}', i);
        if (e < 0) throw new ParseError('${ 沒有對應的 }，無法切詞');
        s.tok.value += text.slice(i, e + 1); i = e + 1;
      }
      continue;
    }
    if (c === '#' && s.tok === null) { while (i < n && text[i] !== '\n') i += 1; continue; }
    if (c === '<' && text[i + 1] === '#') {
      const e = text.indexOf('#>', i + 2);
      if (e < 0) throw new ParseError('區塊註解 <# 沒有對應的 #>，無法切詞');
      i = e + 2; continue;
    }
    if (c === '&') {
      if (text[i + 1] === '&') { s.endCmd(); i += 2; continue; }
      if (s.tok && /[<>]$/.test(s.tok.value)) { s.tok.value += c; i += 1; continue; }
      if (s.tok === null && s.cmd.length === 0) { i += 1; continue; }   // the call operator
      s.endCmd(); i += 1; continue;
    }
    if (';\n|{}()'.includes(c)) { s.endCmd(); i += 1; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { s.endTok(); i += 1; continue; }
    s.t().value += c; i += 1;
  }
  s.endCmd();
  return s;
}

// ── Driving the analysis ──────────────────────────────────────────────

const LEX = { bash: lexBash, cmd: lexCmd, ps: lexPs };
// Arithmetic text (`((...))`, `$((...))`) is analysed too, with `<<` as a
// shift and a substitution allowed where a command name would be: neither
// shell runs it as commands, but judging it costs nothing and keeps a line
// that only looks like arithmetic from passing unread.
function analyse(shell, text, depth, arith) {
  let lexed;
  try { lexed = LEX[shell](text, arith); } catch (e) {
    if (e instanceof ParseError) { undecidable(e.message); return; }
    throw e;
  }
  for (const c of lexed.commands) JUDGE[shell](c, depth, arith);
  for (const inner of lexed.nested) nest(shell, inner, depth);
}
// One level down. Running out of levels blocks; it never skips.
const TOO_DEEP = `巢狀超過 ${MAX_DEPTH} 層，無法靜態分析`;
function nest(shell, inner, depth) {
  if (depth <= 0) { undecidable(TOO_DEEP); return; }
  if (typeof inner === 'string') analyse(shell, inner, depth - 1, false);
  else analyse(shell, inner.text, depth - 1, inner.arith);
}
function nestTokens(tokens, depth) {
  if (!tokens.length) return;
  if (depth <= 0) { undecidable(TOO_DEEP); return; }
  judgeBash(tokens, depth - 1);
}
// A command handed on as one string: every part of it must be literal.
function delegate(shell, parts, what, depth) {
  if (!parts.length) return;
  if (parts.some((p) => !p.literal)) { undecidable(`${what} 的參數不是字面字串，無法靜態分析`); return; }
  nest(shell, parts.map((p) => p.value).join(' '), depth);
}

// Includes zsh's `always` and a `}` that has more words after it.
const BASH_RESERVED = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', '}', 'always']);
function judgeBash(tokens, depth, arith) {
  tokens = tokens.slice();
  for (;;) {
    if (!tokens.length) return;
    const v = tokens[0].value;
    if (/^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/.test(v)) { tokens.shift(); continue; }
    if (tokens[0].literal && BASH_RESERVED.has(v)) { tokens.shift(); continue; }
    if (tokens[0].literal && v === 'function') { tokens.splice(0, 2); continue; }
    break;
  }
  if (tokens[0].subst && !arith) { undecidable('命令位置本身是命令替換'); return; }
  // zsh: `if [[ ... ]] { cmd }` runs what follows the condition.
  if (tokens[0].literal && tokens[0].value === '[[') {
    const close = tokens.findIndex((t) => t.value === ']]');
    if (close >= 0 && close + 1 < tokens.length) { judgeBash(tokens.slice(close + 1), depth, arith); return; }
  }
  // zsh: `=cmd` expands to the path of cmd.
  if (tokens[0].literal && /^=./.test(tokens[0].value)) tokens[0] = { ...tokens[0], value: tokens[0].value.slice(1) };
  judgeProgram(tokens, 'bash', depth);
}

function judgeCmd(tokens, depth) {
  tokens = tokens.slice();
  while (tokens.length && tokens[0].literal && ['do', 'else', 'call'].includes(tokens[0].value.toLowerCase())) tokens.shift();
  if (!tokens.length) return;
  if (tokens[0].value.toLowerCase() === 'if') {
    // `if exist d rd /s /q d`: the command follows the condition directly.
    const lv = (k) => (tokens[k]?.value ?? '').toLowerCase();
    let j = 1;
    if (lv(j) === '/i') j += 1;
    if (lv(j) === 'not') j += 1;
    if (['exist', 'defined', 'errorlevel', 'cmdextversion'].includes(lv(j))) j += 2;
    else if (['==', 'equ', 'neq', 'lss', 'leq', 'gtr', 'geq'].includes(lv(j + 1))) j += 3;
    else j += 1;
    judgeCmd(tokens.slice(j), depth);
    return;
  }
  judgeProgram(tokens, 'cmd', depth);
}

function judgePs(tokens, depth) {
  tokens = tokens.slice();
  while (tokens.length && tokens[0].literal && tokens[0].value === '.') tokens.shift();   // dot-sourcing
  if (!tokens.length) return;
  judgeProgram(tokens, 'ps', depth);
}
const JUDGE = { bash: judgeBash, cmd: judgeCmd, ps: judgePs };

// Programs that run the rest of their argv as a command (bash only), with
// the options that take a value, so the value is not taken for the command.
const WRAPPERS = {
  sudo: { value: ['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U', '-T', '--user', '--group', '--chdir', '--prompt', '--role', '--type', '--other-user', '--host', '--close-from', '--command-timeout'] },
  doas: { value: ['-u', '-C'] },
  env: { value: ['-u', '-C', '--unset', '--chdir'], assign: true, split: true },
  command: {}, builtin: {}, nohup: {}, exec: { value: ['-a'] },
  noglob: {}, nocorrect: {}, '-': {}, repeat: { skip: 1 },        // zsh
  time: { value: ['-f', '-o', '--format', '--output'] },
  nice: { value: ['-n', '--adjustment'] },
  timeout: { value: ['-s', '-k', '--signal', '--kill-after'], skip: 1 },
  stdbuf: { value: ['-i', '-o', '-e', '--input', '--output', '--error'] },
  xargs: { value: ['-I', '-L', '-n', '-P', '-d', '-E', '-s', '-a', '--max-lines', '--max-args', '--max-procs', '--delimiter', '--eof', '--max-chars', '--arg-file', '--replace'] },
};
function judgeWrapper(name, tokens, depth) {
  const spec = WRAPPERS[name];
  let j = 1;
  while (j < tokens.length) {
    const a = tokens[j].value;
    if (a === '--') { j += 1; break; }
    if (spec.assign && /^[A-Za-z_][A-Za-z0-9_]*=/.test(a)) { j += 1; continue; }
    if (spec.split && (a === '-S' || a === '--split-string' || /^-S./.test(a) || a.startsWith('--split-string='))) {
      // env -S 'rm -rf x' splits its argument into a command line.
      const glued = a.startsWith('--split-string=') ? a.slice(15) : /^-S./.test(a) ? a.slice(2) : null;
      const first = glued === null ? tokens[j + 1] : { value: glued, literal: tokens[j].literal };
      if (!first) { undecidable('env -S 沒有可分析的字面參數'); return; }
      delegate('bash', [first, ...tokens.slice(glued === null ? j + 2 : j + 1)], 'env -S', depth);
      return;
    }
    if (a.length > 1 && a.startsWith('-')) { j += (spec.value ?? []).includes(a) ? 2 : 1; continue; }
    break;
  }
  nestTokens(tokens.slice(j + (spec.skip ?? 0)), depth);
}

function judgeShellCli(name, tokens, depth) {
  if (name === 'eval') { delegate('bash', tokens.slice(1), 'eval', depth); return; }
  // `bash -c`, `bash -lc`, `sh -ec`, `bash -c -x '...'`: once c is among the
  // short options, the first operand is the command string.
  let hasC = false, script = null;
  for (let j = 1; j < tokens.length; j += 1) {
    const a = tokens[j].value;
    if (a === '--') { script = tokens[j + 1] ?? null; break; }
    if (/^[-+][oO]$/.test(a)) { j += 1; continue; }
    if (a.startsWith('--')) continue;
    if (/^[-+][A-Za-z]+$/.test(a)) { if (a[0] === '-' && a.includes('c')) hasC = true; continue; }
    script = tokens[j]; break;
  }
  if (!hasC) return;                 // an interactive shell or a script file
  if (!script) { undecidable(`${name} 沒有可分析的字面參數`); return; }
  delegate('bash', [script], name, depth);
}

function judgeCmdCli(tokens, depth) {
  // `cmd /c ...`; `cmd //c ...` is the same thing typed in Git Bash, which
  // would otherwise turn `/c` into a path.
  for (let j = 1; j < tokens.length; j += 1) {
    const m = /^\/{1,2}[ck](.*)$/is.exec(tokens[j].value);
    if (!m) continue;
    const head = { value: m[1], literal: tokens[j].literal };
    delegate('cmd', [head, ...tokens.slice(j + 1)].filter((p) => p.value !== ''), 'cmd /c', depth);
    return;
  }
}

// PowerShell takes an en dash, em dash or horizontal bar wherever it takes a
// hyphen in front of a parameter.
const PS_DASH = /^[-\u2013\u2014\u2015]/;
const PS_DASH_OR_SLASH = /^[-\u2013\u2014\u2015/]/;

// powershell.exe / pwsh options that take a value, by name and by the
// abbreviations both accept.
const PS_VALUE_OPTS = ['executionpolicy', 'ep', 'ex', 'windowstyle', 'w', 'workingdirectory', 'wd',
  'configurationname', 'configurationfile', 'custompipename', 'settingsfile', 'inputformat', 'if',
  'outputformat', 'o', 'of', 'psconsolefile', 'version', 'v', 'encodedarguments', 'ea'];
function judgePsCli(tokens, depth) {
  const args = tokens.slice(1);
  for (let j = 0; j < args.length; j += 1) {
    const a = args[j].value;
    if (a === '-') return;                                         // reads stdin: not judged
    // A bare operand is a command to Windows PowerShell and a file to pwsh;
    // reading it as a command blocks more, never less.
    if (!PS_DASH_OR_SLASH.test(a)) { delegate('ps', args.slice(j), 'powershell', depth); return; }
    const opt = a.replace(/^([-\u2013\u2014\u2015]{1,2}|\/)/, '').split(':')[0].toLowerCase();
    if (!opt) continue;
    if ('command'.startsWith(opt)) {
      const rest = args.slice(j + 1);
      if (rest.length === 1 && rest[0].value === '-') return;      // reads stdin: not judged
      delegate('ps', rest, 'powershell -Command', depth);
      return;
    }
    if (opt === 'e' || opt === 'ec' || (opt.length >= 2 && 'encodedcommand'.startsWith(opt))) {
      // Base64 of UTF-16LE text, so it can be read back rather than guessed at.
      const enc = args[j + 1];
      if (!enc) { undecidable('-EncodedCommand 沒有參數'); return; }
      if (!enc.literal) { undecidable('-EncodedCommand 的參數不是字面字串，無法靜態分析'); return; }
      const b64 = enc.value.trim();
      if (!b64 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
        undecidable('-EncodedCommand 不是有效的 base64，無法解碼'); return;
      }
      nest('ps', Buffer.from(b64, 'base64').toString('utf16le'), depth);
      return;
    }
    if ('file'.startsWith(opt)) return;                            // a script file: not judged
    if (PS_VALUE_OPTS.some((full) => full === opt || (full.length > 3 && opt.length >= 2 && full.startsWith(opt)))) j += 1;
  }
}

function judgeIex(tokens, depth) {
  const args = tokens.slice(1);
  for (let j = 0; j < args.length; j += 1) {
    const a = args[j].value;
    if (/^[-\u2013\u2014\u2015]c(o(m(m(a(nd?)?)?)?)?)?$/i.test(a)) { delegate('ps', args.slice(j + 1, j + 2), 'Invoke-Expression', depth); return; }
    if (PS_DASH.test(a)) continue;
    delegate('ps', [args[j]], 'Invoke-Expression', depth);
    return;
  }
}

function judgeFindExec(tokens, depth) {
  for (let j = 1; j < tokens.length; j += 1) {
    if (!['-exec', '-execdir', '-ok', '-okdir'].includes(tokens[j].value)) continue;
    let k = j + 1;
    while (k < tokens.length && tokens[k].value !== ';' && tokens[k].value !== '+') k += 1;
    nestTokens(tokens.slice(j + 1, k), depth);
    j = k;
  }
}

const branchOf = (dir) => {
  try {
    return execFileSync('git', ['-C', dir, 'symbolic-ref', '--short', 'HEAD'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { return null; }
};
const upstreamOf = (dir) => {
  try {
    return execFileSync('git', ['-C', dir, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { return null; }
};
const isMain = (name) => name === 'main' || name === 'refs/heads/main';

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash']);
const PS_REMOVE = new Set(['remove-item', 'ri', 'rm', 'rmdir', 'rd', 'del', 'erase']);
const CMD_REMOVE = new Set(['rd', 'rmdir', 'del', 'erase']);

// ── The rule table (D10) ─────────────────────────────────────────────
function judgeProgram(tokens, shell, depth) {
  let argv = tokens.map((t) => t.value);
  const raw = argv[0];
  // The command's own name, whatever path or spelling reached it: Windows
  // accepts `\` as a separator, an `.exe` suffix and any letter case, so
  // `C:\...\RM.EXE` is rm there. Folding case blocks more on POSIX, never less.
  let name = raw.split(/[\\/]/).pop().replace(/\.exe$/i, '').toLowerCase();
  const hasExe = /\.exe$/i.test(raw);
  if (shell === 'cmd') {
    // cmd lets a builtin's switches touch its name: `rd/s/q x`.
    const m = /^([A-Za-z]+)(\/.*)$/.exec(raw);
    if (m) { name = m[1].toLowerCase(); argv = [m[1], m[2], ...argv.slice(1)]; }
  }

  if (shell === 'bash' && Object.hasOwn(WRAPPERS, name)) { judgeWrapper(name, tokens, depth); return; }
  if (shell === 'bash' && name === 'find') { judgeFindExec(tokens, depth); return; }
  if ((shell === 'bash' && name === 'eval') || SHELLS.has(name)) { judgeShellCli(name, tokens, depth); return; }
  if (name === 'cmd') { judgeCmdCli(tokens, depth); return; }
  if (name === 'powershell' || name === 'pwsh') { judgePsCli(tokens, depth); return; }
  if (shell === 'ps' && (name === 'iex' || name === 'invoke-expression')) { judgeIex(tokens, depth); return; }

  // PowerShell's Remove-Item and its aliases. -Recurse alone is enough: it
  // removes a directory tree without asking, and -Force only adds hidden and
  // read-only items. `rm.exe` named outright is GNU rm, judged further down.
  if (shell === 'ps' && !hasExe && PS_REMOVE.has(name)) {
    for (const a of argv.slice(1)) {
      const m = /^[-\u2013\u2014\u2015](r|re|rec|recu|recur|recurs|recurse)(?::(.*))?$/i.exec(a);
      if (m && !/^(\$false|0)$/i.test(m[2] ?? '')) { block(HR10, 'PowerShell Remove-Item 的遞迴刪除（-Recurse）'); break; }
    }
    return;
  }
  // cmd's rd/rmdir /s removes a tree and del/erase /s deletes through every
  // subdirectory; /q only drops a prompt that an agent cannot answer anyway.
  if (shell === 'cmd' && CMD_REMOVE.has(name)) {
    const switches = argv.slice(1).filter((a) => a.startsWith('/'))
      .flatMap((a) => a.split('/').filter(Boolean).map((x) => x.toLowerCase()));
    if (switches.includes('s')) block(HR10, `cmd 的 ${name} /s 遞迴刪除`);
    return;
  }

  if (name === 'rm') {
    let recursive = false, force = false;
    for (const a of argv.slice(1)) {
      if (a === '--recursive') recursive = true;
      else if (a === '--force') force = true;
      else if (/^-[A-Za-z]+$/.test(a)) {
        if (/[rR]/.test(a)) recursive = true;
        if (/f/.test(a)) force = true;
      }
    }
    if (recursive && force) block(HR10, 'rm 的遞迴加強制刪除');
    return;
  }

  if (name !== 'git') {
    if ((name === 'pip' || name === 'pip3') && argv[1] === 'install') {
      block('AGENTS.md 硬性規則 3', '本 repo 用 `uv add`，不用 pip install');
    }
    if (name === 'npm' && ['install', 'i', 'add'].includes(argv[1])) {
      block('AGENTS.md 硬性規則 3', '本 repo 用 `pnpm add`，不用 npm install');
    }
    return;
  }

  // git: resolve the target checkout from the global options first.
  let dir = repo, i = 1;
  for (; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '-C') { dir = argv[i + 1] ?? dir; i += 1; continue; }
    if (a.startsWith('--git-dir=')) { dir = a.slice(10).replace(/\/\.git$/, ''); continue; }
    if (a === '--git-dir') { dir = (argv[i + 1] ?? dir).replace(/\/\.git$/, ''); i += 1; continue; }
    if (a.startsWith('--work-tree=')) { dir = a.slice(12); continue; }
    if (a === '--work-tree') { dir = argv[i + 1] ?? dir; i += 1; continue; }
    if (a.startsWith('-')) continue;
    break;
  }
  const sub = argv[i];
  const rest = argv.slice(i + 1);

  if (sub === 'reset' && rest.includes('--hard')) {
    block(HR10, 'git reset --hard');
  }
  if (sub === 'branch') {
    if (rest.includes('-D')) block(HR10, 'git branch -D');
    else if ((rest.includes('-d') || rest.includes('--delete')) && rest.includes('--force')) {
      block('AGENTS.md 硬性規則 10（D10 的等價寫法）', 'git branch -d --force');
    }
  }
  if (sub === 'push') {
    const forced = rest.some((a) => a === '--force' || a === '-f'
      || a === '--force-with-lease' || a.startsWith('--force-with-lease='));
    if (forced) block(HR10, 'git push 的強制推送');
    const operands = rest.filter((a) => !a.startsWith('-'));
    const refspecs = operands.slice(1);
    for (const spec of refspecs) {
      if (spec.startsWith('+')) block('AGENTS.md 硬性規則 10（D10：+ refspec 等同強制更新）', spec);
      const dst = spec.includes(':') ? spec.split(':').pop() : spec;
      if (isMain(dst)) block('AGENTS.md 硬性規則 2', `推送目標是 ${dst}`);
    }
    if (refspecs.length === 0) {
      const up = upstreamOf(dir);
      if (up && isMain(up.split('/').pop())) block('AGENTS.md 硬性規則 2', `上游分支是 ${up}`);
    }
  }
  if (sub === 'commit') {
    const branch = branchOf(dir);
    if (branch === null) undecidable(`無法判定 ${dir} 目前在哪一個分支`);
    else if (isMain(branch)) block('AGENTS.md 硬性規則 2', `${dir} 目前在 ${branch}`);
  }
}

analyse('bash', source, MAX_DEPTH);
// 0x1F between fields, not a tab. A tab is IFS whitespace, so bash collapses a
// run of them into one delimiter and an empty field vanishes: an UNDECIDABLE
// finding carries no rule, so its reason shifted into `rule` and `detail` read
// empty, and the line came out as `無法判斷（），依規定不判為通過`.
for (const [kind, rule, detail] of findings) process.stdout.write(`${kind}\x1f${rule}\x1f${detail}\n`);
// The last line says the analysis ran to the end. Its absence is how the shell
// tells an analyser that died, or never started, from one that found nothing.
process.stdout.write('END\x1f\x1f\n');
JS

# The script, the repository and the command each go through a file; see the
# comment at the top of ANALYSE_JS for why argv is not safe on Windows.
printf '%s' "$ANALYSE_JS" > "$HC_BUFFER_DIR/analyse.cjs"
printf '%s' "$REPO"       > "$HC_BUFFER_DIR/repo"
printf '%s' "$COMMAND"    > "$HC_BUFFER_DIR/command"

# Fail closed: the verdict is "allow" only when node exited 0 AND printed the
# END line. Reading node's output through `< <(...)` discarded its exit status,
# so an analyser that could not run produced no findings and was allowed.
if ! node "$HC_BUFFER_DIR/analyse.cjs" "$HC_BUFFER_DIR/repo" "$HC_BUFFER_DIR/command" \
     > "$HC_BUFFER_DIR/findings" 2>"$HC_BUFFER_DIR/aerr" \
   || [ "$(tail -n 1 "$HC_BUFFER_DIR/findings")" != $'END\x1f\x1f' ]; then
  emit_err "BLOCK: 命令分析沒有完整執行，本次命令不判為通過（$(head -1 "$HC_BUFFER_DIR/aerr" 2>/dev/null)）"
  FINISHED=1; hc_flush; exit "$EXIT_BLOCK"
fi

# The forms this analyser leaves alone on purpose. Each is either dynamic,
# so no string analysis can see the command, or another program's own
# behaviour; agent-hook-contract.mdx lists the same forms.
LIMITS="刻意不涵蓋：命令位置的變數展開（\$RM -rf 或 & \$cmd 這類）、alias 與函式的間接呼叫、經 stdin 或腳本檔交給 shell 的命令（| bash、powershell -File、-Command -）、-EncodedCommand 以外的編碼、Start-Process 等以參數轉交的程式、bash 在算術式裡對變數內容中陣列下標的求值（例如 x='a[\$(...)]' 之後的 (( x ))），以及 find -delete、git clean 這類其他刪除途徑。"

verdict=0
while IFS=$'\x1f' read -r kind rule detail; do
  [ -n "$kind" ] || continue
  [ "$kind" = "END" ] && continue
  verdict=1
  case "$kind" in
    BLOCK)       emit_err "BLOCK: 觸犯 $rule — $detail" ;;
    UNDECIDABLE) emit_err "BLOCK: 無法判斷（${detail}），依規定不判為通過" ;;
    *)           emit_err "BLOCK: 命令分析回傳了無法辨識的結果，本次命令不判為通過" ;;
  esac
done < "$HC_BUFFER_DIR/findings"

if [ "$verdict" = "1" ]; then
  emit_err "  說明：這是字串比對，會拆開命令替換、反引號、\$'...'、eval／bash -c、cmd /c、PowerShell 的 -Command 與 -EncodedCommand 再判斷。"
  emit_err "  說明：${LIMITS}"
  emit_err "  說明：真正的邊界在平台權限層與遠端的 branch protection，本檢查只擋看得出來的寫法。"
  FINISHED=1; hc_flush
  exit "$EXIT_BLOCK"
fi
FINISHED=1; hc_flush
exit 0
