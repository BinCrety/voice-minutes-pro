#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PUBLIC_DIR="${PUBLIC_DIR:-$(dirname "$PROJECT_DIR")/录音转文字-public}"
REPO_SLUG="${REPO_SLUG:-BinCrety/voice-minutes-pro}"
COMMIT_MSG="${1:-Update public snapshot}"
PRIVATE_PATTERNS_FILE="$PROJECT_DIR/data/private-patterns.txt"

TMP_STAGE="$(mktemp -d)"
trap 'rm -rf "$TMP_STAGE"' EXIT

echo "1. Exporting clean snapshot from HEAD..."
git -C "$PROJECT_DIR" archive HEAD | tar -x -C "$TMP_STAGE"

echo "2. Stripping private prototypes, local build artifacts, and data directory..."
rm -rf "$TMP_STAGE/docs/ui-prototype.html" "$TMP_STAGE/智声纪要 Pro.app" "$TMP_STAGE/data"

if ! grep -qx '智声纪要 Pro.app/' "$TMP_STAGE/.gitignore" 2>/dev/null; then
  printf '\n智声纪要 Pro.app/\n' >> "$TMP_STAGE/.gitignore"
fi

echo "3. Running privacy and secret scan on exported snapshot..."
SCAN_REGEX='AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z]{20,}|gho_[0-9A-Za-z]+|/Users/'"hongbin"
if grep -rnIE "$SCAN_REGEX" "$TMP_STAGE"; then
  echo "❌ Privacy scan failed: secret or personal path detected!"
  exit 1
fi

if [ -f "$PRIVATE_PATTERNS_FILE" ]; then
  while IFS= read -r pattern || [ -n "$pattern" ]; do
    [ -z "$pattern" ] && continue
    case "$pattern" in
      \#*) continue ;;
    esac
    if grep -rnIF "$pattern" "$TMP_STAGE"; then
      echo "❌ Privacy scan failed: private pattern matched ($pattern)!"
      exit 1
    fi
  done < "$PRIVATE_PATTERNS_FILE"
fi

echo "✅ Privacy scan passed cleanly."

echo "4. Syncing clean snapshot into $PUBLIC_DIR..."
mkdir -p "$PUBLIC_DIR"
rsync -a --delete --exclude='.git' "$TMP_STAGE/" "$PUBLIC_DIR/"

if [ ! -d "$PUBLIC_DIR/.git" ]; then
  git -C "$PUBLIC_DIR" init -b main
fi

git -C "$PUBLIC_DIR" config user.name "BinCrety"
git -C "$PUBLIC_DIR" config user.email "61447950+BinCrety@users.noreply.github.com"

git -C "$PUBLIC_DIR" add -A
if ! git -C "$PUBLIC_DIR" diff --cached --quiet || ! git -C "$PUBLIC_DIR" rev-parse --verify HEAD >/dev/null 2>&1; then
  git -C "$PUBLIC_DIR" commit -m "$COMMIT_MSG"
else
  echo "ℹ️ No changes to commit in public snapshot."
fi

echo "5. Publishing to GitHub ($REPO_SLUG)..."
if gh repo view "$REPO_SLUG" >/dev/null 2>&1; then
  if ! git -C "$PUBLIC_DIR" remote get-url origin >/dev/null 2>&1; then
    git -C "$PUBLIC_DIR" remote add origin "https://github.com/$REPO_SLUG.git"
  fi
  git -C "$PUBLIC_DIR" push -u origin main
else
  gh repo create "$REPO_SLUG" \
    --public \
    --source="$PUBLIC_DIR" \
    --remote=origin \
    --push \
    --description "智声纪要 Pro：基于 Mac 本地 Whisper 与大模型精修的可回听会议纪要及 Obsidian 双向同步工作台"
fi

echo "✅ Published successfully to https://github.com/$REPO_SLUG"
