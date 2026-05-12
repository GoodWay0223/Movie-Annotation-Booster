# Stage A — 探查结论速查（2026-05-12，已更新阶段 B 实测数据）

> 本文档由 `01-sniffer.console.js` 在 `https://tvi.v.qq.com/movie-annotation/#/` 实际跑出的结果整理而来，是阶段 B 抓取脚本（`02-scraper.console.js`）的事实基础。
> 阶段 B 实测（2026-05-12）已成功抓取 **95 部完整目录**，与页面底部「共 95 部作品」一致。
> 若后续接口变更，更新本文档 + 同步修改 scraper 即可。

---

## 1. 关键接口

| 接口 | 方法 | 用途 | 评分 |
|------|------|------|------|
| `/movie-annotation/api/films` | GET | **电影列表（全量，一次返回）** | ⭐ 9 — 阶段 B 唯一使用 |
| `/movie-annotation/api/clip-submissions` | GET | 已提交的剪辑片段 | 2 — 阶段 C 候选 |
| `/movie-annotation/api/clip-shots` | GET | 镜头数据（按电影） | 2 — 阶段 C 候选 |
| `/movie-annotation/api/user-prefs` | POST | 用户偏好（UI 状态） | 2 — 与业务无关 |

### 1.1 列表接口细节

```
GET https://tvi.v.qq.com/movie-annotation/api/films?_t=<epoch_ms>
Accept: application/json, text/plain, */*
Authorization: <Bearer or similar, 538 chars>
X-Auth-Code:   <JWT, RS512>
Cache-Control: no-cache, no-store, must-revalidate
```

- **无分页 = 一次性返回全部**：服务端在单次响应中返回**当前账号可见的所有电影**（实测 95 部，与 UI 底部「共 95 部作品」完全一致）。响应大小约 38 KB。
- **`_t` 参数**：纯防缓存时间戳，可省略也可传任意值，**业务无关**。
- **鉴权**：由前端 axios 请求拦截器自动注入 `Authorization` 与 `X-Auth-Code`。
  - 控制台**裸 `fetch(...)` 会 401**——这两个 header 只挂在页面自己的 axios 实例上。
  - scraper 的解决办法：hook 原生 `fetch` + `XHR`，再触发页面自己重发请求（如点状态 tab），由页面 axios 拦截器自动塞 header。
- **`annotationStatus` 是请求参数也是返回字段**：在状态 tab 切换时，前端会带额外参数过滤；返回 `data: []` 时表示该过滤条件下无电影。**抓取目录时务必触发 "全部" tab**。

---

## 2. 响应结构

```ts
type FilmsResponse = {
  categories: { name: string; count: number }[];   // 19 个一级类别 + 该类别电影数
  data: Film[];                                    // 全量电影数组
};

type Film = {
  id: number;                       // 主键，1, 2, 3, ...
  title: string;                    // 中文片名 "彗星来的那一夜"
  titleEn: string;                  // 英文片名 "Coherence"
  category: string;                 // 逗号分隔类别 "科幻,悬疑,惊悚"
  director: string;                 // 导演（可能为单人或多人逗号分隔，待验证）
  year: number;                     // 年份 2013
  description: string;              // 剧情简介
  posterUrl: string;                // TMDB 海报 https://image.tmdb.org/...
  videoUrl: string;                 // COS 视频源 https://aigc-1258344701.cos...
  duration: number;                 // 时长（分钟）— UI "89 min" 与该字段一致
  shotsIndexUrl: string;            // 镜头索引 JSON 的 COS 内网地址
  sortOrder: number;                // 排序权重
  createdAt: string;                // ISO8601
  annotationStatus: string;         // 标注状态枚举（详见 §3）
  clipCount: number;                // 本人已剪辑片段数
  submittedCount: number;           // 本人已提交片段数
};
```

---

## 3. 字段值域（已观察 / 推测）

### 3.1 `annotationStatus`（标注状态）

**已确认**：
- `"none"` — 未开始

**推测**（基于页面右上角 tab "全部 / 标注中 / 已标注 / 待复核"）：
| 后端值（推测） | UI tab | scraper 内已预映射 |
|--|--|--|
| `none` | 未开始 / 全部 | ✅ |
| `in_progress` / `inProgress` / `doing` | 标注中 | ✅ |
| `done` / `finished` | 已标注 | ✅ |
| `submitted` | 已提交 | ✅ |
| `reviewing` | 待复核 | ✅ |
| `rejected` | 已驳回 | ✅ |

