// ==UserScript==
// @name         Movie Annotation Booster
// @name:zh-CN   Movie Annotation Booster · 电影标注提效
// @namespace    https://github.com/GoodWay0223/Movie-Annotation-Booster
// @version      2.0.0
// @description  腾讯视频电影镜头标注平台 (tvi.v.qq.com/movie-annotation) 提效工具：悬浮面板 + 可勾选字段 + Excel/CSV 一键导出影视库 + 扫描电影数量
// @author       godwayxiong熊 (实习生) · 825121444@qq.com
// @match        *://tvi.v.qq.com/movie-annotation/*
// @match        *://tvi.v.qq.com/movie-annotation
// @run-at       document-end
// @grant        GM_registerMenuCommand
// @grant        GM_info
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      cdn.jsdelivr.net
// @connect      cdnjs.cloudflare.com
// @connect      unpkg.com
// @license      MIT
// @icon         https://tvi.v.qq.com/favicon.ico
// @homepage     https://github.com/GoodWay0223/Movie-Annotation-Booster
// @supportURL   https://github.com/GoodWay0223/Movie-Annotation-Booster/issues
// @updateURL    https://github.com/GoodWay0223/Movie-Annotation-Booster/releases/latest/download/movie-annotation-booster.user.js
// @downloadURL  https://github.com/GoodWay0223/Movie-Annotation-Booster/releases/latest/download/movie-annotation-booster.user.js
// ==/UserScript==

