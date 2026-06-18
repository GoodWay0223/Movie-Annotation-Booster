/* =============================================================================
 *  Movie Annotation Scraper (Stage B) - v2.0.0
 *  -----------------------------------------------------------------------------
 *  Target  : https://tvi.v.qq.com/movie-annotation/#/  (影视库 page)
 *  Purpose : Acquire the full film catalog and export CSV + JSON.
 *
 *  2026-06-17 (v2.0): Site now uses React with client-side filtering.
 *    All film data is stored in React state — no API call needed.
 *    v2.0 extracts data directly from React fiber tree; network
 *    hook+POST is only a fallback if React extraction fails.
 *
 *  Auth strategy:
 *    Primary: walk React fiber tree, find component with film array
 *    in hooks state (type name 'MS'). Instant, no network needed.
 *    Fallback: hook + POST {"action":"list"} with captured auth.
 *
 *  Usage:
 *    Paste into F12 Console while logged-in on the 影视库 page. The script
 *    auto-runs, downloads `films-<timestamp>.csv` + `.json`, and exposes
 *    `window.__movies` with helpers (byStatus / byCategory / search).
 *
 *  Author  : godwayxiong 熊
 *  License : MIT
 * ============================================================================= */

(async function runScraper() {
  'use strict';

  const TAG = '%c[SCRAPER]';
  const STYLE_OK    = 'color:#fff;background:#10b981;padding:2px 6px;border-radius:3px;font-weight:bold;';
  const STYLE_WARN  = 'color:#fff;background:#f59e0b;padding:2px 6px;border-radius:3px;font-weight:bold;';
  const STYLE_ERR   = 'color:#fff;background:#ef4444;padding:2px 6px;border-radius:3px;font-weight:bold;';
  const STYLE_INFO  = 'color:#fff;background:#3b82f6;padding:2px 6px;border-radius:3px;font-weight:bold;';

  const API_PATH = '/movie-annotation/api/films';

  // =============================================================
  //  React state 直接提取 + 网络 hook 兜底
  // =============================================================
  function acquireCatalog() {
    return new Promise((resolve, reject) => {

      // ===== 策略 A: 从 React 内存中提取 =====
      function tryExtractFromReact() {
        try {
          var all = document.querySelectorAll('*');
          for (var i = 0; i < all.length; i++) {
            var ck = Object.keys(all[i]).find(function(k) { return k.startsWith('__reactContainer$'); });
            if (ck) {
              var container = all[i][ck];
              var visited = new Set();
              function walk(node, depth) {
                if (!node || depth > 40 || visited.has(node)) return null;
                visited.add(node);
                var ms = node.memoizedState;
                while (ms) {
                  var q = ms.queue;
                  if (q && q.lastRenderedState) {
                    var rs = q.lastRenderedState;
                    if (Array.isArray(rs) && rs.length >= 50 && rs[0] && rs[0].title && rs[0].id) {
                      console.log(`${TAG} ✅ extracted ${rs.length} films from React state (type=${node.type?.name || 'anon'})`, STYLE_OK);
                      return rs;
                    }
                    if (typeof rs === 'object' && rs !== null && !Array.isArray(rs)) {
                      for (var k of Object.keys(rs)) {
                        if (Array.isArray(rs[k]) && rs[k].length >= 50 && rs[k][0] && rs[k][0].title) {
                          console.log(`${TAG} ✅ extracted ${rs[k].length} films from React state.${k}`, STYLE_OK);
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
            }
          }
        } catch (e) {
          console.log(`${TAG} React extraction failed: ${e.message}`, STYLE_WARN);
        }
        return null;
      }

      var reactData = tryExtractFromReact();
      if (reactData) {
        resolve({ data: reactData });
        return;
      }

      console.log(`${TAG} React extraction not available, falling back to network...`, STYLE_WARN);

      // ===== 策略 B: 网络兜底 =====
      const TIMEOUT_MS = 60_000;
      let done = false;
      let lastCapturedHeaders = null;
      let tryingPost = false;

      const nativeFetch = window.fetch;
      const nativeXHROpen = XMLHttpRequest.prototype.open;
      const nativeXHRSend = XMLHttpRequest.prototype.send;
      const nativeXHRSetReqHeader = XMLHttpRequest.prototype.setRequestHeader;

      function uninstall() {
        try { window.fetch = nativeFetch; } catch {}
        try { XMLHttpRequest.prototype.open = nativeXHROpen; } catch {}
        try { XMLHttpRequest.prototype.send = nativeXHRSend; } catch {}
        try { XMLHttpRequest.prototype.setRequestHeader = nativeXHRSetReqHeader; } catch {}
      }
      function finish(err, data) {
        if (done) return; done = true; clearTimeout(timer); uninstall();
        if (err) reject(err); else resolve(data);
      }
      function matches(u) { try { return String(u).includes(API_PATH); } catch { return false; } }

      async function tryDirectPost() {
        if (done || tryingPost || !lastCapturedHeaders) return;
        tryingPost = true;
        try {
          const res = await nativeFetch(`${API_PATH}?_t=${Date.now()}`, {
            method: 'POST', credentials: 'include',
            headers: { ...lastCapturedHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'list' }),
          });
          if (done) return;
          const json = await res.json();
          if (json && Array.isArray(json.data) && json.data.length > 0) finish(null, json);
        } catch (e) {
          console.log(`${TAG} direct POST failed: ${e.message}`, STYLE_WARN);
        } finally { tryingPost = false; }
      }

      const timer = setTimeout(() => {
        if (done) return;
        if (lastCapturedHeaders) tryDirectPost().catch(() => finish(new Error('timeout-60s')));
        else finish(new Error('timeout-60s-no-auth'));
      }, TIMEOUT_MS);

      window.fetch = function (input, init) {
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

      XMLHttpRequest.prototype.open = function (method, url) {
        try { this.__scraperUrl = url; this.__scraperHeaders = {}; } catch {}
        return nativeXHROpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
        try { if (this.__scraperHeaders) this.__scraperHeaders[k] = v; } catch {}
        return nativeXHRSetReqHeader.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function (body) {
        if (matches(this.__scraperUrl)) {
          if (this.__scraperHeaders && Object.keys(this.__scraperHeaders).length > 0) lastCapturedHeaders = { ...this.__scraperHeaders };
          if (lastCapturedHeaders && !done) setTimeout(() => { tryDirectPost(); }, 100);
        }
        return nativeXHRSend.apply(this, arguments);
      };

      console.log(`${TAG} 🎯 network hook armed (60s fallback)`, STYLE_INFO);
    });
  }

  // =============================================================
  //  Acquire raw
  // =============================================================
  let raw;
  try { raw = await acquireCatalog(); }
  catch (e) {
    console.log(`${TAG} acquisition failed: ${e.message}`, STYLE_ERR);
    console.log(
      `${TAG} Manual fix: DevTools → Network → /api/films → right-click → Copy as fetch.\n` +
      'Paste the fetch() call in console — it will return the catalog. Pass it to window.__overrideRaw\n' +
      'and re-run this script to skip acquisition.',
      STYLE_WARN
    );
    if (window.__overrideRaw && Array.isArray(window.__overrideRaw.data)) {
      console.log(`${TAG} using window.__overrideRaw as fallback`, STYLE_INFO);
      raw = window.__overrideRaw;
    } else { return; }
  }

  if (!raw || !Array.isArray(raw.data)) {
    console.log(`${TAG} unexpected response shape (no .data[])`, STYLE_ERR);
    console.log(raw);
    return;
  }

  const films = raw.data;
  const categoriesMeta = Array.isArray(raw.categories) ? raw.categories : [];

  console.log(`${TAG} ✅ acquired ${films.length} films`, STYLE_OK);

  // =============================================================
  //  Normalize
  // =============================================================
  const STATUS_LABEL = {
    'none':        '未开始',
    'in_progress': '进行中',
    'inProgress':  '进行中',
    'doing':       '进行中',
    'done':        '已完成',
    'finished':    '已完成',
    'submitted':   '已提交',
    'reviewing':   '待审核',
    'rejected':    '已驳回',
  };
  const fmtDuration = (min) => {
    if (typeof min !== 'number' || !isFinite(min)) return '';
    const h = Math.floor(min / 60), m = min % 60;
    return h > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`;
  };

  const rows = films.map((f) => {
    const cats = typeof f.category === 'string'
      ? f.category.split(/[,，、/|]/).map(s => s.trim()).filter(Boolean) : [];
    return {
      id: f.id,
      title: f.title || '',
      titleEn: f.titleEn || '',
      category: f.category || '',
      categories: cats,
      categoryCount: cats.length,
      director: f.director || '',
      year: f.year ?? '',
      durationMin: f.duration ?? '',
      durationHuman: fmtDuration(f.duration),
      annotationStatus: f.annotationStatus || '',
      annotationStatusLabel: STATUS_LABEL[f.annotationStatus] || f.annotationStatus || '',
      clipCount: f.clipCount ?? 0,
      submittedCount: f.submittedCount ?? 0,
      sortOrder: f.sortOrder ?? '',
      createdAt: f.createdAt || '',
      posterUrl: f.posterUrl || '',
      videoUrl: f.videoUrl || '',
      shotsIndexUrl: f.shotsIndexUrl || '',
      description: f.description || '',
    };
  });

  // =============================================================
  //  Stats
  // =============================================================
  const statusFreq = rows.reduce((a, r) => (a[r.annotationStatus || '(empty)'] = (a[r.annotationStatus || '(empty)'] || 0) + 1, a), {});
  const catFreq = {};
  for (const r of rows) for (const c of r.categories) catFreq[c] = (catFreq[c] || 0) + 1;
  const catFreqSorted = Object.entries(catFreq).sort((a, b) => b[1] - a[1]);
  const totalDurationMin = rows.reduce((s, r) => s + (Number(r.durationMin) || 0), 0);
  const totalClips = rows.reduce((s, r) => s + (Number(r.clipCount) || 0), 0);
  const totalSubmitted = rows.reduce((s, r) => s + (Number(r.submittedCount) || 0), 0);

  console.group(`${TAG} catalog — ${rows.length} movies`, STYLE_OK);
  console.log('total duration        :', `${totalDurationMin} min  (~${(totalDurationMin / 60).toFixed(1)} h)`);
  console.log('total clips made      :', totalClips);
  console.log('total clips submitted :', totalSubmitted);
  console.log('status breakdown      :', statusFreq);
  console.log('category breakdown    :', Object.fromEntries(catFreqSorted));
  console.log('(server category meta):', categoriesMeta);
  console.groupEnd();

  console.table(rows.map((r) => ({
    id: r.id, title: r.title, category: r.category, year: r.year,
    duration: r.durationHuman, status: r.annotationStatusLabel,
    clips: r.clipCount, submitted: r.submittedCount,
  })));

  // =============================================================
  //  Export
  // =============================================================
  const CSV_COLUMNS = [
    'id', 'title', 'titleEn', 'category', 'categoryCount',
    'director', 'year', 'durationMin', 'durationHuman',
    'annotationStatus', 'annotationStatusLabel',
    'clipCount', 'submittedCount', 'sortOrder', 'createdAt',
    'posterUrl', 'videoUrl', 'shotsIndexUrl', 'description',
  ];
  const csvEsc = (v) => {
    if (v == null) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '\uFEFF' + CSV_COLUMNS.join(',') + '\n' +
    rows.map(r => CSV_COLUMNS.map(k => csvEsc(r[k])).join(',')).join('\n');
  const json = JSON.stringify({ exportedAt: new Date().toISOString(), count: rows.length, films: rows }, null, 2);

  function download(filename, mime, text) {
    try {
      const blob = new Blob([text], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: filename });
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
      console.log(`${TAG} downloaded ${filename} (${text.length} chars)`, STYLE_OK);
    } catch (e) { console.log(`${TAG} download failed: ${e.message}`, STYLE_WARN); }
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  download(`films-${stamp}.csv`, 'text/csv;charset=utf-8', csv);
  download(`films-${stamp}.json`, 'application/json;charset=utf-8', json);

  // =============================================================
  //  Expose
  // =============================================================
  window.__movies = {
    version: '1.0.0',
    fetchedAt: new Date().toISOString(),
    raw,
    films: rows,
    categoriesMeta,
    stats: {
      total: rows.length,
      totalDurationMin,
      totalClips,
      totalSubmitted,
      statusFreq,
      categoryFreq: Object.fromEntries(catFreqSorted),
    },
    csv, json,
    byStatus(s) { return rows.filter(r => r.annotationStatus === s); },
    byCategory(c) { return rows.filter(r => r.categories.includes(c)); },
    search(q) {
      const k = String(q || '').toLowerCase();
      return rows.filter(r =>
        (r.title && r.title.toLowerCase().includes(k)) ||
        (r.titleEn && r.titleEn.toLowerCase().includes(k)) ||
        (r.director && r.director.toLowerCase().includes(k)));
    },
  };

  console.log(
    `${TAG} ✓ done. window.__movies ready. Try:\n` +
    '    __movies.films               // 95 normalized rows\n' +
    '    __movies.stats               // counts & breakdowns\n' +
    '    __movies.byStatus("none")    // 未开始的电影\n' +
    '    __movies.byCategory("剧情")  // 剧情类\n' +
    '    __movies.search("彗星")      // 模糊搜索',
    STYLE_OK
  );
})();
