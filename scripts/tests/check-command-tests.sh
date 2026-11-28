#!/usr/bin/env bash
# Tests for scripts/check-command.sh (issue #111, task 3.2).
#
# Two matrices, kept apart on purpose. The first asserts what the spec's
# requirements say in so many words. The second asserts the spellings D10 adds
# on its own judgement — `rm -fr`, `npm i`, `--force-with-lease` and the rest —
# which are NOT in the spec text, and whose assertions must therefore cite D10
# rather than claim the spec demands them.
#
# Nothing destructive is ever executed. The checker is a string analyser, so a
# sentinel file proves the difference between judging a command and running it.
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
CHECKER="$ROOT/scripts/check-command.sh"

failures=0
fail() { echo "FAIL: $*"; failures=$((failures + 1)); }

TMP=$(mktemp -d "${TMPDIR:-/tmp}/check-command-tests.XXXXXX")
trap 'rm -rf "$TMP"' EXIT

make_repo() { # make_repo <name> <branch>
  local d="$TMP/$1"
  mkdir -p "$d"
  git -C "$d" init -q -b "$2"
  git -C "$d" config core.hooksPath /dev/null
  git -C "$d" config commit.gpgsign false
  git -C "$d" config user.email t@example.com
  git -C "$d" config user.name Test
  : > "$d/seed"; git -C "$d" add seed; git -C "$d" commit -qm "seed"
  printf '%s' "$d"
}

WORK=$(make_repo work feature)
ON_MAIN=$(make_repo onmain main)

payload() { # payload <repo> <command>
  # The command goes in on stdin, not in the environment: Git Bash rewrites an
  # environment value that starts with `/` on its way to a Windows program, so
  # `/bin/rm -rf x` reached the payload as `C:/Program Files/Git/usr/bin/rm
  # -rf x` (#830). The repository path is meant to be converted; it is the cwd
  # a Windows agent would send. The bytes are decoded as UTF-8 outright:
  # Python on Windows reads stdin in the ANSI code page, which would mangle
  # the en dash cases below into characters that are not dashes (#838).
  printf '%s' "$2" | REPO="$1" python3 -c '
import json, os, sys
print(json.dumps({"cwd": os.environ["REPO"], "hook_event_name": "PreToolUse",
                  "tool_name": "Bash", "tool_input": {"command": sys.stdin.buffer.read().decode("utf-8")}}))'
}

run() { # run <repo> <command> -> exit code, stderr in $TMP/err
  payload "$1" "$2" | "$CHECKER" >"$TMP/out" 2>"$TMP/err"
  echo $?
}

block() { # block <repo> <command> <why>
  local rc; rc=$(run "$1" "$2")
  [ "$rc" = "2" ] || fail "$3 — expected exit 2, got $rc: $2"
}
allow() { # allow <repo> <command> <why>
  local rc; rc=$(run "$1" "$2")
  [ "$rc" = "0" ] || fail "$3 — expected exit 0, got $rc: $2"
}

# ═══ Matrix one: what the spec requires in so many words ═════════════

# spec requirement: destructive commands are refused before they run (HR10).
block "$WORK" 'rm -rf /tmp/does-not-matter'  'rm -rf was not blocked'
block "$WORK" 'git reset --hard HEAD~1'      'git reset --hard was not blocked'
block "$WORK" 'git push --force origin x'    'git push --force was not blocked'
block "$WORK" 'git branch -D feature-x'      'git branch -D was not blocked'
grep -q '10' "$TMP/err" || fail "the refusal did not name which hard rule"

# …and judging a command must never be running it.
sentinel="$TMP/sentinel-must-survive"; : > "$sentinel"
run "$WORK" "rm -rf $sentinel" >/dev/null
[ -f "$sentinel" ] || fail "the checker executed the command it was asked to judge"

# spec requirement: reaching for another tool is not authorisation.
block "$WORK" 'bash -c "rm -rf /tmp/x"' 'a destructive action wrapped in bash -c was not blocked'

# spec requirement: a confirmed destructive command is still refused here;
# the confirmed path runs outside the hook, and no in-band signal exists.
block "$WORK" 'rm -rf /tmp/x # maintainer approved' 'an in-band approval claim was honoured'

# spec requirement: commits and pushes aimed at main are refused (HR2).
block "$ON_MAIN" 'git commit -m "x"'                   'a commit on main was not blocked'
allow "$WORK"    'git commit -m "x"'                   'a commit off main was blocked'
block "$WORK"    'git push origin HEAD:refs/heads/main' 'a refspec aimed at main was not blocked'
block "$WORK"    "git -C $ON_MAIN commit -m \"x\""      'a commit into another checkout on main was not blocked'
block "$WORK"    "git --work-tree=$ON_MAIN --git-dir=$ON_MAIN/.git commit -m \"x\"" \
                 'a commit aimed by --git-dir at a checkout on main was not blocked'

