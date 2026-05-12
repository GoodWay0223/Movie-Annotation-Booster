# 发布新版本 SOP

> 给作者本人看的。普通用户请看 [INSTALL.md](./INSTALL.md)。

---

## 🤔 先解释：为什么 QLabel "改完代码自动同步"？

那并不是魔法，是**两个步骤的叠加**：

1. **QLabel 项目的 `.git` 已经初始化**，并通过 `git remote add origin git@github.com:GoodWay0223/Qlabel-Booster.git` 关联到 GitHub
2. 你在 CodeBuddy 里改完代码后，**有意或无意地**点了 IDE 左侧 Source Control 面板的 commit + push 按钮（或者 Cmd+Enter 触发了自动 commit）

所以"自动"的本质是 git 工作流，不是 CodeBuddy 自己的特性。

**这个新项目 `movie-annotation-tools/`** 暂时还没有这两个步骤里的任何一个，所以**第一次发布前必须手动做一次**："首次准备" 章节。做完之后，日常发布就和 QLabel 一样顺滑了。

---

## 🎯 整体机制

```
本地：编辑 .user.js → 跑 release.sh 1.x.x
         │
         ├─ sed 改 @version
         ├─ git commit
         ├─ git tag v1.x.x
         └─ git push origin tag

GitHub 收到 v* tag：
         │
         └─ Actions 触发 .github/workflows/release.yml
                │
                ├─ 校验 tag 与 @version 一致
                ├─ 创建 Release v1.x.x
                └─ 上传 movie-annotation-booster.user.js 作为附件

用户的 Tampermonkey：
         │
         └─ 定期访问 @updateURL
                = https://github.com/.../releases/latest/download/movie-annotation-booster.user.js
                = 永远指向最新 release 的同名附件
                → 发现 @version 比本地高 → 提示用户更新
```

---

## 🚀 首次准备（**只做一次**）

### 1. 在 GitHub 上新建仓库

- 仓库名：`Movie-Annotation-Booster`
- 用户名：`GoodWay0223`（如换账号需同步修改 `.user.js` 头部和 `release.yml`）
- 可见性：Public（私库 release 链接无法匿名访问）
- ⚠️ **不要**勾选 "Initialize with README"（避免后续 `git push` 冲突），手动 push 即可

### 2. 把本地目录关联到 GitHub

```bash
cd movie-annotation-tools

# 如果还没有 .git
git init
git branch -M main

# 关联远程
git remote add origin git@github.com:GoodWay0223/Movie-Annotation-Booster.git
# 如果用 https：
# git remote add origin https://github.com/GoodWay0223/Movie-Annotation-Booster.git

# 首次推送
git add .
git commit -m "init: bootstrap from local dev"
git push -u origin main
```

### 3. 确认 GitHub Actions 权限

- 仓库 → Settings → Actions → General → **Workflow permissions**
- 勾选 **"Read and write permissions"** → Save
- （这是 release.yml 创建 Release 必需的，默认是只读）

---

## 📦 发布新版本（**每次都做**）

### 方式 A：用 release.sh（推荐）

```bash
cd movie-annotation-tools
./userscript/release.sh 1.3.0
# 或不带参数，脚本会提示当前版本并问下一个
./userscript/release.sh
```

脚本会：
1. 校验你给的版本号格式（X.Y.Z）
2. 用 sed 替换 `.user.js` 头部 `@version`
3. `git add` + `git commit -m "release: v1.3.0"`
4. `git tag -a v1.3.0`
5. `git push origin main && git push origin v1.3.0`

push 完，**约 30 秒后** GitHub Release 自动出现：
- https://github.com/GoodWay0223/Movie-Annotation-Booster/releases

### 方式 B：手动（备用）

```bash
# 1. 改 .user.js 第 5 行 @version
vim userscript/movie-annotation-booster.user.js

# 2. 提交
git add -A
git commit -m "release: v1.3.0"

# 3. 打 tag
git tag -a v1.3.0 -m "Release v1.3.0"

# 4. 推
git push origin main
git push origin v1.3.0
```

---

## 🔍 验证发布

push 后等 30 秒~1 分钟：

1. **看 Actions 跑得怎样**：
   https://github.com/GoodWay0223/Movie-Annotation-Booster/actions
   - 绿勾 ✅ = 成功
   - 红叉 ❌ = 失败，点进去看日志

2. **看 Release 生成了**：
   https://github.com/GoodWay0223/Movie-Annotation-Booster/releases/tag/v1.3.0
   应该有附件 `movie-annotation-booster.user.js`

3. **校验 latest 链接更新到新版**：
   ```bash
   curl -sL https://github.com/GoodWay0223/Movie-Annotation-Booster/releases/latest/download/movie-annotation-booster.user.js | grep '^// @version'
   # 应输出：// @version      1.3.0
   ```

4. **自己的 Tampermonkey 强制检查更新**：
   - Tampermonkey 主页 → 点脚本版本号 → 「检查更新」
   - 应提示发现新版本

---

## ⚠️ 常见坑

### Q：Actions 失败，提示 "Tag and @version do NOT match"

A：tag 和 .user.js 头部 @version 必须一致。`release.sh` 自动保证；手动操作时容易忘改头部就打 tag。
**修复**：删 tag、改头部、重打 tag：

```bash
git tag -d v1.3.0
git push origin :refs/tags/v1.3.0
# 改头部
sed -i '' 's|^// @version.*|// @version      1.3.0|' userscript/movie-annotation-booster.user.js
git add -A && git commit --amend --no-edit
git tag -a v1.3.0 -m "Release v1.3.0"
git push origin main --force-with-lease
git push origin v1.3.0
```

### Q：Actions 失败，提示 "Resource not accessible by integration"

A：仓库 Settings → Actions → General → Workflow permissions 没选 "Read and write"。改完再 push 一次 tag 即可（也可以在 Actions 页面点 "Re-run jobs"）。

### Q：用户收不到更新提示

A：检查：
- 用户的 Tampermonkey → 设置 → "自动更新" 没关
- 用户最初是从 `releases/latest/download/...` URL 安装的（手动从文件导入的安装可能没绑定 updateURL）
- Tampermonkey 默认每天检查一次，急的话让用户手动 "检查更新"

### Q：想撤回某次错误的 release

```bash
# 删本地 tag
git tag -d v1.3.0
# 删远程 tag
git push origin :refs/tags/v1.3.0
# 删 GitHub Release（网页操作）：
# https://github.com/.../releases → 点 Release → Delete
```

---

## 🔢 版本号约定（语义化）

| 改动类型 | 升级位 | 示例 |
|---|---|---|
| 修 bug，不动功能 | patch（最后一位） | 1.2.1 → 1.2.2 |
| 新增功能，向后兼容 | minor（中间） | 1.2.1 → 1.3.0 |
| 破坏性变更（数据格式不兼容、字段名改名等） | major（第一位） | 1.x.x → 2.0.0 |

---

## 📂 相关文件清单

| 文件 | 作用 |
|---|---|
| `userscript/movie-annotation-booster.user.js` | 油猴脚本本体 |
| `userscript/release.sh` | 本地一键发布脚本 |
| `userscript/INSTALL.md` | 给用户的安装说明 |
| `userscript/RELEASE.md` | 本文件（开发者 SOP） |
| `.github/workflows/release.yml` | GitHub Actions：tag 触发 release |
