#!/bin/zsh
# Copies the Petal parsers this app reuses from the Petal checkout, so the two never drift by hand.
# Petal first, Forge after: edits happen in Petal, then this script brings them over.
set -eu
here="${0:A:h}/.."
for src in "$HOME/CascadeProjects/pastel-term/src/shared" "$HOME/CascadeProjects/pastel-codegeist/src/shared"; do
  if [ -f "$src/headline.ts" ]; then
    cp "$src/headline.ts" "$here/static/panel/src/petal/headline.ts"
    echo "synced headline.ts from $src"
    exit 0
  fi
done
echo "no Petal checkout with src/shared/headline.ts found" >&2
exit 1
