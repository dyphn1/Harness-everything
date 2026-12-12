#!/bin/bash
# usage: run.sh <name> <global|project|degraded> <port>
set -u
NAME=$1; MODE=$2; PORT=$3
SRC=<HARNESS_SOURCE>
W=<SCRATCH>/$NAME
rm -rf "$W"; mkdir -p "$W/home" "$W/proj"; echo "print('hi')" > "$W/proj/hello.py"
export HOME="$W/home"; unset XDG_CONFIG_HOME XDG_DATA_HOME XDG_STATE_HOME XDG_CACHE_HOME HARNESS_SYSTEM_ONE_MODE
export OPENCODE_PASSWORD=$(openssl rand -hex 12); export HARNESS_SOURCE="$SRC" HARNESS_PROJECT="$W/proj" PONYTAIL_DEFAULT_MODE=off
extract() { awk -v tag="<!-- opencode-install:$1 -->" '$0==tag{f=1;next} f&&/^```bash/{g=1;next} g&&/^```/{exit} g' "$SRC/opencode-plugin/README.md"; }
case $MODE in
  global|degraded) extract global > "$W/recipe.sh";;
  project) extract project > "$W/recipe.sh";;
esac
(cd "$W/proj" && bash "$W/recipe.sh") > "$W/recipe.log" 2>&1; echo "recipe exit $?" >> "$W/recipe.log"
[ "$MODE" = degraded ] && rm -rf "$HOME/.config/opencode/harness-everything/hooks"
find "$HOME/.config" "$W/proj/.opencode" -maxdepth 3 -name 'harness-enforcement.js' -exec shasum -a 256 {} \; > "$W/entry.sha" 2>/dev/null
shasum -a 256 "$SRC/opencode-plugin/index.mjs" >> "$W/entry.sha"
cd "$W/proj"
opencode serve --port "$PORT" --hostname 127.0.0.1 > "$W/serve.log" 2>&1 < /dev/null &
SP=$!
for i in $(seq 1 60); do curl -s "http://127.0.0.1:$PORT/" >/dev/null 2>&1 && break; sleep 1; done
perl -e 'alarm 240; exec @ARGV' opencode run --server "http://127.0.0.1:$PORT" -m opencode/hy4-flash-free "Read hello.py and reply with one word describing it." > "$W/run.out" 2> "$W/run.err" < /dev/null
echo "run exit $?" >> "$W/run.out"
sleep 45
kill $SP 2>/dev/null; sleep 2; kill -9 $SP 2>/dev/null
find "$HOME/.agents" -type f 2>/dev/null | sed "s|$HOME||" > "$W/state-files.txt"
echo DONE