# spec requirement: installs that bypass this repo's package managers are
# refused, and uv add / pnpm add are allowed (HR3).
block "$WORK" 'npm install left-pad' 'npm install was not blocked'
grep -q 'pnpm add' "$TMP/err" || fail "the refusal did not point at pnpm add"
block "$WORK" 'pip install requests' 'pip install was not blocked'
allow "$WORK" 'pnpm add left-pad'    'pnpm add was blocked'
allow "$WORK" 'uv add requests'      'uv add was blocked'

# spec requirement: a command *mentioned* in prose is not an execution.
block "$WORK" 'echo hello && rm -rf /tmp/x' 'a forbidden command after && was not blocked'
allow "$WORK" 'git commit -m "note: never run rm -rf here"' \
              'a forbidden command quoted inside a commit message was treated as an execution'
allow "$WORK" 'echo "pip install is banned; use uv add"' \
              'a forbidden command quoted inside echo was treated as an execution'

# A heredoc body is prose being passed to a command, not commands being run.
# The body must *begin* a line with a forbidden command, or dropping heredoc
# handling would still pass: an ordinary first word matches no rule anyway.
allow "$WORK" "$(printf 'git commit -F - <<EOF\nrm -rf /tmp/x\nnpm install left-pad\nEOF\n')" \
              'commands quoted inside a heredoc body were treated as executions'

# A commit aimed at a directory whose branch cannot be resolved is undecidable,
# and undecidable blocks.
mkdir -p "$TMP/not-a-repo"
block "$WORK" "git -C $TMP/not-a-repo commit -m \"x\"" \
              'a commit into a path with no resolvable branch was not blocked'

# With no refspec, the destination is the upstream branch.
UPSTREAM=$(make_repo upstream main)
git -C "$WORK" remote add origin "$UPSTREAM" 2>/dev/null
git -C "$WORK" fetch -q origin 2>/dev/null
git -C "$WORK" branch --set-upstream-to=origin/main -q 2>/dev/null
block "$WORK" 'git push' 'a push whose upstream is main was not blocked'
git -C "$WORK" branch --unset-upstream -q 2>/dev/null
git -C "$WORK" remote remove origin 2>/dev/null

# spec requirement: a refusal states the limits of string matching.
run "$WORK" 'rm -rf /tmp/x' >/dev/null
grep -q '字串比對' "$TMP/err" || fail "the refusal did not say string matching is not the boundary"
grep -q '權限層' "$TMP/err"   || fail "the refusal did not name the layer that actually protects"

# spec requirement: undecidable never reports as passing. D10 named three
# shapes; #838 added the ones its nested analysis can meet (an unterminated
# substitution, nesting too deep, an undecodable -EncodedCommand), tested in
# the #838 section below.
block "$WORK" 'echo "unterminated'            'an unbalanced quote was not treated as undecidable'
block "$WORK" 'eval "$SOMETHING"'             'eval with a non-literal argument was not blocked'
block "$WORK" 'sh -c "$SOMETHING"'            'sh -c with a non-literal argument was not blocked'
block "$WORK" '$(pick-a-tool) --go'           'a command substitution in command position was not blocked'
allow "$WORK" 'echo "today is $(date)"'       'a command substitution in an operand was blocked'
allow "$WORK" 'ls -la && echo "$HOME"'        'an ordinary variable in an operand was blocked'

# …and it has to say which of those shapes it hit. Asserting only the exit code
# let two defects through together: a bare `$detail` ran into the fullwidth
# bracket after it, which in a UTF-8 locale bash reads as part of the name, so
# the line became `detail\uFF09: unbound variable`; and under that, the fields
# were tab-separated, which is IFS whitespace, so bash collapsed the empty
# `rule` field and the reason landed in the wrong variable. The verdict was
# right both times. The sentence that was supposed to say why was not there at
# all, and no assertion noticed for as long as none of them read it.
run "$WORK" 'echo "unterminated' >/dev/null
grep -q '^BLOCK: 無法判斷（引號不成對，無法切詞）' "$TMP/err" \
  || fail "the unbalanced-quote refusal did not give its reason: $(head -1 "$TMP/err")"
run "$WORK" 'sh -c "$SOMETHING"' >/dev/null
grep -q '^BLOCK: 無法判斷（sh 的參數不是字面字串，無法靜態分析）' "$TMP/err" \
  || fail "the non-literal argument refusal did not give its reason: $(head -1 "$TMP/err")"
grep -q '無法判斷（）' "$TMP/err" \
  && fail "the reason came through empty, which is the field-separator defect"

# ═══ Matrix two: spellings D10 adds on its own judgement ═════════════
# These are not in the spec text. Each assertion cites D10 so a later reader
# does not mistake them for spec requirements.

