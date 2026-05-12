# Movie Annotation Booster · 油猴脚本安装

**仓库**：[GoodWay0223/Movie-Annotation-Booster](https://github.com/GoodWay0223/Movie-Annotation-Booster)
**最新发布**：[Releases](https://github.com/GoodWay0223/Movie-Annotation-Booster/releases/latest)

---

## 🚀 一键安装（推荐：GitHub Releases，自动接收更新）

### 前置：装 Tampermonkey

- Chrome / Edge：[chrome 商店](https://chrome.google.com/webstore/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)
- 火狐：[addons.mozilla.org](https://addons.mozilla.org/firefox/addon/tampermonkey/)

### 装脚本

**方式 A：直接点 GitHub 上的链接**（推荐，30 秒）

1. 打开：
   ```
   https://github.com/GoodWay0223/Movie-Annotation-Booster/releases/latest/download/movie-annotation-booster.user.js
   ```
2. Tampermonkey 自动弹出安装确认框 → 点「安装」
3. 装完后 Tampermonkey 会**定期检查更新**（通过头部的 `@updateURL`），新版本会自动提示

> 🌟 这个 URL **永远指向最新 release**，未来发布 v1.3、v2.0 时也走同一个 URL，无需重新收藏。

**方式 B：从文件导入**（公司内网无法访问 GitHub 时用）

1. 从仓库 Releases 页面下载 `movie-annotation-booster.user.js`
2. Tampermonkey 主页 → 「实用工具」→ 「导入」→ 选这个文件
3. 点「安装」

---

## ✅ 验证安装

1. 打开 `https://tvi.v.qq.com/movie-annotation/#/`（登录态）
2. **页面左下角**应出现红色圆形按钮 **🎬**
3. 点它 → 弹出悬浮面板「Movie Annotation Booster」

---

## 🔄 自动更新

- Tampermonkey 默认**每天**检查一次 `@updateURL`
- 有新版本时，扩展图标会出现红点提示，点进去一键更新
- 你可以在 Tampermonkey → 设置 → 调整检查频率

**手动检查更新**：

1. Tampermonkey 主页
2. 找到 "Movie Annotation Booster" → 点版本号
3. 选 **「检查更新」**

---

## 🎛 面板使用

### 导出影视库

1. 点左下角 🎬 → 打开面板
2. **勾选要导出的字段**（默认勾选：序号 · 影片名 · 类别 · 年份 · 时长(分钟)）
   - 快捷按钮：**默认 / 全选 / 清空**
3. **选择导出格式**：
   - 📊 **Excel (.xlsx)** — 默认；列宽自动适配；首次使用会从 CDN 下载 SheetJS 库（~600KB，约 1~3 秒）
   - 📄 **CSV (.csv)** — 纯文本；Excel/Numbers/WPS 都能直接打开；带 UTF-8 BOM 防中文乱码
4. 点 **「📥 一键导出」** → 自动下载 `标注影视库films-YYYY-MM-DD-HHmmss.xlsx`

> 你的勾选和格式选择会被持久保存（Tampermonkey 存储），下次打开面板自动恢复。

### 字段分组（19 个候选）

- **基础**：序号 · ID · 影片名 · 英文名 · 类别 · 年份 · 时长(分钟) · 时长(可读) · 导演 · 剧情简介
- **进度**：标注状态码 · 标注状态 · 已剪片段数 · 已提交数
- **元信息**：创建时间 · 排序权重
- **链接**：海报URL · 视频URL · 镜头索引URL

> 💡 **「序号」 vs 「ID」**：序号是页面展示顺序的连续编号（1~95），ID 是数据库主键（可能跳号，如 1~16 然后跳到 101+）。一般用序号就够了，ID 是给后续脚本调用接口用的。

---

## 🎯 Tampermonkey 菜单（扩展图标 → 此网站脚本）

- **🎬 打开 / 关闭面板**
- **📥 快速导出（用上次的设置）** — 跳过面板直接导出
- **ℹ️ 关于 Movie Annotation Booster**

---

## 🛠 常见问题

**Q：点导出按钮后提示 "导出失败：timeout-60s"**

A：脚本 60 秒内没能从页面截获到任何 `/api/films` 请求。可能是：
- 不在影视库主页 → 回到 `https://tvi.v.qq.com/movie-annotation/#/`
- 登录态过期 → 刷新页面重新登录
- 网络异常

**Q：Excel 加载失败，自动回落到 CSV**

A：Toast 会显示 `⚠️ Excel 库加载失败，自动改用 CSV 格式`。原因通常是浏览器/公司网络拦截了 jsdelivr.net 等 CDN。脚本已配置 3 个 CDN 自动重试（jsdelivr → cdnjs → unpkg），若三个都失败就用 CSV。

**Q：Tampermonkey 提示 "不安全的脚本"**

A：因为脚本没有签名。这是个人脚本很正常的行为。点 "我仍然要安装"。

**Q：想卸载**

A：Tampermonkey 主页 → 找到 "Movie Annotation Booster" → 垃圾桶图标。

**Q：FAB 按钮消失了**

A：脚本有 MutationObserver 兜底，正常情况会自动重挂。如果还是没有：F5 刷新一次。

---

## 🔒 隐私 & 安全

- 脚本运行在你登录的腾讯视频标注平台同源页面，**不发任何额外业务请求**
- 只 hook `fetch` / `XHR`，不动 storage / cookie
- 唯一对外的网络请求是首次使用 Excel 格式时拉取 SheetJS 库（jsdelivr/cdnjs/unpkg），可断网或切 CSV 模式跳过
- 导出的文件**不含 token**，仅业务字段
- 用户偏好（勾选字段 / 格式）通过 GM_setValue 存在 Tampermonkey 本地，不上传
- 源代码全部在 GitHub 公开仓库，可审计

---

## 👨‍💻 开发者：发布新版本

详见 [`RELEASE.md`](./RELEASE.md)

---

## 📜 License

MIT © godwayxiong 熊