> ⚠️ 实际值需要等你开始标注/提交后才能确认。scraper 会打印 `statusFreq` 直方图，遇到陌生值会**原样保留**并在 `annotationStatusLabel` 显示原字符串，方便回贴给我补全映射表。

### 3.2 `category`

- 是**字符串**而非数组，例如 `"剧情,家庭"`、`"科幻,悬疑,惊悚"`。
- 一部电影可属于多个类别（平均约 2.5 个/部）。
- 已知 19 个一级类别（**括号内是「类别下的电影数」，95 部因多类别归属合计 242 类别-电影对**）：
  > 剧情(62) · 惊悚(22) · 犯罪(20) · 动作(19) · 喜剧(15) · 悬疑(15) · 爱情(15) · 历史(14) · 冒险(10) · 奇幻(10) · 科幻(10) · 动画(8) · 家庭(6) · 战争(5) · 恐怖(3) · 音乐(3) · 传记(2) · 歌舞(2) · 纪录片(1)
- ⚠️ **`categories[].count` 之和 ≠ 电影总数**！UI 顶部「全部 95」才是真正的电影总数；`categories` 字段的 count 是该类别下的电影数（同一部多类别电影会被计多次）。
- scraper 会同时输出 `category`（原字符串）和 `categories`（拆分后的数组）两列。

### 3.3 `duration`

- 单位是**分钟**（已对照 UI 显示 "89 min" / "118 min" 验证）。
- scraper 输出双列：`durationMin` + `durationHuman`（如 `1h29m`）。

---

## 4. 平台 UI 信息（页面截图所得）

- 当前栏目名：**「影视库」**（"FILM LIBRARY — 选择一部您熟悉的作品开始鉴赏"）
- 顶部一级筛选 = `categories[]` 类别 chip（**点击会本地过滤，不发新请求**）
- 右上 tab **「全部 / 标注中 / 已标注 / 未标注」**（实测）= 按 `annotationStatus` 过滤，**会重发请求**
- 卡片右下角徽章：「未标注」/「标注中」/「已标注」
- 页面底部："共 95 部作品"
- 视图布局切换：网格 / 列表（右上角图标）

## 5. scraper 触发机制（阶段 B 成功路径）

阶段 B 成功步骤的本质：

1. **hook** 全局 `fetch` + `XMLHttpRequest`（不动 axios，避免被 axios 二次包装搞乱）
2. **触发**：自动 `.click()` 顶部状态 tab 序列（"标注中"→"未标注"→"已标注"→"全部"→"全部"）→ 页面用自身 axios 重发 `/api/films`
3. **判定**：拦截器**只接受 `data.length > 0` 的响应**（"标注中"等过滤可能返回 `data:[]`，要忽略）
4. **兜底**：若 60s 内未抓到非空响应，**用之前拦截到的真实 header 自己重发**一次（不带任何 status 过滤参数）

---

## 5. 未涉及但已嗅探到的接口（留作下阶段）

- **`/api/clip-shots`**（GET）：传 `filmId` / `movieId`，返回该电影的镜头分割索引。配合 `shotsIndexUrl` 的 COS JSON 可做"自动镜头边界"辅助标注。
- **`/api/clip-submissions`**（GET）：本人已提交的剪辑列表，可用于"已剪片段管理"工具。
- **`/api/user-prefs`**（POST）：UI 偏好持久化，本工具用不到。

---

## 6. 安全 / 合规自查

- ✅ scraper 只读，不发任何写操作请求。
- ✅ scraper 不使用任何第三方域名，所有调用都走当前页同源。
- ✅ scraper 不发送 token 到外网，导出的 CSV/JSON 不含 Authorization。
- ✅ 控制台输出的样本里，Authorization 已被嗅探器脱敏为 `***[type=string,len=538]***`；scraper 走原生浏览器请求，不打印 token。
- ⚠️ 导出的 CSV/JSON 中包含 `videoUrl`（COS 直链）和 `shotsIndexUrl`（内网 COS）；这些是业务素材，请勿外传。