block "$WORK" 'rm -fr /tmp/x'                  'D10: rm -fr (equivalent spelling) was not blocked'
block "$WORK" 'rm -r -f /tmp/x'                'D10: rm -r -f (split flags) was not blocked'
block "$WORK" 'rm --recursive --force /tmp/x'  'D10: rm --recursive --force was not blocked'
block "$WORK" 'git push -f origin x'           'D10: git push -f (short flag) was not blocked'
block "$WORK" 'git push --force-with-lease origin x' \
              'D10: --force-with-lease (a different command, same history rewrite) was not blocked'
block "$WORK" 'git push origin +feature:feature' \
              'D10: a + refspec (forced update) was not blocked'
block "$WORK" 'git branch -d --force feature-x' 'D10: git branch -d --force was not blocked'
block "$WORK" 'pip3 install requests'           'D10: pip3 install was not blocked'
block "$WORK" 'npm i left-pad'                  'D10: npm i was not blocked'
block "$WORK" 'npm add left-pad'                'D10: npm add was not blocked'

# ═══ Windows (#830): the gaps that let `rm -rf` through on Git Bash ═══
# All three run on every platform. Each reproduces, on POSIX, the mechanism
# that failed on Windows, so a regression is red on the runner nearest to hand
# rather than only on the one nobody develops on.

# The payload reader decided whether it was the entry point by comparing a
# file:// URL with a path. A Windows path never matched, and neither does a
# POSIX path with a space, so the reader exited 0 with no records and the
# checker allowed everything. A checkout under a spaced path is the POSIX
# reproduction.
SPACED="$TMP/with space/scripts"
mkdir -p "$SPACED" && cp -R "$ROOT/scripts/lib" "$SPACED/" && cp "$CHECKER" "$SPACED/"
rc=$(payload "$WORK" 'rm -rf /tmp/x' | bash "$SPACED/check-command.sh" >/dev/null 2>"$TMP/err"; echo $?)
[ "$rc" = "2" ] || fail "#830: rm -rf was allowed when the checker lives under a path with a space (got $rc)"

# Whatever the reason the reader returns no records, "no command field" is
# not a verdict the checker may draw from that. A reader that exits 0 and says
# nothing stands in for every such reason.
STUB="$TMP/stub-reader/scripts"
mkdir -p "$STUB" && cp -R "$ROOT/scripts/lib" "$STUB/" && cp "$CHECKER" "$STUB/"
printf 'process.exitCode = 0;\n' > "$STUB/lib/hook-payload.mjs"
rc=$(payload "$WORK" 'rm -rf /tmp/x' | bash "$STUB/check-command.sh" >/dev/null 2>"$TMP/err"; echo $?)
[ "$rc" = "2" ] || fail "#830: a reader that returned no records did not block (got $rc)"
grep -q 'cwd' "$TMP/err" || fail "#830: the empty-reader refusal did not say what was missing"

# Git Bash rewrites an argv word that starts with `/` into a Windows path, so
# a command handed to the analyser on argv lost its first word. The command
# now travels through a file; an absolute path to rm must still be read as rm.
block "$WORK" '/bin/rm -rf /tmp/x' '#830: rm -rf spelled with an absolute path was not blocked'
# …and the Windows spellings of the same program are still rm.
block "$WORK" '"C:\Program Files\Git\usr\bin\rm.exe" -rf x' '#830: rm.exe by a Windows path was not blocked'
block "$WORK" 'RM.EXE -rf x' '#830: rm in another letter case was not blocked'

# ═══ #838: nested forms are taken apart before they are judged ═══════
# Every payload below is only read; the sentinel check above already proves
# the checker never runs what it judges. All of them run on every platform.