(function () {
  'use strict';

  const win = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : window;
  const doc = win.document;
  const TAG = '[MAB]';
  const API_PATH = '/movie-annotation/api/films';

  // 持久化键
  const STORE_PANEL_OPEN = 'mab.panel.open';
  const STORE_EXPORT_COLS = 'mab.export.cols';   // 用户勾选的列
  const STORE_EXPORT_FMT = 'mab.export.fmt';     // xlsx | csv
  const STORE_FAB_POS = 'mab.fab.pos';            // {side:'left'|'right', bottom:number}

  // GM 存储 fallback（控制台版兜底）
  const store = {
    get(k, def) { try { return (typeof GM_getValue === 'function') ? GM_getValue(k, def) : JSON.parse(localStorage.getItem('mab.' + k) || JSON.stringify(def)); } catch { return def; } },
    set(k, v) { try { if (typeof GM_setValue === 'function') GM_setValue(k, v); else localStorage.setItem('mab.' + k, JSON.stringify(v)); } catch {} },
  };

  // ============================================================
  //  导出字段定义（用户可勾选）
  //  - key: 在规范化对象上的字段名
  //  - label: 显示给用户看的中文
  //  - default: 默认是否勾选
  // ============================================================
  const FIELD_DEFS = [
    { key: 'rowNo',                 label: '序号',       default: true,  category: '基础', desc: '页面展示顺序的连续编号（1~N）' },
    { key: 'id',                    label: 'ID',         default: false, category: '基础', desc: '数据库主键，不保证连续' },
    { key: 'title',                 label: '影片名',     default: true,  category: '基础' },
    { key: 'titleEn',               label: '英文名',     default: false, category: '基础' },
    { key: 'category',              label: '类别',       default: true,  category: '基础' },
    { key: 'year',                  label: '年份',       default: true,  category: '基础' },
    { key: 'durationMin',           label: '时长(分钟)', default: true,  category: '基础' },
    { key: 'durationHuman',         label: '时长(可读)', default: false, category: '基础' },
    { key: 'director',              label: '导演',       default: false, category: '基础' },
    { key: 'description',           label: '剧情简介',   default: false, category: '基础' },
    { key: 'annotationStatus',      label: '标注状态码', default: false, category: '进度' },
    { key: 'annotationStatusLabel', label: '标注状态',   default: false, category: '进度' },
    { key: 'clipCount',             label: '已剪片段数', default: false, category: '进度' },
    { key: 'submittedCount',        label: '已提交数',   default: false, category: '进度' },
    { key: 'createdAt',             label: '创建时间',   default: false, category: '元信息' },
    { key: 'sortOrder',             label: '排序权重',   default: false, category: '元信息' },
    { key: 'posterUrl',             label: '海报URL',    default: false, category: '链接' },
    { key: 'videoUrl',              label: '视频URL',    default: false, category: '链接' },
    { key: 'shotsIndexUrl',         label: '镜头索引URL',default: false, category: '链接' },
  ];

  function defaultSelectedCols() {
    return FIELD_DEFS.filter(f => f.default).map(f => f.key);
  }

  // ============================================================
  //  样式
  // ============================================================
  function injectStyle() {
    if (doc.getElementById('mab-style')) return;
    const s = doc.createElement('style');
    s.id = 'mab-style';
    s.textContent = `
      :root {
        --mab-bg: #1a1a24;
        --mab-bg-2: #252533;
        --mab-border: #3a3a4a;
        --mab-text: #e5e7eb;
        --mab-text-dim: #9ca3af;
        --mab-accent: #ef4444;
        --mab-accent-2: #f97316;
        --mab-ok: #10b981;
      }
      #mab-fab {
        position: fixed; z-index: 99998;
        width: 52px; height: 52px; border-radius: 50%;
        border: none; cursor: grab;
        background: linear-gradient(135deg, var(--mab-accent), var(--mab-accent-2));
        color: #fff; font-size: 22px; font-weight: 700;
        box-shadow: 0 6px 20px rgba(239, 68, 68, .4);
        transition: transform .15s ease, box-shadow .15s ease, left .25s cubic-bezier(.22,.61,.36,1), right .25s cubic-bezier(.22,.61,.36,1);
        font-family: -apple-system, BlinkMacSystemFont, sans-serif;
        display: flex; align-items: center; justify-content: center;
        user-select: none; -webkit-user-select: none;
        touch-action: none;
      }
      #mab-fab:hover { transform: scale(1.08); box-shadow: 0 8px 24px rgba(239, 68, 68, .55); }
      #mab-fab[data-open="true"] { transform: rotate(45deg); }
      #mab-fab[data-dragging="true"] {
        cursor: grabbing; transition: none;
        transform: scale(1.1); box-shadow: 0 10px 28px rgba(239, 68, 68, .65);
      }
      #mab-fab[data-dragging="true"][data-open="true"] { transform: scale(1.1) rotate(45deg); }

      #mab-panel {
        position: fixed; z-index: 99999;
        width: 360px; max-height: calc(100vh - 120px);
        background: var(--mab-bg); color: var(--mab-text);
        border: 1px solid var(--mab-border); border-radius: 12px;
        box-shadow: 0 20px 50px rgba(0,0,0,.45);
        display: none; flex-direction: column; overflow: hidden;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 13px;
      }
      #mab-panel[data-open="true"] { display: flex; }

      .mab-header {
        padding: 14px 16px;
        background: linear-gradient(135deg, var(--mab-accent), var(--mab-accent-2));
        color: #fff; font-weight: 700; font-size: 14px;
        display: flex; align-items: center; justify-content: space-between;
      }
      .mab-header small { font-weight: 400; opacity: .8; font-size: 11px; }
      .mab-close {
        background: rgba(255,255,255,.18); border: none; color: #fff;
        width: 24px; height: 24px; border-radius: 50%; cursor: pointer;
        font-size: 14px; line-height: 1; display: flex; align-items: center; justify-content: center;
      }
      .mab-close:hover { background: rgba(255,255,255,.3); }

      .mab-body { padding: 14px 16px; overflow-y: auto; flex: 1; }
      .mab-section { margin-bottom: 16px; }
      .mab-section:last-child { margin-bottom: 0; }
      .mab-section-title {
        font-size: 11px; font-weight: 700; color: var(--mab-text-dim);
        letter-spacing: 1px; text-transform: uppercase;
        margin-bottom: 8px; padding-bottom: 6px;
        border-bottom: 1px solid var(--mab-border);
      }
      .mab-row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
      .mab-row:last-child { margin-bottom: 0; }
      .mab-row label { flex: 1; cursor: pointer; user-select: none; }
      .mab-field-group { margin-bottom: 10px; }
      .mab-field-group-title {
        font-size: 11px; color: var(--mab-text-dim);
        margin-bottom: 4px; font-weight: 600;
      }
      .mab-field-list { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 8px; }
      .mab-field {
        display: flex; align-items: center; gap: 6px; cursor: pointer;
        padding: 3px 4px; border-radius: 4px;
        font-size: 12px;
      }
      .mab-field:hover { background: var(--mab-bg-2); }
      .mab-field input[type="checkbox"] { margin: 0; cursor: pointer; }
      .mab-field span { flex: 1; }

      .mab-fmt-row { display: flex; gap: 8px; }
      .mab-fmt-btn {
        flex: 1; padding: 8px; border-radius: 6px;
        background: var(--mab-bg-2); color: var(--mab-text);
        border: 1px solid var(--mab-border);
        cursor: pointer; font-size: 12px; font-weight: 600;
        transition: all .15s ease;
      }
      .mab-fmt-btn:hover { background: #2f2f40; }
      .mab-fmt-btn[data-active="true"] {
        background: var(--mab-accent); color: #fff; border-color: var(--mab-accent);
      }

      .mab-export-btn {
        width: 100%; padding: 10px; border-radius: 8px;
        background: linear-gradient(135deg, var(--mab-accent), var(--mab-accent-2));
        color: #fff; border: none; cursor: pointer;
        font-size: 14px; font-weight: 700; letter-spacing: .5px;
        transition: transform .1s ease, box-shadow .1s ease;
      }
      .mab-export-btn:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(239,68,68,.4); }
      .mab-export-btn:active { transform: translateY(0); }
      .mab-export-btn[data-state="loading"] { opacity: .7; cursor: wait; }

      .mab-scan-btn:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(59,130,246,.4); }
      .mab-scan-btn:active { transform: translateY(0); }
      .mab-scan-btn[data-state="loading"] { opacity: .7; cursor: wait; }

      .mab-meta {
        font-size: 11px; color: var(--mab-text-dim);
        margin-top: 8px; text-align: center;
      }
      .mab-meta a { color: var(--mab-text-dim); }

      .mab-actions { display: flex; gap: 6px; margin-bottom: 10px; }
      .mab-action-btn {
        flex: 1; padding: 5px 8px; font-size: 11px;
        background: var(--mab-bg-2); color: var(--mab-text-dim);
        border: 1px solid var(--mab-border); border-radius: 4px;
        cursor: pointer;
      }
      .mab-action-btn:hover { color: var(--mab-text); }

      #mab-toast {
        position: fixed; bottom: 88px; z-index: 100000;
        background: rgba(17, 24, 39, .96); color: #fff;
        padding: 10px 14px; border-radius: 8px; font-size: 12px;
        box-shadow: 0 4px 12px rgba(0,0,0,.4);
        max-width: 360px; line-height: 1.5;
        font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      }
      #mab-toast[data-level="error"] { background: rgba(127, 29, 29, .95); }
      #mab-toast[data-level="ok"] { background: rgba(6, 95, 70, .95); }
    `;
    (doc.head || doc.documentElement).appendChild(s);
  }

  function toast(msg, level = 'info', ms = 3500) {
    let t = doc.getElementById('mab-toast');
    if (t) t.remove();
    t = doc.createElement('div');
    t.id = 'mab-toast';
    t.dataset.level = level;
    t.textContent = msg;
    // 跟随 FAB 同侧
    if (_state && _state.fabPos && _state.fabPos.side === 'right') {
      t.style.right = '20px';
      t.style.left = 'auto';
    } else {
      t.style.left = '20px';
      t.style.right = 'auto';
    }
    doc.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  // ============================================================
  //  动态加载 SheetJS (xlsx) — 通过 GM_xmlhttpRequest 绕过 CSP
  //  备份多 CDN，任意一个成功即可。失败则回落到 CSV。
  // ============================================================
  let _xlsxLoading = null;
  function loadXLSX() {
    if (win.XLSX) return Promise.resolve(win.XLSX);
    if (_xlsxLoading) return _xlsxLoading;

    const URLS = [
      'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
      'https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js',
    ];

    function gmFetch(url) {
      return new Promise((resolve, reject) => {
        if (typeof GM_xmlhttpRequest !== 'function') {
          // 兜底走原生 fetch（可能被 CSP 拦）
          return fetch(url).then(r => r.text()).then(resolve).catch(reject);
        }
        GM_xmlhttpRequest({
          method: 'GET',
          url,
          timeout: 20000,
          onload: (r) => (r.status === 200 ? resolve(r.responseText) : reject(new Error(`HTTP ${r.status}`))),
          onerror: () => reject(new Error('network')),
          ontimeout: () => reject(new Error('timeout')),
        });
      });
    }

    async function tryAll() {
      let lastErr;
      for (const u of URLS) {
        try {
          console.log(`${TAG} loading XLSX from ${u}`);
          const code = await gmFetch(u);
          // 注入到 page world
          const s = doc.createElement('script');
          s.textContent = code;
          (doc.head || doc.documentElement).appendChild(s);
          // SheetJS UMD 会挂在 window.XLSX
          if (win.XLSX) {
            console.log(`${TAG} XLSX loaded (v${win.XLSX.version || '?'})`);
            return win.XLSX;
          }
          throw new Error('script executed but window.XLSX not found');
        } catch (e) {
          console.warn(`${TAG} XLSX load failed from ${u}:`, e.message);
          lastErr = e;
        }
      }
      throw lastErr || new Error('all CDNs failed');
    }

    _xlsxLoading = tryAll();
    return _xlsxLoading;
  }

  // ============================================================
  //  核心：从 React 状态直接提取电影数据（优先），兜底 hook+POST
  // ============================================================
  function acquireCatalog() {
    return new Promise((resolve, reject) => {

      // ===== 策略 A: 从 React 内存中提取（毫秒级）=====
      function tryExtractFromReact() {
        try {
          // 找 React container
          var container = null;
          var all = doc.querySelectorAll('*');
          for (var i = 0; i < all.length; i++) {
            var ck = Object.keys(all[i]).find(function(k) { return k.startsWith('__reactContainer$'); });
            if (ck) { container = all[i][ck]; break; }
          }
          if (!container) return null;
          console.log(`${TAG} React container found, walking fiber tree...`);

          var visited = new Set();
          function walk(node, depth) {
            if (!node || depth > 40 || visited.has(node)) return null;
            visited.add(node);
            // 遍历 memoizedState hooks 链表
            var ms = node.memoizedState;
            while (ms) {
              var q = ms.queue;
              if (q && q.lastRenderedState) {
                var rs = q.lastRenderedState;
                // 找到包含电影数据的数组
                if (Array.isArray(rs) && rs.length >= 50 && rs[0] && rs[0].title && rs[0].id) {
                  console.log(`${TAG} ✅ extracted ${rs.length} films from React state (component: ${node.type?.name || node.type?.displayName || 'anon'})`);
                  return rs;
                }
                // 对象中有 data 数组
                if (typeof rs === 'object' && rs !== null && !Array.isArray(rs)) {
                  for (var k of Object.keys(rs)) {
                    if (Array.isArray(rs[k]) && rs[k].length >= 50 && rs[k][0] && rs[k][0].title) {
                      console.log(`${TAG} ✅ extracted ${rs[k].length} films from React state.${k}`);
                      return rs[k];
                    }
                  }
                }
              }
              ms = ms.next;
            }
            return walk(node.child, depth + 1) || walk(node.sibling, depth + 1) || walk(node.return, depth + 1);
          }
          return walk(container, 0);
        } catch (e) {
          console.log(`${TAG} React extraction failed: ${e.message}, falling back to network...`);
          return null;
        }
      }

      var reactData = tryExtractFromReact();
      if (reactData) {
        // React 提取成功，包装成 API 格式 { data: [...] }
        resolve({ data: reactData });
        return;
      }

      console.log(`${TAG} React extraction not available, falling back to network hook...`);

      // ===== 策略 B: 兜底 — hook + 主动 POST =====
      const TIMEOUT_MS = 60_000;
      let done = false;
      let lastCapturedHeaders = null;
      let tryingPost = false;

      const nativeFetch = win.fetch;
      const nativeXHROpen = win.XMLHttpRequest.prototype.open;
      const nativeXHRSend = win.XMLHttpRequest.prototype.send;
      const nativeXHRSetReqHeader = win.XMLHttpRequest.prototype.setRequestHeader;

      function uninstall() {
        try { win.fetch = nativeFetch; } catch {}
        try { win.XMLHttpRequest.prototype.open = nativeXHROpen; } catch {}
        try { win.XMLHttpRequest.prototype.send = nativeXHRSend; } catch {}
        try { win.XMLHttpRequest.prototype.setRequestHeader = nativeXHRSetReqHeader; } catch {}
      }
      function finish(err, data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        uninstall();
        if (err) reject(err);
        else resolve(data);
      }
      function matches(u) { try { return String(u).includes(API_PATH); } catch { return false; } }

      async function tryDirectPost() {
        if (done || tryingPost || !lastCapturedHeaders) return;
        tryingPost = true;
        try {
          const res = await nativeFetch.call(win, `${API_PATH}?_t=${Date.now()}`, {
            method: 'POST',
            credentials: 'include',
            headers: { ...lastCapturedHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'list' }),
          });
          if (done) return;
          const json = await res.json();
          if (json && Array.isArray(json.data) && json.data.length > 0) {
            finish(null, json);
          }
        } catch (e) {
          console.log(`${TAG} direct POST failed:`, e.message);
        } finally {
          tryingPost = false;
        }
      }

      const timer = setTimeout(() => {
        if (done) return;
        if (lastCapturedHeaders) tryDirectPost().catch(() => finish(new Error('timeout-60s')));
        else finish(new Error('timeout-60s-no-auth'));
      }, TIMEOUT_MS);

      win.fetch = function (input, init) {
        const u = typeof input === 'string' ? input : (input && input.url) || '';
        if (matches(u)) {
          try {
            const h = {};
            if (init && init.headers) {
              if (init.headers instanceof Headers) init.headers.forEach((v, k) => { h[k] = v; });
              else if (typeof init.headers === 'object') Object.assign(h, init.headers);
            }
            if (input instanceof Request) { try { input.headers.forEach((v, k) => { h[k] = v; }); } catch {} }
            if (Object.keys(h).length > 0) lastCapturedHeaders = h;
          } catch {}
          if (lastCapturedHeaders && !done) setTimeout(() => { tryDirectPost(); }, 100);
        }
        return nativeFetch.apply(this, arguments);
      };

      win.XMLHttpRequest.prototype.open = function (method, url) {
        try { this.__mabUrl = url; this.__mabHeaders = {}; } catch {}
        return nativeXHROpen.apply(this, arguments);
      };
      win.XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
        try { if (this.__mabHeaders) this.__mabHeaders[k] = v; } catch {}
        return nativeXHRSetReqHeader.apply(this, arguments);
      };
      win.XMLHttpRequest.prototype.send = function (body) {
        if (matches(this.__mabUrl)) {
          if (this.__mabHeaders && Object.keys(this.__mabHeaders).length > 0) lastCapturedHeaders = { ...this.__mabHeaders };
          if (lastCapturedHeaders && !done) setTimeout(() => { tryDirectPost(); }, 100);
        }
        return nativeXHRSend.apply(this, arguments);
      };

      console.log(`${TAG} 🎯 network hook armed (60s fallback)`);
    });
  }

  // ============================================================
  //  规范化数据
  // ============================================================
  const STATUS_LABEL = {
    'none': '未开始', 'in_progress': '进行中', 'inProgress': '进行中', 'doing': '进行中',
    'done': '已完成', 'finished': '已完成', 'submitted': '已提交',
    'reviewing': '待审核', 'rejected': '已驳回',
  };
  function fmtDuration(min) {
    if (typeof min !== 'number' || !isFinite(min)) return '';
    const h = Math.floor(min / 60), m = min % 60;
    return h > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`;
  }
  function normalize(raw) {
    const films = Array.isArray(raw.data) ? raw.data : [];

    // 按平台展示顺序排序：优先 sortOrder（页面 UI 用的就是它），其次按 id 兜底
    // 这样 rowNo 1, 2, 3... 和你在影视库页面看到的"从左到右、从上到下"顺序一致
    const sorted = films.slice().sort((a, b) => {
      const sa = (typeof a.sortOrder === 'number') ? a.sortOrder : Number.MAX_SAFE_INTEGER;
      const sb = (typeof b.sortOrder === 'number') ? b.sortOrder : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return (a.id || 0) - (b.id || 0);
    });

    return sorted.map((f, i) => ({
      rowNo: i + 1,                                   // 连续编号 1..N，与页面顺序一致
      id: f.id,                                       // 数据库主键，可能跳号
      title: f.title || '',
      titleEn: f.titleEn || '',
      category: f.category || '',
      year: f.year ?? '',
      durationMin: f.duration ?? '',
      durationHuman: fmtDuration(f.duration),
      director: f.director || '',
      description: f.description || '',
      annotationStatus: f.annotationStatus || '',
      annotationStatusLabel: STATUS_LABEL[f.annotationStatus] || f.annotationStatus || '',
      clipCount: f.clipCount ?? 0,
      submittedCount: f.submittedCount ?? 0,
      sortOrder: f.sortOrder ?? '',
      createdAt: f.createdAt || '',
      posterUrl: f.posterUrl || '',
      videoUrl: f.videoUrl || '',
      shotsIndexUrl: f.shotsIndexUrl || '',
    }));
  }

  // ============================================================
  //  导出（Excel / CSV）
  // ============================================================
  function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(doc.createElement('a'), { href: url, download: filename });
    doc.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
  }

  function buildCSV(rows, columns, headerLabels) {
    const esc = (v) => {
      if (v == null) return '';
      const s = String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return '\uFEFF' + headerLabels.join(',') + '\n' +
      rows.map(r => columns.map(k => esc(r[k])).join(',')).join('\n');
  }

  // 生成本地时间戳：YYYY-MM-DD-HHmmss（避免 UTC 偏移让下午变成上午）
  function localStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return (
      d.getFullYear() + '-' +
      pad(d.getMonth() + 1) + '-' +
      pad(d.getDate()) + '-' +
      pad(d.getHours()) +
      pad(d.getMinutes()) +
      pad(d.getSeconds())
    );
  }

  async function exportAs(rows, columns, headerLabels, format) {
    const stamp = localStamp();
    const baseName = `标注影视库films-${stamp}`;
    if (format === 'xlsx') {
      try {
        const XLSX = await loadXLSX();
        const dataRows = rows.map(r => columns.map(k => r[k] ?? ''));
        const aoa = [headerLabels, ...dataRows];
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        // 列宽自适应（取每列最大字符宽度，限制 6~40）
        ws['!cols'] = columns.map((_, i) => {
          let maxLen = headerLabels[i] ? String(headerLabels[i]).length : 6;
          for (const row of dataRows) {
            const cell = row[i];
            if (cell == null) continue;
            const len = String(cell).length;
            if (len > maxLen) maxLen = len;
          }
          // 中文字符按 2 倍计算
          return { wch: Math.min(40, Math.max(6, maxLen + 2)) };
        });
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, '影视库');
        const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
        downloadBlob(`${baseName}.xlsx`, new Blob([out], { type: 'application/octet-stream' }));
        return { format: 'xlsx', size: out.byteLength };
      } catch (e) {
        console.warn(`${TAG} Excel 导出失败，回落到 CSV:`, e);
        toast(`⚠️ Excel 库加载失败（${e.message}），自动改用 CSV 格式`, 'error', 4000);
        // 回落
      }
    }
    // CSV
    const csv = buildCSV(rows, columns, headerLabels);
    downloadBlob(`${baseName}.csv`, new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    return { format: 'csv', size: csv.length };
  }

  // ============================================================
  //  UI：FAB + 悬浮面板
  // ============================================================
  // v1.2.0 引入了 rowNo 字段（连续序号）+ 默认改为 rowNo 替代 id 作为首列。
  // 对旧版升级而来的用户，他们的 selectedCols 里可能没有 rowNo —— 这里做一个一次性的迁移：
  // 若发现 selectedCols 中既无 rowNo 又包含 id（说明是老用户用了默认勾选），把 id 替换为 rowNo。
  function migrateSelectedCols(saved) {
    if (!Array.isArray(saved) || saved.length === 0) return defaultSelectedCols();
    if (saved.includes('rowNo')) return saved;
    // 老的默认勾选是 [id, title, category, year, durationMin]
    // 若用户没改过（命中老默认），刷新到新默认
    const oldDefault = ['id', 'title', 'category', 'year', 'durationMin'];
    const same = saved.length === oldDefault.length && oldDefault.every(k => saved.includes(k));
    if (same) return defaultSelectedCols();
    // 用户改过了，但没勾 rowNo —— 自动在最前补一个 rowNo
    return ['rowNo', ...saved];
  }

  let _state = {
    selectedCols: migrateSelectedCols(store.get(STORE_EXPORT_COLS, defaultSelectedCols())),
    format: store.get(STORE_EXPORT_FMT, 'xlsx'),
    panelOpen: store.get(STORE_PANEL_OPEN, false),
    fabPos: store.get(STORE_FAB_POS, { side: 'left', bottom: 24 }),
  };
  // 立刻持久化迁移后的结果，避免老 key 一直反复迁移
  store.set(STORE_EXPORT_COLS, _state.selectedCols);

  function persistState() {
    store.set(STORE_EXPORT_COLS, _state.selectedCols);
    store.set(STORE_EXPORT_FMT, _state.format);
    store.set(STORE_PANEL_OPEN, _state.panelOpen);
    store.set(STORE_FAB_POS, _state.fabPos);
  }

  function renderPanel() {
    const existing = doc.getElementById('mab-panel');
    if (existing) existing.remove();

    const groups = {};
    for (const f of FIELD_DEFS) {
      const cat = f.category || '其他';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(f);
    }

    const panel = doc.createElement('div');
    panel.id = 'mab-panel';
    panel.dataset.open = String(_state.panelOpen);

    panel.innerHTML = `
      <div class="mab-header">
        <span>🎬 Movie Annotation Booster <small>v${(typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '?'}</small></span>
        <button class="mab-close" type="button" title="关闭">✕</button>
      </div>
      <div class="mab-body">

        <div class="mab-section">
          <div class="mab-section-title">📥 导出影视库</div>

          <div class="mab-field-group-title">导出字段（勾选要包含的列）</div>
          <div class="mab-actions">
            <button class="mab-action-btn" data-action="select-default">默认</button>
            <button class="mab-action-btn" data-action="select-all">全选</button>
            <button class="mab-action-btn" data-action="select-none">清空</button>
          </div>

          ${Object.entries(groups).map(([cat, fields]) => `
            <div class="mab-field-group">
              <div class="mab-field-group-title">${cat}</div>
              <div class="mab-field-list">
                ${fields.map(f => `
                  <label class="mab-field" title="${(f.desc || '').replace(/"/g, '&quot;')}">
                    <input type="checkbox" data-col="${f.key}" ${_state.selectedCols.includes(f.key) ? 'checked' : ''}>
                    <span>${f.label}</span>
                  </label>
                `).join('')}
              </div>
            </div>
          `).join('')}

          <div class="mab-field-group-title" style="margin-top:10px;">导出格式</div>
          <div class="mab-fmt-row">
            <button class="mab-fmt-btn" data-fmt="xlsx" data-active="${_state.format === 'xlsx'}">📊 Excel (.xlsx)</button>
            <button class="mab-fmt-btn" data-fmt="csv" data-active="${_state.format === 'csv'}">📄 CSV (.csv)</button>
          </div>

          <button class="mab-export-btn" data-action="export" style="margin-top:12px;">📥 一键导出</button>

          <div class="mab-meta">
            数据源：<code>/api/films</code> · 当前账号可见全部
          </div>
        </div>

        <div class="mab-section">
          <div class="mab-section-title">🛠 更多功能</div>
          <button class="mab-scan-btn" data-action="scan" style="width:100%; padding:10px; border-radius:8px; background:linear-gradient(135deg, #3b82f6, #8b5cf6); color:#fff; border:none; cursor:pointer; font-size:14px; font-weight:700; letter-spacing:.5px; transition:transform .1s ease, box-shadow .1s ease; margin-bottom:10px;">
            🔍 扫描电影数量
          </button>
          <div id="mab-scan-result" style="font-size:12px; color:var(--mab-text); line-height:1.6; padding:8px; background:var(--mab-bg-2); border-radius:6px; display:none;">
            <div style="font-weight:600; margin-bottom:4px;">📊 扫描结果</div>
            <div id="mab-scan-detail"></div>
          </div>
        </div>

      </div>
    `;

    // 绑定事件
    panel.querySelector('.mab-close').addEventListener('click', () => togglePanel(false));

    panel.querySelectorAll('input[type="checkbox"][data-col]').forEach(cb => {
      cb.addEventListener('change', () => {
        const key = cb.dataset.col;
        if (cb.checked) {
          if (!_state.selectedCols.includes(key)) _state.selectedCols.push(key);
        } else {
          _state.selectedCols = _state.selectedCols.filter(k => k !== key);
        }
        persistState();
      });
    });

    panel.querySelectorAll('.mab-fmt-btn').forEach(b => {
      b.addEventListener('click', () => {
        _state.format = b.dataset.fmt;
        panel.querySelectorAll('.mab-fmt-btn').forEach(x => x.dataset.active = String(x.dataset.fmt === _state.format));
        persistState();
      });
    });

    panel.querySelector('[data-action="select-default"]').addEventListener('click', () => {
      _state.selectedCols = defaultSelectedCols();
      persistState();
      renderPanel();
    });
    panel.querySelector('[data-action="select-all"]').addEventListener('click', () => {
      _state.selectedCols = FIELD_DEFS.map(f => f.key);
      persistState();
      renderPanel();
    });
    panel.querySelector('[data-action="select-none"]').addEventListener('click', () => {
      _state.selectedCols = [];
      persistState();
      renderPanel();
    });

    panel.querySelector('[data-action="export"]').addEventListener('click', doExport);
    panel.querySelector('[data-action="scan"]').addEventListener('click', doScan);

    doc.body.appendChild(panel);
    applyFabPosition(_state.fabPos);   // 让面板与 FAB 同侧
  }

  // ============================================================
  //  面板视口适配 - 确保菜单完全可见
  // ============================================================
  function adjustPanelToViewport() {
    const panel = doc.getElementById('mab-panel');
    if (!panel || panel.dataset.open !== 'true') return;

    const rect = panel.getBoundingClientRect();
    const vh = win.innerHeight;
    const vw = win.innerWidth;
    const MARGIN = 10;

    // 计算面板当前 bottom 值
    let bottom = parseInt(panel.style.bottom) || 0;

    // 检查顶部是否超出
    if (rect.top < MARGIN) {
      // 面板太高，顶部超出视口，调整 bottom 使面板顶部留边距
      const panelHeight = rect.height;
      bottom = vh - panelHeight - MARGIN;
      if (bottom < MARGIN) bottom = MARGIN; // 防止底部也超出
      panel.style.bottom = `${bottom}px`;
    }

    // 检查底部是否超出（面板有 max-height，但仍可能超出）
    const newRect = panel.getBoundingClientRect();
    if (newRect.bottom > vh - MARGIN) {
      bottom = bottom + (vh - MARGIN - newRect.bottom);
      if (bottom < MARGIN) bottom = MARGIN;
      panel.style.bottom = `${bottom}px`;
    }

    // 检查水平方向是否超出
    if (rect.left < MARGIN) {
      panel.style.left = `${MARGIN}px`;
      panel.style.right = 'auto';
    }
    if (rect.right > vw - MARGIN) {
      panel.style.right = `${MARGIN}px`;
      panel.style.left = 'auto';
    }
  }

  // ============================================================
  //  FAB / Panel 位置应用器
  //  pos = { side: 'left'|'right', bottom: number(px) }
  // ============================================================
  function applyFabPosition(pos) {
    const fab = doc.getElementById('mab-fab');
    if (fab) {
      fab.style.bottom = `${pos.bottom}px`;
      if (pos.side === 'right') {
        fab.style.right = '20px';
        fab.style.left = 'auto';
      } else {
        fab.style.left = '20px';
        fab.style.right = 'auto';
      }
    }
    const panel = doc.getElementById('mab-panel');
    if (panel) {
      // 面板在 FAB 上方 64px（FAB 高度 52 + gap 12 = 64）
      panel.style.bottom = `${pos.bottom + 64}px`;
      if (pos.side === 'right') {
        panel.style.right = '20px';
        panel.style.left = 'auto';
      } else {
        panel.style.left = '20px';
        panel.style.right = 'auto';
      }
    }
  }

  function togglePanel(open) {
    if (typeof open !== 'boolean') open = !(_state.panelOpen);
    _state.panelOpen = open;
    persistState();
    const fab = doc.getElementById('mab-fab');
    if (fab) fab.dataset.open = String(open);
    let panel = doc.getElementById('mab-panel');
    if (panel) panel.dataset.open = String(open);
    else if (open) renderPanel();
    // render 后再 apply 一次位置
    applyFabPosition(_state.fabPos);

    // 面板显示后，调整到视口内
    if (open) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          adjustPanelToViewport();
        });
      });
    }
  }

  // ============================================================
  //  导出动作
  // ============================================================
  async function doExport() {
    const panel = doc.getElementById('mab-panel');
    const btn = panel ? panel.querySelector('[data-action="export"]') : null;

    if (_state.selectedCols.length === 0) {
      toast('⚠️ 请至少勾选一个字段', 'error', 2500);
      return;
    }

    // 按 FIELD_DEFS 定义的顺序排列，保证导出列顺序稳定
    const orderedCols = FIELD_DEFS.filter(f => _state.selectedCols.includes(f.key)).map(f => f.key);
    const headerLabels = orderedCols.map(k => FIELD_DEFS.find(f => f.key === k).label);

    if (btn) { btn.dataset.state = 'loading'; btn.textContent = '⏳ 抓取中...'; }
    toast('已安装拦截器，正在触发列表请求（~3 秒）...', 'info', 3000);

    try {
      const raw = await acquireCatalog();
      const rows = normalize(raw);

      if (btn) btn.textContent = '⏳ 生成文件...';
      const out = await exportAs(rows, orderedCols, headerLabels, _state.format);

      win.__movies = {
        version: (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '?',
        fetchedAt: new Date().toISOString(),
        raw, films: rows,
        byCategory(c) { return rows.filter(r => (r.category || '').includes(c)); },
        search(q) {
          const k = String(q || '').toLowerCase();
          return rows.filter(r =>
            (r.title && r.title.toLowerCase().includes(k)) ||
            (r.titleEn && r.titleEn.toLowerCase().includes(k)) ||
            (r.director && r.director.toLowerCase().includes(k)));
        },
      };

      console.log(`${TAG} ✅ 导出成功 — ${rows.length} 部电影 → 标注影视库films-*.${out.format}  (${out.size} bytes)`);
      console.table(rows.slice(0, 10));
      toast(`✅ 已导出 ${rows.length} 部 → 标注影视库films-*.${out.format}`, 'ok', 3500);

      if (btn) {
        btn.textContent = `✅ 已导出 ${rows.length} 部`;
        setTimeout(() => { btn.dataset.state = ''; btn.textContent = '📥 一键导出'; }, 2500);
      }
    } catch (e) {
      console.error(`${TAG} 导出失败:`, e);
      toast(`❌ 导出失败：${e.message}`, 'error', 5000);
      if (btn) { btn.dataset.state = ''; btn.textContent = '📥 一键导出'; }
    }
  }

  // ============================================================
  //  扫描电影数量
  // ============================================================
  async function doScan() {
    const panel = doc.getElementById('mab-panel');
    const scanBtn = panel ? panel.querySelector('[data-action="scan"]') : null;
    const resultDiv = doc.getElementById('mab-scan-result');
    const detailDiv = doc.getElementById('mab-scan-detail');

    if (scanBtn) { scanBtn.dataset.state = 'loading'; scanBtn.textContent = '⏳ 扫描中...'; }

    toast('正在扫描电影数量（~3 秒）...', 'info', 3000);

    try {
      const raw = await acquireCatalog();
      const rows = normalize(raw);
      const total = rows.length;

      // 分析数据
      const maxRowNo = Math.max(...rows.map(r => r.rowNo));
      const maxId = Math.max(...rows.map(r => r.id || 0));
      const after95 = rows.filter(r => r.rowNo > 95).length;
      const categories = {};
      rows.forEach(r => {
        const cat = r.category || '未分类';
        categories[cat] = (categories[cat] || 0) + 1;
      });

      // 显示结果
      let html = `<div>✅ 共 <strong style="color:#10b981;">${total}</strong> 部电影</div>`;
      html += `<div>📊 最大序号: ${maxRowNo} | 最大ID: ${maxId}</div>`;

      if (after95 > 0) {
        html += `<div style="color:#f59e0b; margin-top:4px;">⚠️ 有 <strong>${after95}</strong> 部电影在 95 部之后（序号 ${96}~${maxRowNo}）</div>`;
      } else {
        html += `<div style="color:#10b981; margin-top:4px;">✅ 当前只有 ${total} 部电影（≤95）</div>`;
      }

      html += `<div style="margin-top:6px; font-size:11px; color:var(--mab-text-dim);">分类统计: ${Object.entries(categories).map(([k, v]) => `${k}(${v})`).join(', ')}</div>`;

      if (detailDiv) detailDiv.innerHTML = html;
      if (resultDiv) resultDiv.style.display = 'block';

      console.log(`${TAG} ✅ 扫描完成 — ${total} 部电影`, rows);
      toast(`✅ 扫描完成：共 ${total} 部电影`, 'ok', 3000);

      // 结果显示后，调整面板位置（可能因为内容增加而导致面板超出视口）
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          adjustPanelToViewport();
        });
      });

      if (scanBtn) {
        scanBtn.dataset.state = '';
        scanBtn.textContent = '🔍 重新扫描';
      }
    } catch (e) {
      console.error(`${TAG} 扫描失败:`, e);
      toast(`❌ 扫描失败：${e.message}`, 'error', 5000);

      if (scanBtn) { scanBtn.dataset.state = ''; scanBtn.textContent = '🔍 扫描电影数量'; }
    }
  }

  // ============================================================
  //  FAB（左下角悬浮按钮）
  // ============================================================
  function mountFAB() {
    if (doc.getElementById('mab-fab')) return;
    if (!doc.body) return;

    const fab = doc.createElement('button');
    fab.id = 'mab-fab';
    fab.type = 'button';
    fab.textContent = '🎬';
    fab.title = 'Movie Annotation Booster — 点击打开面板，长按拖动可吸附到左/右边';
    fab.dataset.open = String(_state.panelOpen);
    doc.body.appendChild(fab);

    // ----- 拖动逻辑（区分 click vs drag，靠边吸附，位置持久化）-----
    const FAB_HALF = 26;     // FAB 宽度 52 / 2
    const EDGE_GAP = 20;     // 距边缘 20px
    const DRAG_THRESHOLD = 4; // 移动 >4px 才视为拖拽，否则当作点击
    const MIN_BOTTOM = 12;
    const MAX_TOP = 12;       // 顶部留白

    let dragging = false;
    let pointerId = null;
    let startX = 0, startY = 0;
    let startBottom = 0, startLeftPx = 0;
    let moved = false;
    let suppressNextClick = false;

    function onPointerDown(e) {
      // 只响应主键
      if (e.button !== undefined && e.button !== 0) return;
      pointerId = e.pointerId;
      try { fab.setPointerCapture(pointerId); } catch {}
      const r = fab.getBoundingClientRect();
      startBottom = win.innerHeight - r.bottom;
      startLeftPx = r.left;
      startX = e.clientX;
      startY = e.clientY;
      moved = false;
      // 拖动期间用 left+bottom 绝对定位，避免 transition 抖动
      fab.style.transition = 'none';
      fab.style.left = `${startLeftPx}px`;
      fab.style.right = 'auto';
      fab.style.bottom = `${startBottom}px`;
    }

    function onPointerMove(e) {
      if (pointerId == null || e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragging) {
        if (Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
        dragging = true;
        fab.dataset.dragging = 'true';
      }
      // 同步面板隐藏（避免拖到屏幕另一侧时面板还留在原位）
      const panel = doc.getElementById('mab-panel');
      if (panel && panel.dataset.open === 'true') panel.style.display = 'none';

      const newLeft = Math.max(MAX_TOP, Math.min(win.innerWidth - FAB_HALF * 2 - MAX_TOP, startLeftPx + dx));
      const newBottom = Math.max(MIN_BOTTOM, Math.min(win.innerHeight - FAB_HALF * 2 - MAX_TOP, startBottom - dy));
      fab.style.left = `${newLeft}px`;
      fab.style.bottom = `${newBottom}px`;
    }

    function onPointerUp(e) {
      if (pointerId == null || (e.pointerId !== undefined && e.pointerId !== pointerId)) return;
      try { fab.releasePointerCapture(pointerId); } catch {}
      pointerId = null;

      if (!dragging) {
        // 没拖动 → 当成 click，让 click 事件正常触发 togglePanel
        fab.style.transition = '';
        return;
      }

      // 拖动结束：吸附到最近的左/右边
      dragging = false;
      delete fab.dataset.dragging;
      const r = fab.getBoundingClientRect();
      const centerX = r.left + r.width / 2;
      const screenCenter = win.innerWidth / 2;
      const side = centerX < screenCenter ? 'left' : 'right';
      const bottom = Math.max(MIN_BOTTOM, win.innerHeight - r.bottom);

      _state.fabPos = { side, bottom };
      persistState();

      // 恢复 transition 让吸附有动画感，先清掉拖动期间的 inline left
      fab.style.transition = '';
      fab.style.left = '';
      fab.style.right = '';
      fab.style.bottom = '';
      applyFabPosition(_state.fabPos);

      // 恢复面板显示（如果之前是开的）
      const panel = doc.getElementById('mab-panel');
      if (panel && panel.dataset.open === 'true') {
        panel.style.display = '';
        // 等待渲染完成后调整位置
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            adjustPanelToViewport();
          });
        });
      }

      // 抑制紧随其后的 click 事件（pointer up 后浏览器会派发 click）
      suppressNextClick = true;
      setTimeout(() => { suppressNextClick = false; }, 50);
    }

    fab.addEventListener('pointerdown', onPointerDown);
    fab.addEventListener('pointermove', onPointerMove);
    fab.addEventListener('pointerup', onPointerUp);
    fab.addEventListener('pointercancel', onPointerUp);

    fab.addEventListener('click', (e) => {
      if (suppressNextClick) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      togglePanel();
    });

    // 应用持久化的初始位置
    applyFabPosition(_state.fabPos);

    // 首次加载若上次面板是打开的，自动恢复
    if (_state.panelOpen) renderPanel();

    // 窗口缩小时确保 FAB 不会跑出屏幕
    win.addEventListener('resize', () => {
      const maxBottom = win.innerHeight - FAB_HALF * 2 - MAX_TOP;
      if (_state.fabPos.bottom > maxBottom) {
        _state.fabPos.bottom = Math.max(MIN_BOTTOM, maxBottom);
        persistState();
        applyFabPosition(_state.fabPos);
      }
      // 同时调整面板位置
      adjustPanelToViewport();
    });
  }

  function mount() {
    injectStyle();
    mountFAB();
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }

  // SPA 路由 / DOM 重挂兜底
  win.addEventListener('hashchange', () => setTimeout(mount, 100));
  win.addEventListener('popstate', () => setTimeout(mount, 100));
  try {
    const mo = new MutationObserver(() => {
      if (!doc.getElementById('mab-fab')) mountFAB();
    });
    if (doc.body) mo.observe(doc.body, { childList: true, subtree: false });
  } catch {}

  // ============================================================
  //  GM 菜单
  // ============================================================
  if (typeof GM_registerMenuCommand === 'function' && win === win.top) {
    try {
      GM_registerMenuCommand('🎬 打开 / 关闭面板', () => togglePanel());
      GM_registerMenuCommand('📥 快速导出（用上次的设置）', doExport);
      GM_registerMenuCommand('🔍 扫描电影数量', doScan);
      GM_registerMenuCommand('ℹ️ 关于 Movie Annotation Booster', () => {
        const v = (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '?';
        alert(
          `Movie Annotation Booster v${v}\n\n` +
          `腾讯视频电影镜头标注平台提效工具\n` +
          `作者：godwayxiong熊（实习生）\n` +
          `反馈：825121444@qq.com`
        );
      });
    } catch {}
  }

  console.log(`${TAG} Movie Annotation Booster v${(typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '?'} 已加载`);
})();
