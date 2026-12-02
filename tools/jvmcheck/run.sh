#!/usr/bin/env bash
# usage: run.sh <module android dir> [test-class-filter]
# JVM-only check for an Expo module's pure Kotlin (this container has no Android SDK and no Google Maven).
# Compiles main/test .kt files that import nothing from Android, androidx, Expo or React Native, drops files the
# compiler cannot resolve (they lean on Android code), then runs the JUnit tests that are left.
# The pruned file lists are cached per module (relative paths), so later runs in any worktree start from them.
set -u
MOD=$(cd "$1" && pwd); FILTER=${2:-}
REL=$(echo "$MOD" | sed -E 's#^.*/(apps|packages)/#\1/#'); CKEY=$(echo "$REL" | tr / _); WKEY=$(echo "$MOD" | md5sum | cut -c1-8)
C=/home/user/jvmcheck/cache/$CKEY; P=/home/user/jvmcheck/proj/$WKEY; mkdir -p /home/user/jvmcheck/cache $P
cp /home/user/jvmcheck/build.gradle.kts /home/user/jvmcheck/settings.gradle.kts $P/
G="/opt/gradle-8.14.3/bin/gradle -q -p $P -Pmodule=$MOD -Plists=$P/l"
pure() { (cd "$MOD" && grep -L -E '^import (android|androidx|expo\.modules\.kotlin|com\.facebook|net\.zetetic|org\.eclipse|com\.google\.android)' "$@" 2>/dev/null); }
# Fresh candidates every run (new files count), minus files the cache already knows need Android.
(cd "$MOD" && pure $(find src/main -name '*.kt') | grep -v -E '/android/[A-Z][A-Za-z]*\.kt$') > $P/l.main || true
(cd "$MOD" && pure $(find src/test -name '*.kt')) > $P/l.test || true
# The drop cache is per run only: a file dropped in one worktree (for example because a file it uses failed
# to compile there) must not stay dropped everywhere else. Start clean each run.
: > $C.dropped
for k in main test; do grep -vxF -f $C.dropped $P/l.$k > $P/tmp; mv $P/tmp $P/l.$k; done
stage() { for k in main test; do rm -rf $P/l.src$k; mkdir -p $P/l.src$k; while read -r f; do [ -n "$f" ] && ln -s "$MOD/$f" "$P/l.src$k/$(echo "$f" | tr / _)"; done < $P/l.$k; done; }
for round in $(seq 1 200); do
  stage
  OUT=$($G compileTestKotlin 2>&1)
  BAD=$(echo "$OUT" | grep -oE '^e: file://[^:]+\.kt' | sed 's#^e: file://##' | xargs -r -n1 readlink -f | sed "s#^$MOD/##" | sort -u)
  [ -z "$BAD" ] && break
  for f in $BAD; do
    case "$f" in src/test/*) ;; *) ;; esac
    echo "$f" >> $C.dropped
    for k in main test; do grep -vxF "$f" $P/l.$k > $P/tmp; mv $P/tmp $P/l.$k; done
    echo "dropped (needs Android or a dropped file): $f"
  done
done
echo "$OUT" | grep -E '^e: ' | head -5
echo "compiled: $(wc -l < $P/l.main) main, $(wc -l < $P/l.test) test files"
ARGS=(test); [ -n "$FILTER" ] && ARGS+=(--tests "$FILTER")
rm -rf $P/build/test-results
$G "${ARGS[@]}" --continue 2>&1 | grep -v '^$' | tail -40
R=$P/build/test-results/test
sum() { grep -ho "$1=\"[0-9]*\"" $R/*.xml 2>/dev/null | grep -o '[0-9]*' | paste -sd+ | bc; }
N=$(sum tests); F=$(sum failures); E=$(sum errors)
echo "RESULT tests=${N:-0} failures=${F:-0} errors=${E:-0}"