# Command substitution and backticks, bare, in double quotes, in an
# assignment, inside ${...} and nested.
block "$WORK" 'echo "$(rm -rf /tmp/x)"'            '#838: rm -rf inside a double-quoted $(...) was not blocked'
block "$WORK" 'echo `rm -rf /tmp/x`'               '#838: rm -rf inside backticks was not blocked'
block "$WORK" 'echo "`git reset --hard`"'          '#838: git reset --hard inside double-quoted backticks was not blocked'
block "$WORK" 'X=$(git push --force origin x) true' '#838: a forced push inside an assignment substitution was not blocked'
block "$WORK" 'echo "${a:-$(git branch -D x)}"'    '#838: git branch -D inside ${...:-$(...)} was not blocked'
block "$WORK" 'echo "$(echo "$(rm -rf /tmp/x)")"'  '#838: rm -rf two substitutions deep was not blocked'
# An unquoted heredoc still expands $(...) and backticks; a quoted one does not.
block "$WORK" "$(printf 'cat <<EOF\n$(rm -rf /tmp/x)\nEOF\n')" '#838: $(...) in an unquoted heredoc body was not blocked'
block "$WORK" "$(printf 'cat <<EOF\n`rm -rf /tmp/x`\nEOF\n')"  '#838: backticks in an unquoted heredoc body were not blocked'
allow "$WORK" "$(printf "cat <<'EOF'\n\$(rm -rf /tmp/x)\nEOF\n")" '#838: $(...) in a quoted heredoc body was treated as an execution'
# Only a real heredoc operator starts a body. The old line-based stripper took
# `<<EOF` inside quotes, and the `<<` of a here-string, for one, and dropped
# the real command on the next line along with it.
block "$WORK" "$(printf 'echo "<<EOF"\nrm -rf /tmp/x')" '#838: a quoted <<EOF hid the next line'
block "$WORK" "$(printf 'cat <<< x\nrm -rf /tmp/x')"    '#838: a here-string hid the next line'
# `<<` in arithmetic is a shift, and a heredoc's delimiter is read as bash
# reads it; neither may swallow the command on the next line.
block "$WORK" "$(printf '((a = 1<<2))\nrm -rf /tmp/x')"   '#838: an arithmetic shift was read as a heredoc and hid the next line'
block "$WORK" "$(printf '((a = 1<<2))\nrm -rf /tmp/x\n2')" '#838: an arithmetic shift ended a fake heredoc on a later line'
block "$WORK" "$(printf 'for ((i=0; i<<1; i++)); do :; done\nrm -rf /tmp/x')" '#838: a shift in for ((...)) hid the next line'
block "$WORK" "$(printf "cat <<\$'E'\nhi\nE\nrm -rf /tmp/x")" "#838: a \$'E' heredoc delimiter was read as \$E and hid the next line"
block "$WORK" "$(printf 'cat <<EOF\nnever closed\nrm -rf /tmp/x')" '#838: a heredoc with no closing delimiter was not treated as undecidable'
allow "$WORK" 'echo "$((1<<2))"'                         '#838: a shift in $((...)) was read as a heredoc'
allow "$WORK" 'echo $((1<<2))'                           '#838: an unquoted $((...)) shift was read as a heredoc'
allow "$WORK" 'for ((i=0;i<3;i++)); do echo $i; done'    '#838: a for ((...)) loop was blocked'
# `((` is arithmetic only when the inner paren closes right before the outer
# one; `((cmd) )` and `((a);(b))` are nested subshells, and bash runs them.
block "$WORK" '((rm -rf /tmp/x) )'                       '#838: rm -rf in nested subshells ((cmd) ) was taken for arithmetic'
block "$WORK" '((rm -rf /tmp/x);(echo))'                 '#838: rm -rf in ((a);(b)) was taken for arithmetic'
block "$WORK" 'x=$( ((rm -rf /tmp/x) ) )'                '#838: rm -rf in ((cmd) ) inside $(...) was taken for arithmetic'
block "$WORK" 'echo $((rm -rf /tmp/x) )'                 '#838: $((cmd) ) was taken for arithmetic instead of a command substitution'
block "$WORK" 'if ((rm -rf /tmp/x) ); then :; fi'        '#838: ((cmd) ) after if was taken for arithmetic'
block "$WORK" '((1)) && ((rm -rf /tmp/x) )'              '#838: ((cmd) ) after real arithmetic was taken for arithmetic'
# bash and zsh must both be covered. zsh finds the parens closing `((`
# without regard to quotes, so a quoted paren can turn what bash reads as
# arithmetic into subshells that zsh runs; a region with a quote is never
# taken for arithmetic.
block "$WORK" "((rm -rf /tmp/x ')' ))"                   '#838: a quoted paren inside ((...)) let rm -rf through under zsh'
block "$WORK" '((rm -rf /tmp/x; echo ")" ))'             '#838: a double-quoted paren inside ((...)) let rm -rf through'
block "$WORK" "((rm -rf /tmp/x \$')' ))"                 "#838: a \$'...' paren inside ((...)) let rm -rf through"
block "$WORK" "if ((rm -rf /tmp/x ')' )); then :; fi"    '#838: a quoted paren inside ((...)) after if let rm -rf through'
block "$WORK" "echo \$((rm -rf /tmp/x ')' ))"            '#838: a quoted paren inside $((...)) let rm -rf through'
block "$WORK" 'echo $((rm -rf /tmp/x ")" ))'             '#838: a double-quoted paren inside $((...)) let rm -rf through'
block "$WORK" "echo \"\$((rm -rf /tmp/x ')' ))\""        '#838: a quoted paren inside a double-quoted $((...)) let rm -rf through'
# Arithmetic text is judged too, so a command dressed as arithmetic still
# reads as one.
block "$WORK" '(( (rm -rf /tmp/x) ))'                    '#838: rm -rf inside real arithmetic parens was not judged'
allow "$WORK" 'echo $((1<<2)) $((3>>1))'                 '#838: two arithmetic shifts were blocked'
# Arithmetic has no comments; `#` there is a number base. A substitution
# after it still runs.
block "$WORK" '(( 1 #$(rm -rf /tmp/x) ))'                '#838: a # inside ((...)) hid a substitution'
block "$WORK" 'echo $(( 1 #$(rm -rf /tmp/x) ))'          '#838: a # inside $((...)) hid a substitution'
block "$WORK" 'echo "$(( 1 #$(rm -rf /tmp/x) ))"'        '#838: a # inside a double-quoted $((...)) hid a substitution'
block "$WORK" '(( 1 #`rm -rf /tmp/x` ))'                 '#838: a # and backticks inside ((...)) were not treated as undecidable'
block "$WORK" 'for (( i=0 #$(rm -rf /tmp/x); i<1; i++ )); do :; done' '#838: a # inside for ((...)) hid a substitution'
block "$WORK" '(( 1 #"$(rm -rf /tmp/x)" ))'              '#838: a quoted substitution after # inside ((...)) was not blocked'
block "$WORK" '(( 1 #"x" $(rm -rf /tmp/x) ))'            '#838: a quote inside ((...)) was not treated as undecidable'
block "$WORK" 'echo $[ 1 #$(rm -rf /tmp/x) ]'            '#838: a substitution inside $[...] was not judged'
allow "$WORK" 'echo $(( 16#ff ))'                        '#838: a base-16 number in arithmetic was read as a comment'
allow "$WORK" '(( (1+2)*3 ))'                            '#838: grouping parens in arithmetic were blocked'
allow "$WORK" 'echo $[ 1 + 2 ]'                          '#838: plain $[...] arithmetic was blocked'
# bash 3.2 does not nest $[: a `)` inside it closes the enclosing $(...),
# subshell or array, and what follows runs.
block "$WORK" "$(printf 'echo $(echo $[ )\n$(printf rm) -rf /tmp/x\n#] )')" '#838: a ) inside $[ inside $(...) hid the next line'
block "$WORK" "$(printf 'x=( $[ )\n$(printf rm) -rf /tmp/x\n#] )')"         '#838: a ) inside $[ inside an array hid the next line'
# Quotes, backslashes and $(...) in arithmetic are fine unless they hide a
# paren, the only place bash and zsh can disagree on where it ends.
allow "$WORK" '(( "$a" > 1 )) && echo big'               '#838: a quoted variable in ((...)) was blocked'
allow "$WORK" 'echo $(( "$a" + 1 ))'                     '#838: a quoted variable in $((...)) was blocked'
allow "$WORK" "count=\$(( count + \$(echo '3') ))"       '#838: a quoted word in a substitution inside $((...)) was blocked'
allow "$WORK" "echo \$(echo \$(( 1 + \$(printf '%d' 2) )))" '#838: nested substitution and arithmetic were blocked'
allow "$WORK" 'echo $(( x \* 2 ))'                       '#838: a backslash in $((...)) was blocked'
allow "$WORK" 'n=$(( $(wc -l < "$f") + 1 ))'             '#838: a quoted path in a substitution inside $((...)) was blocked'
allow "$WORK" "total=\$(( \$(jq '.items | length' f.json) * 2 ))" '#838: a quoted jq filter inside $((...)) was blocked'
# bash extglob patterns are not zsh glob qualifiers.
allow "$WORK" 'ls !(*.e2e.ts)'                           '#838: an extglob !(...) was taken for a glob qualifier'
allow "$WORK" 'ls @(*.e2e.ts|*.spec.ts)'                 '#838: an extglob @(...) was taken for a glob qualifier'

