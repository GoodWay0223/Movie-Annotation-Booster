# 📋 阶段 A 操作 SOP — 接口嗅探

> 目标：让你只花 **3~5 分钟**，就能把 `tvi.v.qq.com/movie-annotation` 平台的电影列表接口结构摸清楚，
> 然后把脱敏后的 JSON 贴给我，我据此写阶段 B 的真·抓取脚本。

---

## ✅ 前置准备（一次性）

1. **先在公网验证脚本无害**：见 [`../README.md` → 脚本自检步骤](../README.md#-脚本自检步骤在公网页面跑一遍验证)。8 步全过再继续下面流程。
2. 使用 Chrome / Edge / Arc 等任意 Chromium 浏览器（Safari 也可，但开发者工具略不同）。

---

## 🎯 正式流程（在 `tvi.v.qq.com/movie-annotation/#/` 上）

### Step 1 — 打开目标页面 & 登录

- 访问 `https://tvi.v.qq.com/movie-annotation/#/`
- 完成登录，进入电影列表页（即能看到一堆电影卡片/行的那个主界面）
- ⏸ **暂时不要翻页、不要点任何东西**

### Step 2 — 打开 DevTools 并注入脚本

- 按 `F12`（Mac 也可 `⌘ + ⌥ + I`），切到 **Console** 面板
- 打开 [`../01-sniffer.console.js`](../01-sniffer.console.js)，**全选 → 复制**
- 回到 Console，粘贴 → 回车
- 应看到绿色提示：

```
[SNIFF] installed v0.1.0
  Browse the page to capture API calls.
  Available:
    __sniff.hits …
```

> ⚠️ 如果看到 `[SNIFF] already installed, abort.`：说明之前装过，先执行 `__sniff.uninstall()` 再重新粘贴。

### Step 3 — 触发列表接口（重点）

按顺序做下列**至少 3 个动作**，每个动作之间间隔 1~2 秒让请求完成：

| # | 动作 | 目的 |
|---|---|---|
| 3.1 | 在列表页**滚动到底部**或点「**下一页**」按钮 | 触发翻页接口（嗅出分页参数） |
| 3.2 | 再翻 1 页（**第 3 页**） | 二次确认分页参数命名 |
| 3.3 | 点任意一个**类别筛选器** / 输入**搜索关键词** | 嗅出筛选/搜索参数 |
| 3.4 | （可选）点一个电影进入详情页再退回 | 顺手嗅出详情接口（未来阶段 B 可能用） |

每次操作完，Console 里可能会有蓝色高亮的 `[SNIFF] ★ suspected list API ...` 提示——这就是嗅探器认为最像「电影列表」的接口。

### Step 4 — 查看汇总

在 Console 执行：

```js
__sniff.table()
```

会输出一个表格，按 `maxScore` 倒序，最上面那一行就是**最可疑的列表接口**。

如果第一行 `maxScore >= 8` 且 `suspected === true`，基本就是它了 ✅

### Step 5 — 复制脱敏报告

```js
await __sniff.copy()
```

应看到绿色提示：`[SNIFF] copied 12345 chars to clipboard ✓`

> 🛟 如果剪贴板 API 因权限被拦截：脚本会自动 fallback 到 `console.log` 打印完整 JSON，
> 你右键 Console → "Save as..." 保存为 `.json` 文件即可。

### Step 6 — 回贴给我

把剪贴板里的 JSON **直接粘到聊天框**发我即可。
（脚本已经把 token / Cookie / uin / sign 等敏感字段全部替换成 `***[type=string,len=42]***`，理论上零隐私泄漏，但你**亲自再扫一眼**最稳。）

### Step 7 — 清理现场

```js
__sniff.uninstall()
```

还原原生 `fetch` / `XHR`。不卸也行，刷新页面会自动失效，但养成好习惯。

---

## 📥 我需要从你这里得到的信息清单

把 `__sniff.copy()` 出来的 JSON 整个贴给我就行。我会从里面提取以下信息（**不需要你手动整理**）：

| 信息 | 我从 JSON 哪里看 |
|---|---|
| 列表接口的 URL 路径 | `suspected[0].urlPath` |
| 请求方法 (GET/POST) | `suspected[0].method` |
| 分页参数命名 | `suspected[0].paginationGuess` |
| 片名/类别/ID/状态字段命名 | `suspected[0].fieldGuess` |
| 一条响应数据样例 | `suspected[0].responsePreview` |
| 鉴权方式（哪些 header） | `suspected[0].requestHeaders` 里 key 名 |
| 总条目数估计 | `suspected[0].paginationGuess.totalKey` |

---

## ❓ 异常排查

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 粘贴脚本后没任何提示 | 脚本被 CSP 拦了 / Console 选错 frame | 顶部的 frame 选择器选回 `top`，再粘 |
| `__sniff.hits` 长度为 0 | 你没翻页/没点任何东西 | 重新做 Step 3 |
| `__sniff.hits` 有但 `suspected` 全是 false | 启发式打分阈值过高 / 字段命名特殊 | 把 `__sniff.dump()` 完整结果发我，我手动看 |
| `__sniff.errors` 非空 | 拦截器某处出错 | 把 `__sniff.errors` 截图发我，不影响业务页面 |
| 看到红色报错 `Refused to execute inline script` | 平台 CSP 极严（少见） | 截图发我，改走 Tampermonkey 注入路线 |

---

## 🔐 隐私自查清单（回贴前看一眼）

打开 `__sniff.copy()` 出来的 JSON，用 `Ctrl+F` 搜下面这些关键词，**如果还有真实值（而不是 `***[type=...]***`）**，告诉我，我补脱敏黑名单：

- `Authorization` / `Bearer`
- `Cookie` / `Set-Cookie`
- `uin` / `openid` / `opentoken`
- `skey` / `p_skey`
- `token` / `ticket`
- `sig` / `sign` / `signature`
- 你内部账号的真实手机号 / 邮箱 / 工号

确认无遗漏 → 放心贴给我。

---

完成 → 等我交付阶段 B 抓取脚本 🚀
