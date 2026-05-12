#!/usr/bin/env bash
# =============================================================================
# Movie Annotation Booster - 一键发布脚本
#
# 功能：
#   1. 接收新版本号（参数），如 1.3.0
#   2. 更新 userscript/movie-annotation-booster.user.js 头部的 @version
#   3. git add / commit / tag v<version> / push（含 tag）
#   4. GitHub Actions 会自动触发 .github/workflows/release.yml
#      -> 创建 Release vX.Y.Z
#      -> 上传 .user.js 作为附件
#      -> 用户的 Tampermonkey 通过 @updateURL 自动获取新版本
#
# 用法：
#   cd movie-annotation-tools
#   ./userscript/release.sh 1.3.0
#   # 或不带参数，脚本会提示当前版本并询问下一个
#
# 前置要求：
#   - 当前目录是 movie-annotation-tools 项目根
#   - 已初始化 git 仓库且 remote 指向 GitHub
#   - 工作区干净（无未提交变更），或变更都将被一起 commit
# =============================================================================
set -e

cd "$(dirname "$0")/.."
PROJECT_ROOT="$(pwd)"
USERJS="userscript/movie-annotation-booster.user.js"

if [ ! -f "$USERJS" ]; then
  echo "❌ 找不到 $USERJS"
  echo "   请确保在 movie-annotation-tools 项目根目录运行"
  exit 1
fi

# ----------------------------------------------------------------------------
# 1. 读取当前版本
# ----------------------------------------------------------------------------
CURRENT_VER=$(grep -E '^// @version' "$USERJS" | head -1 | awk '{print $3}')
if [ -z "$CURRENT_VER" ]; then
  echo "❌ 无法从 $USERJS 读取 @version"
  exit 1
fi

echo "╭─────────────────────────────────────────────────╮"
echo "│  Movie Annotation Booster · 发布工具             │"
echo "╰─────────────────────────────────────────────────╯"
echo ""
echo "  📌 当前版本：v${CURRENT_VER}"

# ----------------------------------------------------------------------------
# 2. 取新版本号（参数或交互）
# ----------------------------------------------------------------------------
NEW_VER="$1"
if [ -z "$NEW_VER" ]; then
  # 推算下一个 patch 版本（比如 1.2.1 → 1.2.2）作为默认建议
  IFS='.' read -r MAJ MIN PAT <<< "$CURRENT_VER"
  SUGGEST="${MAJ}.${MIN}.$((PAT + 1))"
  echo "  💡 建议下一个版本：v${SUGGEST}（patch bump）"
  read -r -p "  请输入新版本号（回车=${SUGGEST}）: " NEW_VER
  NEW_VER="${NEW_VER:-$SUGGEST}"
fi

# 校验格式
if ! echo "$NEW_VER" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "❌ 版本号必须是 X.Y.Z 格式（比如 1.3.0）"
  exit 1
fi

if [ "$NEW_VER" = "$CURRENT_VER" ]; then
  echo "❌ 新版本号与当前版本相同（${NEW_VER}），不能发布"
  exit 1
fi

TAG="v${NEW_VER}"

# 检查 tag 是否已存在
if git rev-parse "$TAG" >/dev/null 2>&1; then
  echo "❌ tag ${TAG} 已存在。如需重发，先 git tag -d ${TAG} && git push origin :refs/tags/${TAG}"
  exit 1
fi

echo ""
echo "  🎯 将发布：v${CURRENT_VER} → v${NEW_VER}"
echo ""

# ----------------------------------------------------------------------------
# 3. 更新 .user.js 头部的 @version
# ----------------------------------------------------------------------------
echo "✏️  [1/4] 更新 $USERJS 的 @version..."
# 用 sed 就地修改（-i'' 兼容 macOS/Linux）
if [[ "$OSTYPE" == "darwin"* ]]; then
  sed -i '' "s|^// @version.*|// @version      ${NEW_VER}|" "$USERJS"
else
  sed -i "s|^// @version.*|// @version      ${NEW_VER}|" "$USERJS"
fi

# 校验是否写入成功
WRITTEN=$(grep -E '^// @version' "$USERJS" | head -1 | awk '{print $3}')
if [ "$WRITTEN" != "$NEW_VER" ]; then
  echo "❌ @version 写入失败（期望 $NEW_VER 实际 $WRITTEN）"
  exit 1
fi
echo "    ✅ @version = $WRITTEN"

# ----------------------------------------------------------------------------
# 4. git 操作
# ----------------------------------------------------------------------------
echo ""
echo "📝 [2/4] git add + commit..."
git add "$USERJS"

# 把所有相关文件一起带上（如果用户同步改了 README/INSTALL/docs）
# 只加跟本次发布相关的子目录，避免误带其他变更
git add -u userscript/ docs/ README.md 2>/dev/null || true

# 如果工作区没有实际变更，给个提示
if git diff --cached --quiet; then
  echo "⚠️  工作区无变更（@version 重复写入同值）— 跳过 commit，直接打 tag"
else
  git commit -m "release: v${NEW_VER}"
  echo "    ✅ committed"
fi

echo ""
echo "🏷  [3/4] 创建 tag ${TAG}..."
git tag -a "$TAG" -m "Release ${TAG}"
echo "    ✅ tagged"

echo ""
echo "📤 [4/4] 推送到 GitHub（含 tag）..."
CUR_BRANCH=$(git rev-parse --abbrev-ref HEAD)
git push origin "$CUR_BRANCH"
git push origin "$TAG"
echo "    ✅ pushed"

# ----------------------------------------------------------------------------
# 完成
# ----------------------------------------------------------------------------
REMOTE_URL=$(git remote get-url origin 2>/dev/null | sed -E 's#git@github.com:#https://github.com/#; s#\.git$##')
echo ""
echo "╭─────────────────────────────────────────────────╮"
echo "│  ✅ 发布触发成功！                                │"
echo "╰─────────────────────────────────────────────────╯"
echo ""
echo "  GitHub Actions 会在 ~30 秒内："
echo "    1. 校验 tag 与 @version 一致"
echo "    2. 创建 Release ${TAG}"
echo "    3. 上传 ${USERJS} 作为附件"
echo ""
echo "  查看进度："
echo "    ${REMOTE_URL}/actions"
echo ""
echo "  发布完成后："
echo "    ${REMOTE_URL}/releases/tag/${TAG}"
echo ""
echo "  用户自动更新 URL："
echo "    ${REMOTE_URL}/releases/latest/download/movie-annotation-booster.user.js"
echo ""