# zsh spellings that run a command: precommand modifiers, repeat, always,
# a brace body after [[ ]], =cmd, and code taken from a word.
block "$WORK" 'noglob rm -rf /tmp/x'                     '#838: rm -rf behind zsh noglob was not blocked'
block "$WORK" 'nocorrect rm -rf /tmp/x'                  '#838: rm -rf behind zsh nocorrect was not blocked'
block "$WORK" '- rm -rf /tmp/x'                          '#838: rm -rf behind the zsh - modifier was not blocked'
block "$WORK" 'repeat 1 rm -rf /tmp/x'                   '#838: rm -rf behind zsh repeat was not blocked'
block "$WORK" '{ :; } always { rm -rf /tmp/x }'          '#838: rm -rf in a zsh always block was not blocked'
block "$WORK" 'if [[ 1 ]] { rm -rf /tmp/x; }'            '#838: rm -rf in a zsh [[ ]] { } body was not blocked'
block "$WORK" '=rm -rf /tmp/x'                           '#838: zsh =rm was not read as rm'
block "$WORK" "echo *(e:'rm -rf /tmp/x':)"               '#838: a zsh (e:...:) glob qualifier was not treated as undecidable'
block "$WORK" 'echo *(+nuke)'                            '#838: a zsh (+fn) glob qualifier was not treated as undecidable'
block "$WORK" "x='\$(rm -rf /tmp/x)'; echo \${(e)x}"     '#838: zsh ${(e)x} was not treated as undecidable'
block "$WORK" "x='\$(rm -rf /tmp/x)'; echo \${x@P}"      '#838: bash ${x@P} was not treated as undecidable'
allow "$WORK" 'diff <(sort a.example) <(sort b)'         '#838: a process substitution was taken for a glob qualifier'
allow "$WORK" "x='a[\$(rm -rf /tmp/x)]'; (( x ))"        '#838 limit: an array subscript inside a variable is not followed'
allow "$WORK" 'x=$(( $(wc -l < notes.txt) + 1 ))'        '#838: a harmless substitution inside arithmetic was blocked'
# bash 3.2 ends a heredoc inside $(...) at `EOF)`, later versions do not.
block "$WORK" "$(printf "x=\$(cat <<'EOF'\nhi\nEOF)\nrm -rf /tmp/x\ny=\$(cat <<'EOF'\nEOF\n)")" \
              '#838: a heredoc closed by EOF) inside $(...) was not treated as undecidable'
