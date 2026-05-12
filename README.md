# 🎬 Movie Annotation Tools

> 腾讯视频电影镜头标注平台 `tvi.v.qq.com/movie-annotation` 提效工具
> 渐进式路线：**A 嗅探接口 ✅ → B 抓取列表 ✅ → C 油猴脚本 ✅**
> _by godwayxiong 熊 🐼_

---

## 📌 平台业务速记

- 平台：`https://tvi.v.qq.com/movie-annotation/#/`（Vue/React SPA，hash 路由，腾讯内网鉴权）
- 业务流程：
  1. 看电影 → 标注视频片段的开始/结束时间戳
  2. 平台自动识别该片段包含的镜头数
  3. 用户挑选连续的优质镜头（数量 ≥ 1）
  4. 按**四个维度**备注入选原因

---

## 🛣️ 两阶段路线图

### 阶段 A — 接口嗅探 ✅ 已完成（2026-05-12）

> **目的**：摸清平台的接口结构（URL / 鉴权 / 分页 / 字段命名），为阶段 B 的真正抓取脚本提供精确依据。

- 产物：[`01-sniffer.console.js`](./01-sniffer.console.js) + [`docs/stage-a-sop.md`](./docs/stage-a-sop.md)
- 玩法：F12 粘脚本 → 进入影视库页 → `await __sniff.copy()` → 脱敏 JSON 回贴
- **探查结论**：见 [`docs/stage-a-findings.md`](./docs/stage-a-findings.md)（含接口路径、完整字段、状态枚举推测、安全自查）

### 阶段 B — 电影列表抓取 ✅ 已完成（2026-05-12，实测 95 部）

> **目的**：基于阶段 A 嗅探到的真实接口 `GET /movie-annotation/api/films`，一次性拉全量电影列表，导出 CSV + JSON。

- 产物：[`02-scraper.console.js`](./02-scraper.console.js) v1.0.0
- **接口无分页，一次返回全部**（实测当前账号可见 **95 部**，与 UI 底部「共 95 部作品」一致）
- 用法：F12 → 粘贴 → 回车，**自动**点击"全部" tab 触发请求 → 自动下载 `films-<timestamp>.csv` + `.json`

**当前影视库统计**（2026-05-12 实测）：

- 总数：**95 部** · 总时长 **~201.6 小时** · 19 个类别
- 类别 Top 5：剧情 (62) · 惊悚 (22) · 犯罪 (20) · 动作 (19) · 喜剧/悬疑/爱情 (15)
- 状态：当前全部 `none`（未开始）— 等用户开始标注后会出现新状态枚举值

**导出字段（CSV 19 列）**：

| 字段 | 示例 | 备注 |
|---|---|---|
| `id` | `1` | 后续脚本调用的主键 |
| `title` / `titleEn` | `彗星来的那一夜` / `Coherence` | 中英片名 |
| `category` | `科幻,悬疑,惊悚` | 原字符串 |
| `categoryCount` | `3` | 该片归属类别数 |
| `director` | `詹姆斯·沃德·布柯特` | |
| `year` | `2013` | |
| `durationMin` / `durationHuman` | `89` / `1h29m` | 单位：分钟 |
| `annotationStatus` / `annotationStatusLabel` | `none` / `未开始` | 后端原值 + 中文映射 |
| `clipCount` / `submittedCount` | `0` / `0` | 本人剪辑/提交数 |
| `sortOrder` / `createdAt` | `0` / `2026-04-15T...` | |
| `posterUrl` / `videoUrl` / `shotsIndexUrl` | URL | TMDB 海报 + COS 视频/镜头索引 |
| `description` | 剧情简介 | |

**控制台辅助 API**（挂在 `window.__movies`）：

```js
__movies.films                      // 全量规范化数据
__movies.stats                      // 总数 / 时长 / 状态分布 / 类别分布
__movies.byStatus('none')           // 按状态过滤
__movies.byCategory('剧情')         // 按类别过滤
__movies.search('彗星')             // 中英片名 / 导演模糊搜索
__movies.csv / __movies.json        // 原文（导出用）
```

### 阶段 C — Tampermonkey 油猴化 ✅ 已完成（2026-05-12，v1.1.0）

> **目的**：把控制台脚本演进成常驻油猴脚本——页面左下角圆形 🎬 按钮 → 打开悬浮面板，里面可勾选字段、选格式、一键导出。

- 产物：[`userscript/movie-annotation-booster.user.js`](./userscript/movie-annotation-booster.user.js) v1.1.0
- 安装指南：[`userscript/INSTALL.md`](./userscript/INSTALL.md)
- **核心特性**：
  - 🎛 **悬浮控制面板**（左下角 FAB）：作为未来所有功能的容器
  - ✅ **18 字段可自由勾选**（分组：基础 / 进度 / 元信息 / 链接），默认 5 项（ID · 片名 · 类别 · 年份 · 时长）
  - 📊 **默认 Excel (.xlsx)**：列宽自适应；通过 SheetJS 动态加载（jsdelivr/cdnjs/unpkg 三 CDN 自动重试）
  - 📄 CSV 兜底（带 UTF-8 BOM）
  - 💾 偏好持久化（勾选 + 格式 + 面板开关）
  - 🛠 GM 菜单：打开面板 / 快速导出 / 关于
