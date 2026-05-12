/* =============================================================================
 *  Movie Annotation Scraper (Stage B) - v1.0.0
 *  -----------------------------------------------------------------------------
 *  Target  : https://tvi.v.qq.com/movie-annotation/#/  (影视库 page)
 *  Purpose : Acquire the full film catalog and export CSV + JSON.
 *
 *  Verified result (2026-05-12):
 *    The /api/films endpoint is NOT paginated — it returns the full catalog
 *    in a single response (currently 95 films, matches UI footer "共 95 部作品").
 *    Earlier 0.2 "data:[]" was a status-filter artifact; 0.3 lazy-scroll path
 *    was unnecessary. v1.0 keeps the simple "hook + trigger" path with a
 *    60s replay fallback for resilience.
 *
 *  Auth strategy:
 *    The page injects `Authorization` + `X-Auth-Code` via axios request
 *    interceptor on its own axios instance. A naive fetch from console
 *    gets 401. So we:
 *
 *      1) Install a one-shot fetch/XHR interceptor on the page.
 *      2) Auto-click "全部" status tabs to force the page to re-issue
 *         `GET /api/films` via its own axios (with full auth).
 *      3) Capture the response body; only accept data.length > 0.
 *      4) Fallback: if no non-empty response in 60s, replay the request
 *         ourselves using the headers we captured from the in-flight call.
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
  //  Hook + trigger + replay
  // =============================================================
  function acquireCatalog() {
    return new Promise((resolve, reject) => {
      const TIMEOUT_MS = 60_000;
      let done = false;
      let lastCapturedHeaders = null;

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
      function settle(data) { if (done) return; done = true; clearTimeout(timer); uninstall(); resolve(data); }
      function matches(u) { try { return String(u).includes(API_PATH); } catch { return false; } }

      const timer = setTimeout(async () => {
        if (done) return;
        if (lastCapturedHeaders) {
          console.log(`${TAG} 60s timeout, replaying request with captured auth...`, STYLE_WARN);
          uninstall();
          done = true;
          try {
            const res = await fetch(`${API_PATH}?_t=${Date.now()}`, {
              method: 'GET', credentials: 'include', headers: { ...lastCapturedHeaders },
            });
            if (res.ok) {
              const json = await res.json();
              if (json && Array.isArray(json.data) && json.data.length > 0) return resolve(json);
              return reject(new Error('replay-empty-data'));
            }
            return reject(new Error(`replay-http-${res.status}`));
          } catch (e) { return reject(new Error(`replay-error: ${e.message}`)); }
        }
        uninstall();
        done = true;
        reject(new Error('interceptor-timeout-60s'));
      }, TIMEOUT_MS);

      // fetch hook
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
        }
        const p = nativeFetch.apply(this, arguments);
        if (matches(u)) {
          p.then(async (res) => {
            try {
              const json = JSON.parse(await res.clone().text());
              if (json && Array.isArray(json.data) && json.data.length > 0) settle(json);
              else if (json && Array.isArray(json.data)) console.log(`${TAG} got data=[] (status-filtered view), waiting for "全部" response...`, STYLE_WARN);
            } catch {}
          }).catch(() => {});
        }
        return p;
      };

      // XHR hook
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
          if (this.__scraperHeaders && Object.keys(this.__scraperHeaders).length > 0) {
            lastCapturedHeaders = { ...this.__scraperHeaders };
          }
          this.addEventListener('loadend', () => {
            try {
              const txt = (this.responseType === '' || this.responseType === 'text') ? this.responseText : JSON.stringify(this.response);
              const json = JSON.parse(txt);
              if (json && Array.isArray(json.data) && json.data.length > 0) settle(json);
              else if (json && Array.isArray(json.data)) console.log(`${TAG} got data=[] (status-filtered view), waiting for "全部" response...`, STYLE_WARN);
            } catch {}
          });
        }
        return nativeXHRSend.apply(this, arguments);
      };

      console.log(`${TAG} 🎯 Interceptor armed (60s window).`, STYLE_INFO);

      // Auto-trigger sequence: status tabs cycle so the page MUST refetch.
      setTimeout(() => {
        if (done) return;
        try {
          const all = Array.from(document.querySelectorAll('button,a,div,span,li'));
          const findByText = (txt) => all.filter(el =>
            (el.textContent || '').trim() === txt && el.offsetParent !== null && el.children.length < 3);
          const seq = ['标注中', '未标注', '已标注', '全部', '全部'];
          let delay = 0, clicked = 0;
          for (const label of seq) {
            for (const el of findByText(label)) {
              setTimeout(() => { if (!done) { try { el.click(); } catch {} } }, delay);
              delay += 150;
              clicked++;
            }
          }
          if (clicked > 0) console.log(`${TAG} auto-clicked ${clicked} tab(s), ends on "全部"`, STYLE_INFO);
          else console.log(`${TAG} no tabs found, please click "全部" manually (top-right status bar)`, STYLE_WARN);
        } catch (e) { console.log(`${TAG} auto-trigger error: ${e.message}`, STYLE_WARN); }
      }, 100);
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