# The usual way to pass a commit message or PR body: a quoted heredoc inside
# $(...). Its body is prose, apostrophes, stray parens and backticks included.
allow "$WORK" "$(printf "git commit -m \"\$(cat <<'EOF'\nfix: the user's input\nEOF\n)\"")" \
              "#838: an apostrophe in a quoted heredoc inside \$(...) was blocked"
allow "$WORK" "$(printf "git commit -m \"\$(cat <<'EOF'\n- Don't do it\nEOF\n)\"")" \
              "#838: Don't in a quoted heredoc inside \$(...) was blocked"
allow "$WORK" "$(printf "git commit -m \"\$(cat <<'EOF'\n- step (see below\nEOF\n)\"")" \
              '#838: an unbalanced paren in a quoted heredoc inside $(...) was blocked'
allow "$WORK" "$(printf "git commit -m \"\$(cat <<'EOF'\n- one \` backtick\nEOF\n)\"")" \
              '#838: an odd backtick in a quoted heredoc inside $(...) was blocked'
block "$WORK" "$(printf "git commit -m \"\$(cat <<'EOF'\nfix\nEOF\n)\" && rm -rf /tmp/x")" \
              '#838: rm -rf after a heredoc-in-$(...) commit was not blocked'

# $'...' is decoded, and a backslash-newline joins words, as bash does.
block "$WORK" "\$'rm' -rf /tmp/x"                  "#838: rm spelled \$'rm' was not blocked"
block "$WORK" "\$'\\x72m' -rf /tmp/x"              "#838: rm spelled with a \$'\\x..' escape was not blocked"
block "$WORK" "bash -c \$'rm -rf /tmp/x'"          "#838: bash -c with a \$'...' argument was not blocked"
block "$WORK" "$(printf 'bash -c "rm -r\\\nf /tmp/x"')" '#838: a backslash-newline inside double quotes hid rm -rf'
block "$WORK" "$(printf 'r\\\nm -rf /tmp/x')"     '#838: a backslash-newline inside the command name hid rm'

# Shells, keywords and wrappers that run the rest of a line.
block "$WORK" 'bash -lc "rm -rf /tmp/x"'           '#838: bash -lc (c among other short options) was not blocked'
block "$WORK" 'eval rm -rf /tmp/x'                 '#838: eval with several words was not blocked'
block "$WORK" 'if true; then rm -rf /tmp/x; fi'    '#838: rm -rf after then was not blocked'
block "$WORK" 'for b in x; do git branch -D "$b"; done' '#838: git branch -D after do was not blocked'
block "$WORK" '{ rm -rf /tmp/x; }'                 '#838: rm -rf in a brace group was not blocked'
block "$WORK" 'sudo -u root rm -rf /tmp/x'         '#838: rm -rf behind sudo was not blocked'
block "$WORK" 'timeout 5 rm -rf /tmp/x'            '#838: rm -rf behind timeout was not blocked'
block "$WORK" "env -S 'rm -rf /tmp/x'"             '#838: rm -rf through env -S was not blocked'
block "$WORK" 'ls | xargs rm -rf'                  '#838: rm -rf behind xargs was not blocked'
block "$WORK" 'find . -name x -exec rm -rf {} \;'  '#838: rm -rf through find -exec was not blocked'

# Fail-closed: what cannot be taken apart blocks.
block "$WORK" '"$(command -v rm)" -rf /tmp/x'      '#838: a substitution inside a quoted command word was not blocked'
block "$WORK" 'echo "$(rm -rf /tmp/x"'             '#838: an unterminated $( was not treated as undecidable'
block "$WORK" 'echo `rm -rf /tmp/x'                '#838: an unterminated backtick was not treated as undecidable'
block "$WORK" 'echo $(echo $(echo $(echo $(echo $(echo $(echo $(echo $(echo $(echo hi)))))))))' \
              '#838: nesting deeper than the analyser goes was skipped instead of blocked'