- **零依赖部署**（除 Excel 模式的 SheetJS 按需加载外，纯单文件 ~600 行）

### 阶段 D — 标注辅助（远期，悬浮面板已留位）

> 设想：利用已探查到的 `/api/clip-shots` + `/api/clip-submissions`，在单片标注页实现：
> - 镜头边界吸附（视频时间轴画线）
> - 四维度备注模板快捷插入
> - 我的剪辑进度看板

---

## 🧰 当前可用的脚本

### `01-sniffer.console.js` —— 接口嗅探器

**作用**：粘贴到 F12 控制台后，自动 hook `fetch` + `XMLHttpRequest`，记录所有数据接口调用，按启发式规则打分疑似「电影列表」接口，输出脱敏报告。

**核心 API**（挂在 `window.__sniff`）：

```js
window.__sniff.hits         // Array, 所有命中调用（含 score、suspected）
window.__sniff.errors       // Array, 拦截过程中的错误（不影响业务页面）
window.__sniff.dump()       // 返回完整脱敏报告对象
window.__sniff.copy()       // 一键复制脱敏 JSON 到剪贴板
window.__sniff.uninstall()  // 还原原生 fetch / XHR
```

**详细使用步骤**：见 [`docs/stage-a-sop.md`](./docs/stage-a-sop.md)

---

## ✅ 脚本自检步骤（在公网页面跑一遍验证）

> 在把脚本带到内网平台之前，**先在公网验证一遍**，确保拦截器不会搞崩页面。

1. 打开任意公网网站（推荐 `https://news.qq.com`）
2. F12 → Console，粘贴 [`01-sniffer.console.js`](./01-sniffer.console.js) 全文，回车
3. 应看到绿色高亮打印：`[SNIFF] installed v0.1.0` + 一段使用说明（含 `__sniff.hits` / `dump()` / `copy()` / `uninstall()` 列表）
4. **幂等性测试**：再次粘贴同一份脚本，应看到提示 `[SNIFF] already installed, abort.` 且不重复包装 fetch
5. **正常浏览测试**：在页面正常点几个链接、刷新，确认页面行为无任何异常（无白屏、无 JS 报错堆栈来自脚本）
6. **命中记录测试**：`__sniff.hits.length` 应 > 0，且 `__sniff.errors` 应为空数组（若有错误，把它截图给开发者）
7. **还原测试**：执行 `__sniff.uninstall()`，应看到 `[SNIFF] uninstalled.`；再继续浏览页面应一切正常
8. **复制测试**：重新安装一次，跑几个接口后执行 `await __sniff.copy()`，到任意文本编辑器粘贴，应看到一段脱敏后的 JSON

完成上述 8 步且全部通过 → 可以放心带到 `tvi.v.qq.com/movie-annotation` 上跑。

---

## 📁 目录结构

```
movie-annotation-tools/
├── README.md                                        # 本文件
├── 01-sniffer.console.js                            # 阶段 A 嗅探脚本
├── 02-scraper.console.js                            # 阶段 B 抓取脚本（完整 19 字段）
├── userscript/
│   ├── movie-annotation-booster.user.js             # 阶段 C 油猴脚本
│   ├── INSTALL.md                                   # 用户安装指南
│   ├── RELEASE.md                                   # 开发者发布 SOP
│   └── release.sh                                   # 一键发布脚本（改版本号 + 打 tag + push）
├── docs/
│   ├── stage-a-sop.md                               # 阶段 A 操作流程
│   └── stage-a-findings.md                          # 阶段 A 探查结论
└── .github/
    └── workflows/
        └── release.yml                              # GitHub Actions：tag 触发 Release
```

---

## 🚢 发布管线（GitHub Releases · 自动更新）

油猴脚本通过 GitHub Releases 分发，**用户安装一次后 Tampermonkey 自动检查更新**。

```
本地：./userscript/release.sh 1.x.x
       └─ 改 @version → commit → tag v1.x.x → push

GitHub Actions（推 tag 触发）：
       └─ 校验版本一致 → 创建 Release → 上传 .user.js

用户 Tampermonkey：
       └─ 通过 @updateURL 自动检测新版本 → 一键更新
```

- 用户安装入口：[`releases/latest/download/movie-annotation-booster.user.js`](https://github.com/GoodWay0223/Movie-Annotation-Booster/releases/latest/download/movie-annotation-booster.user.js)
- 发布流程详见：[`userscript/RELEASE.md`](./userscript/RELEASE.md)

---

---

## 🔒 隐私 & 安全

- 嗅探脚本会**自动脱敏** `Authorization` / `Cookie` / `token` / `ticket` / `uin` / `openid` / `skey` / `p_skey` / `sig` / `sign` 等字段（保留 key 名 + 类型 + 长度，**不暴露真实值**）
- 响应体超过 200KB 自动截断到前 2KB 预览
- 脚本**纯只读**：不修改页面 DOM、不写 localStorage、不发额外请求
- 回贴 JSON 前，请你自己再扫一眼是否有疑似敏感字段未被脱敏，发现告诉开发者补黑名单

---

## 📜 License

MIT © godwayxiong 熊
