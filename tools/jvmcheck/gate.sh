#!/usr/bin/env bash
# usage: gate.sh <module android dir | app android/app dir>...   compile each one's whole src/main (nothing dropped)
#        gate.sh --all <repo root>          every module (apps/*/modules/*/android, packages/*/android) and every
#                                           app's own code (apps/*/android/app)
# Compile-only Android gate for this container (no Android SDK, Google Maven blocked). See README.md, "Compile gate".
# Prints each compile error as `<kind> <file>:<line>:<col> <message>` and one `GATE <module> errors=N` line per module,
# where kind is `module` (the module's own code), `stand-in` (tools/jvmcheck/android-stubs), `expo` (expo-modules-core
# from node_modules) or `generated` (R, BuildConfig, AIDL). Exit 0 only when every asked module compiled.
set -u
JC=${JVMCHECK_HOME:-/home/user/jvmcheck}; WORK=${JVMCHECK_WORK:-/home/user/jvmcheck}  # scripts and stand-ins; caches and projects
[ $# -ge 1 ] || { echo "usage: gate.sh <module android dir>... | --all <repo root>" >&2; exit 2; }
if [ "$1" = --all ]; then REPO=$(cd "${2:-.}" && pwd); MODS=()
else MODS=(); for m in "$@"; do MODS+=("$(cd "$m" && pwd)"); done
  REPO=${MODS[0]}; while [ "$REPO" != / ] && [ ! -f "$REPO/pnpm-workspace.yaml" ]; do REPO=$(dirname "$REPO"); done
fi
[ -f "$REPO/pnpm-workspace.yaml" ] || { echo "gate: no repo root (pnpm-workspace.yaml) above the module" >&2; exit 2; }
ALL=$(ls -d "$REPO"/apps/*/modules/*/android "$REPO"/packages/*/android 2>/dev/null | while read -r d; do [ -f "$d/build.gradle" ] && [ -d "$d/src/main" ] && echo "$d"; done)
APPS=$(ls -d "$REPO"/apps/*/android/app 2>/dev/null | while read -r d; do [ -f "$d/build.gradle" ] && [ -d "$d/src/main" ] && echo "$d"; done)
[ ${#MODS[@]} -eq 0 ] && mapfile -t MODS < <(printf '%s\n' "$ALL" "$APPS" | grep -v '^$')
pname() { case "$1" in */android/app) echo "app-$(basename "$(dirname "$(dirname "$1")")")";; *) basename "$(dirname "$1")";; esac; }
P=$WORK/gate-proj/$(echo "$REPO" | md5sum | cut -c1-8); LIB=$WORK/cache/gate/lib; GEN=$P/gen
mkdir -p "$P"; cp "$JC"/gate/settings.gradle.kts "$JC"/gate/build.gradle.kts "$JC"/gate/gradle.properties "$P"/
"$JC"/gate/fetch.sh "$JC"/gate/deps.txt "$LIB" || { echo "gate: could not fetch every jar in deps.txt" >&2; exit 2; }
# Generated sources, as AGP would make them: R (non-transitive), BuildConfig (when on) and the AIDL interfaces.
rm -rf "$GEN"; mkdir -p "$GEN"
ns() { sed -nE 's/^[[:space:]]*namespace[[:space:]]*=?[[:space:]]*["'"'"']([^"'"'"']+)["'"'"'].*/\1/p' "$1/build.gradle" | head -1; }
while read -r d; do
  n=$(basename "$(dirname "$d")"); N=$(ns "$d"); [ -n "$N" ] || { echo "gate: no namespace in $d/build.gradle" >&2; exit 2; }
  python3 -I "$JC"/gate/rgen.py "$GEN/$n" "$N" "$d/src/main/res" || exit 2
  python3 -I "$JC"/gate/bcgen.py "$GEN/$n" "$N" "$d/build.gradle" || exit 2
  A=$(find "$d/src/main/aidl" -name '*.aidl' 2>/dev/null); [ -n "$A" ] && { python3 -I "$JC"/gate/aidl.py "$GEN/$n" $A || exit 2; }
done <<< "$ALL"
EMC=$(ls -d "$REPO"/node_modules/.pnpm/expo-modules-core@*/node_modules/expo-modules-core/android 2>/dev/null | head -1)
[ -n "$EMC" ] || { echo "gate: expo-modules-core is not in node_modules (run pnpm install)" >&2; exit 2; }
python3 -I "$JC"/gate/bcgen.py "$GEN/expo-modules-core" expo.modules "$EMC/build.gradle" || exit 2
python3 -I "$JC"/gate/rgen.py "$GEN/expo-modules-core" expo.modules "$EMC/src/main/res" || exit 2
# The apps' own code: R and BuildConfig as for an app, the plugin-generated PackageList, and the classes of any
# `files("libs/x.aar")` jar its build.gradle names.
while read -r d; do
  [ -n "$d" ] || continue
  n=$(pname "$d"); N=$(ns "$d"); [ -n "$N" ] || { echo "gate: no namespace in $d/build.gradle" >&2; exit 2; }
  python3 -I "$JC"/gate/rgen.py "$GEN/$n" "$N" "$d/src/main/res" || exit 2
  python3 -I "$JC"/gate/bcgen.py "$GEN/$n" "$N" "$d/build.gradle" --app || exit 2
  python3 -I "$JC"/gate/packagelist.py "$GEN/$n" || exit 2
  for f in $(sed -nE 's/^[[:space:]]*(implementation|api|compileOnly)[[:space:]]*\(?[[:space:]]*files\(["'"'"']([^"'"'"']+)["'"'"']\).*/\2/p' "$d/build.gradle"); do
    mkdir -p "$GEN/$n-libs"
    case "$f" in
      *.aar) (cd "$GEN/$n-libs" && unzip -q -o -p "$d/$f" classes.jar > "$(basename "$f" .aar).jar") || { echo "gate: cannot read $d/$f" >&2; exit 2; }
        # The aar's own R, as AGP generates it for the app from the aar's R.txt and manifest package.
        APKG=$(unzip -p "$d/$f" AndroidManifest.xml | grep -o 'package="[^"]*"' | head -1 | cut -d'"' -f2)
        if [ -n "$APKG" ] && unzip -l "$d/$f" R.txt > /dev/null 2>&1; then
          unzip -p "$d/$f" R.txt > "$GEN/$n-libs/R.txt" && python3 -I "$JC"/gate/rtxt.py "$GEN/$n" "$APKG" "$GEN/$n-libs/R.txt" || exit 2
        fi;;
      *.jar) cp "$d/$f" "$GEN/$n-libs/";;
    esac
  done