grep -q '巢狀超過' "$TMP/err" || fail "#838: the depth refusal did not say why: $(head -1 "$TMP/err")"

# Still prose, still allowed: single quotes, comments, here-strings, and a
# substitution whose command is harmless.
allow "$WORK" "git commit -m 'never \$(rm -rf /tmp/x) here'" '#838: $(...) inside single quotes was treated as an execution'
allow "$WORK" 'echo hi # $(rm -rf /tmp/x)'         '#838: $(...) inside a comment was treated as an execution'
allow "$WORK" 'cat <<< "rm -rf /tmp/x"'            '#838: a here-string was treated as an execution'
allow "$WORK" 'echo "branch: $(git status)"'       '#838: a harmless substitution was blocked'

# Deliberately not covered, and listed as such in the refusal and the doc.
# If one of these starts blocking, move it out of LIMITS and the doc too.
allow "$WORK" '$RM -rf /tmp/x'                     '#838 limit: a variable in command position is not analysed'
allow "$WORK" "alias nuke='rm -rf'; nuke /tmp/x"   '#838 limit: an alias is not followed'
allow "$WORK" "echo 'rm -rf /tmp/x' | bash"        '#838 limit: a command fed to a shell on stdin is not analysed'
allow "$WORK" 'bash ./cleanup.sh'                  '#838 limit: a script file is not read'
allow "$WORK" 'find . -name x -delete'             '#838 limit: find -delete is not on the rule table'
allow "$WORK" 'git clean -fdx'                     '#838 limit: git clean is not on the rule table'
allow "$WORK" 'echo cm0gLXJmIHgK | base64 -d | bash' '#838 limit: an encoding other than -EncodedCommand is not decoded'
allow "$WORK" "powershell -c 'Start-Process cmd -ArgumentList \"/c rd /s /q build\"'" \
              '#838 limit: a program that passes a command on as an argument is not followed'
run "$WORK" 'echo "$(rm -rf /tmp/x)"' >/dev/null
grep -q '刻意不涵蓋' "$TMP/err" || fail "#838: the refusal did not list the forms it leaves alone"
grep -q 'stdin' "$TMP/err"      || fail "#838: the list of forms left alone did not name stdin"

# ═══ #838: Windows-native recursive deletes ══════════════════════════
# Judged from the string on every platform, so a regression is red on any
# runner. Nothing here reaches cmd or PowerShell.

# cmd: rd/rmdir /s and del/erase /s, with or without /q, in any letter case,
# with the switches glued on, and with Git Bash's doubled slashes.
block "$WORK" 'cmd /c rmdir /s /q build'           '#838: cmd /c rmdir /s /q was not blocked'
block "$WORK" 'cmd //c rd /s build'                '#838: cmd //c rd /s was not blocked'
block "$WORK" 'cmd //c rd //s //q build'           '#838: cmd //c rd //s //q (Git Bash spelling) was not blocked'
block "$WORK" 'cmd //c "del /s /q *.tmp"'          '#838: cmd del /s /q was not blocked'
block "$WORK" 'cmd /c erase /S *.tmp'              '#838: cmd erase /S was not blocked'
block "$WORK" 'CMD.EXE /C "RD /S /Q build"'        '#838: CMD.EXE /C RD /S /Q in upper case was not blocked'
block "$WORK" 'cmd //c "rd/s/q build"'             '#838: rd with glued switches was not blocked'
block "$WORK" 'cmd /c "if exist build rd /s /q build"' '#838: rd /s after a cmd if condition was not blocked'
block "$WORK" 'cmd /c "echo hi & rd /s /q build"'  '#838: rd /s after & inside cmd was not blocked'
block "$WORK" 'cmd /c call rd /s /q build'         '#838: rd /s behind call was not blocked'
grep -q '10' "$TMP/err" || fail "#838: the cmd refusal did not name hard rule 10"
allow "$WORK" 'cmd /c "rd build"'                  '#838: a non-recursive rd was blocked'
allow "$WORK" 'cmd //c del notes.tmp'              '#838: a non-recursive del was blocked'
allow "$WORK" 'cmd /c "echo hi ^& rd /s build"'    '#838: a caret-escaped & inside cmd was treated as a separator'

# PowerShell: Remove-Item -Recurse and its aliases, any case, any abbreviation.
block "$WORK" "powershell -Command 'Remove-Item -Recurse -Force build'" '#838: Remove-Item -Recurse -Force was not blocked'
block "$WORK" "pwsh -c 'rm -r -fo build'"          '#838: PowerShell rm -r -fo was not blocked'
block "$WORK" "powershell -c 'ri build -Recurse'"  '#838: PowerShell ri -Recurse was not blocked'
block "$WORK" "powershell -NoProfile -c 'rmdir -r build'" '#838: PowerShell rmdir -r was not blocked'
block "$WORK" "POWERSHELL.EXE -C 'REMOVE-ITEM -RECURSE build'" '#838: Remove-Item in upper case was not blocked'
block "$WORK" "powershell 'Get-ChildItem build | ForEach-Object { Remove-Item \$_ -Recurse }'" \
              '#838: Remove-Item -Recurse inside a script block was not blocked'
