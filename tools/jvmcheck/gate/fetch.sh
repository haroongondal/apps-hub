#!/usr/bin/env bash
# usage: fetch.sh <deps.txt> <lib dir>
# Downloads each `group:artifact:version[:classifier][@ext]` line of deps.txt from Maven Central into <lib dir>
# (no transitive dependencies) and checks it against the .sha1 Central publishes. It asks Google's mirror of Maven
# Central first (it serves files that repo.maven.apache.org only redirects to another host, such as react-android's
# aar, and it does not rate-limit), then Central itself, retrying with backoff on 429. From an .aar it keeps
# classes.jar (as <artifact>-<version>.jar) and any libs/*.jar inside it. Files already there are kept.
set -u
DEPS=$1; LIB=$2; mkdir -p "$LIB"
MIRRORS="https://maven-central.storage-download.googleapis.com/maven2 https://repo.maven.apache.org/maven2"
get1() { # url out
  for i in $(seq 1 8); do
    code=$(curl -s -L -o "$2.part" -w '%{http_code}' -m 900 "$1")
    [ "$code" = 200 ] && { mv "$2.part" "$2"; return 0; }
    rm -f "$2.part"; case "$code" in 429|5*) sleep $((i * 5));; *) return 1;; esac
  done; return 1
}
get() { # path out: the file and its .sha1, from the first mirror that has both and agrees
  for m in $MIRRORS; do
    get1 "$m/$1" "$2" && get1 "$m/$1.sha1" "$2.sha1" || continue
    want=$(cut -c1-40 "$2.sha1"); have=$(sha1sum "$2" | cut -c1-40); rm -f "$2.sha1"
    [ "$want" = "$have" ] && return 0
    echo "fetch: sha1 mismatch for $m/$1" >&2; rm -f "$2"
  done; echo "fetch: could not get $1" >&2; return 1
}
fail=0
while read -r line; do
  line=${line%%#*}; line=$(echo "$line" | tr -d '[:space:]'); [ -z "$line" ] && continue
  ext=jar; case "$line" in *@*) ext=${line##*@}; line=${line%@*};; esac
  IFS=: read -r g a v c <<< "$line"
  name="$a-$v${c:+-$c}"; out="$LIB/$a-$v.jar"
  [ -s "$out" ] && continue
  url="$(echo "$g" | tr . /)/$a/$v/$name.$ext"
  echo "fetch: $g:$a:$v${c:+:$c}@$ext"
  if [ "$ext" = aar ]; then
    tmp=$(mktemp -d); get "$url" "$tmp/x.aar" || { fail=1; rm -rf "$tmp"; continue; }
    (cd "$tmp" && unzip -q -o x.aar 'classes.jar' 'libs/*.jar' 2>/dev/null)
    for j in "$tmp"/libs/*.jar; do [ -f "$j" ] && cp "$j" "$LIB/$a-$v-$(basename "$j")"; done
    if [ -f "$tmp/classes.jar" ]; then mv "$tmp/classes.jar" "$out"; else echo "fetch: no classes.jar in $url" >&2; fail=1; fi
    rm -rf "$tmp"
  else
    get "$url" "$out" || fail=1
  fi
done < "$DEPS"
exit $fail