done <<< "$APPS"
TASKS=(); for m in "${MODS[@]}"; do TASKS+=(":$(pname "$m"):classes"); done
/opt/gradle-8.14.3/bin/gradle --console=plain -p "$P" -Prepo="$REPO" -Pjc="$JC" -Plib="$LIB" -Pgen="$GEN" --continue "${TASKS[@]}" > "$P/out.log" 2>&1
# Kotlin: `e: file:///path:line:col message`; Java: `/path:line: error: message`.
{ sed -nE 's#^e: file://([^:]+):([0-9]+):([0-9]+) (.*)$#\1:\2:\3 \4#p' "$P/out.log"
  sed -nE 's#^(/[^:]+\.java):([0-9]+): error: (.*)$#\1:\2:0 \3#p' "$P/out.log"; } | sort -u > "$P/errors.raw"
kind() { case "$1" in "$JC"/android-stubs/*) echo stand-in;; "$GEN"/*) echo generated;; "$EMC"/*) echo expo;; "$REPO"/*) echo module;; *) echo other;; esac; }
: > "$P/errors"; while IFS= read -r l; do f=${l%%:*}; echo "$(kind "$f") ${l#"$REPO"/}" >> "$P/errors"; done < "$P/errors.raw"
cat "$P/errors"
grep -E "^(FAILURE|> Could not|Could not)|gate:|FAILED$" "$P/out.log" | sort -u | head -20
rc=0
for m in "${MODS[@]}"; do
  n=$(pname "$m"); rel=${m#"$REPO"/}
  c=$(grep -c "^module $rel/" "$P/errors")
  # Gradle runs a module's `classes` task only after its Kotlin and Java compiled, and those of everything it uses.
  if [ "$c" = 0 ] && grep -qE "^> Task :$n:classes( UP-TO-DATE)?$" "$P/out.log"; then s=ok
  elif [ "$c" = 0 ]; then s="not compiled (a dependency or stand-in failed)"; rc=1
  else s=failed; rc=1; fi
  echo "GATE $n errors=$c $s"
done
echo "stand-in/expo/generated errors: $(grep -vc '^module ' "$P/errors")  (full log: $P/out.log)"
exit $rc
