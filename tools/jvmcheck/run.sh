#!/usr/bin/env bash
# usage: run.sh <module android dir> [test-class-filter]
# JVM-only check for an Expo module's pure Kotlin (this container has no Android SDK and no Google Maven).
# Compiles main/test .kt files that import nothing from Expo or React Native and, from Android or androidx, only classes
# that have a stand-in in stubs/ (signatures only; every method throws). Drops files the compiler cannot resolve (they lean
# on Android code the stubs do not cover) and the files in exclude.txt, then runs the JUnit tests that are left.
# The compile errors that dropped files are kept in <proj>/l.errors (the path is printed).
set -u
JC=${JVMCHECK_HOME:-/home/user/jvmcheck}
MOD=$(cd "$1" && pwd); FILTER=${2:-}
REL=$(echo "$MOD" | sed -E 's#^.*/(apps|packages)/#\1/#'); CKEY=$(echo "$REL" | tr / _); WKEY=$(echo "$MOD" | md5sum | cut -c1-8)
C=$JC/cache/$CKEY; P=$JC/proj/$WKEY; mkdir -p $JC/cache $P
cp $JC/build.gradle.kts $JC/settings.gradle.kts $P/
G="/opt/gradle-8.14.3/bin/gradle -q -p $P -Pmodule=$MOD -Plists=$P/l -Pstubs=$JC/stubs"
# Android and androidx classes that have a stand-in, one name per line (a nested class or member is covered by its class).
(cd $JC/stubs 2>/dev/null && find . -name '*.java' | sed -E 's#^\./##; s#\.java$##; s#/#.#g') > $P/l.stubbed || : > $P/l.stubbed
uncovered() { # stdin: imported names; prints the ones no stand-in covers
  while read -r imp; do
    imp=${imp%.\*}; ok=
    while read -r s; do case "$imp" in "$s"|"$s".*) ok=1; break;; esac; done < $P/l.stubbed
    [ -z "$ok" ] && echo "$imp"
  done
}
pure() { # args: files; prints those whose imports all exist on the JVM or as a stand-in
  for f in "$@"; do
    grep -q -E '^import (expo\.modules\.kotlin|com\.facebook|net\.zetetic|org\.eclipse|com\.google\.android)' "$f" && continue
    [ -z "$(grep -E '^import (android|androidx)\.' "$f" | sed -E 's/^import ([^ ]+).*/\1/' | uncovered)" ] && echo "$f"
  done
}
# This module's lines in exclude.txt: files that compile against the stand-ins but whose tests need real Android.
grep -E "^$REL/" $JC/exclude.txt 2>/dev/null | sed -E "s#^$REL/##; s/[[:space:]]*#.*$//; s/[[:space:]]+$//" > $P/l.exclude
# Fresh candidates every run (new files count), minus excluded files.
(cd "$MOD" && pure $(find src/main -name '*.kt')) | grep -vxF -f $P/l.exclude > $P/l.main || true
(cd "$MOD" && pure $(find src/test -name '*.kt')) | grep -vxF -f $P/l.exclude > $P/l.test || true
# The drop cache is per run only: a file dropped in one worktree (for example because a file it uses failed
# to compile there) must not stay dropped everywhere else. Start clean each run.
: > $C.dropped; : > $P/l.errors
stage() { for k in main test; do rm -rf $P/l.src$k; mkdir -p $P/l.src$k; while read -r f; do [ -n "$f" ] && ln -s "$MOD/$f" "$P/l.src$k/$(echo "$f" | tr / _)"; done < $P/l.$k; done; }
for round in $(seq 1 200); do
  stage
  OUT=$($G compileTestKotlin 2>&1)
  echo "$OUT" | grep -E '^e: ' >> $P/l.errors
  BAD=$(echo "$OUT" | grep -oE '^e: file://[^:]+\.kt' | sed 's#^e: file://##' | xargs -r -n1 readlink -f | sed "s#^$MOD/##" | sort -u)
  [ -z "$BAD" ] && break
  for f in $BAD; do
    echo "$f" >> $C.dropped
    for k in main test; do grep -vxF "$f" $P/l.$k > $P/tmp; mv $P/tmp $P/l.$k; done
    echo "dropped (needs Android or a dropped file): $f"
  done
done
echo "$OUT" | grep -E '^e: ' | head -5
echo "compile errors of dropped files: $P/l.errors"
echo "compiled: $(wc -l < $P/l.main) main, $(wc -l < $P/l.test) test files"
ARGS=(test); [ -n "$FILTER" ] && ARGS+=(--tests "$FILTER")
rm -rf $P/build/test-results; : > $P/l.stubcalls
$G "${ARGS[@]}" --continue 2>&1 | grep -v '^$' | tail -40
R=$P/build/test-results/test
sum() { grep -ho "$1=\"[0-9]*\"" $R/*.xml 2>/dev/null | grep -o '[0-9]*' | paste -sd+ | bc; }
N=$(sum tests); F=$(sum failures); E=$(sum errors)
# A test that reached a stand-in needs real Android even when it caught the exception: list it in exclude.txt.
sort -u $P/l.stubcalls | sed 's/^/stand-in called: /' | head -20
echo "RESULT tests=${N:-0} failures=${F:-0} errors=${E:-0} stubcalls=$(sort -u $P/l.stubcalls | wc -l)"