block "$WORK" "powershell -c 'iex \"Remove-Item -r build\"'" '#838: Remove-Item -r through Invoke-Expression was not blocked'
block "$WORK" "powershell -c 'cmd /c rd /s /q build'" '#838: cmd rd /s called from PowerShell was not blocked'
block "$WORK" "pwsh -c 'git push --force origin x'" '#838: a forced push from PowerShell was not blocked'
# PowerShell takes an en dash, em dash or horizontal bar for the hyphen.
block "$WORK" "powershell -c 'Remove-Item $(printf '\342\200\223')Recurse build'" '#838: -Recurse spelled with an en dash was not blocked'
block "$WORK" "powershell -c 'Remove-Item $(printf '\342\200\224')Recurse build'" '#838: -Recurse spelled with an em dash was not blocked'
block "$WORK" "powershell $(printf '\342\200\223')Command 'Remove-Item -Recurse build'" '#838: -Command spelled with an en dash was not blocked'
block "$WORK" "powershell -c 'iex $(printf '\342\200\225')Command \"Remove-Item -r build\"'" '#838: iex -Command spelled with a horizontal bar was not blocked'
# "Remove-Item -Recurse x", UTF-16LE, base64: what -EncodedCommand carries.
block "$WORK" 'powershell -EncodedCommand UgBlAG0AbwB2AGUALQBJAHQAZQBtACAALQBSAGUAYwB1AHIAcwBlACAAeAA=' \
              '#838: Remove-Item -Recurse in -EncodedCommand was not blocked'
block "$WORK" 'powershell -enc not-base64!'        '#838: an undecodable -EncodedCommand was not treated as undecidable'
block "$WORK" 'powershell -c "Remove-Item -r $DIR"' '#838: a bash-expanded PowerShell command was not treated as undecidable'
allow "$WORK" "powershell -c 'Remove-Item build'"  '#838: a non-recursive Remove-Item was blocked'
allow "$WORK" "powershell -c 'Remove-Item -Recurse:\$false build'" '#838: -Recurse:$false was read as recursive'
allow "$WORK" "powershell -c 'Get-ChildItem -Recurse'" '#838: -Recurse on a command that deletes nothing was blocked'
allow "$WORK" 'powershell -File cleanup.ps1'       '#838 limit: a PowerShell script file is not read'

# ═══ D7: the entry guards, all of which block ════════════════════════

guard() { # guard <description> <env-prefix...> -- builds a crippled environment
  :
}

# node missing — bash itself must stay reachable, or the test measures the
# shebang failing to resolve rather than the guard.
# bash is invoked by absolute path rather than found through the stripped
# PATH: on Git Bash `ln -s` copies bash.exe away from the msys-2.0.dll it
# needs, so the copy exits 127 before the checker runs (#830). The symlink
# stays for POSIX, where the checker may still look bash up by name.
BASH_BIN=$(command -v bash)
mkdir -p "$TMP/onlybash" && ln -sf "$(command -v bash)" "$TMP/onlybash/bash"
rc=$(payload "$WORK" 'ls' | env PATH="$TMP/onlybash" "$BASH_BIN" "$CHECKER" >/dev/null 2>"$TMP/err"; echo $?)
[ "$rc" = "2" ] || fail "D7: a missing node did not block (got $rc)"

# payload that is not JSON
rc=$(printf 'not json' | "$CHECKER" >/dev/null 2>"$TMP/err"; echo $?)
[ "$rc" = "2" ] || fail "D7: an unparseable payload did not block (got $rc)"

# payload missing the fields this event must carry
rc=$(printf '{"hook_event_name":"PreToolUse"}' | "$CHECKER" >/dev/null 2>"$TMP/err"; echo $?)
[ "$rc" = "2" ] || fail "D7: a payload missing required fields did not block (got $rc)"

# a cwd that is not a git repository
rc=$(payload "$TMP" 'ls' | "$CHECKER" >/dev/null 2>"$TMP/err"; echo $?)
[ "$rc" = "2" ] || fail "D7: failing to locate the repository did not block (got $rc)"

# Everything a checker says goes to stderr; stdout belongs to H1 alone.
run "$WORK" 'rm -rf /tmp/x' >/dev/null
[ -s "$TMP/out" ] && fail "the command checker wrote to stdout"

if [ "$failures" -eq 0 ]; then
  echo "check-command-tests: OK"
else
  echo "check-command-tests: $failures failure(s)"
  exit 1
fi
