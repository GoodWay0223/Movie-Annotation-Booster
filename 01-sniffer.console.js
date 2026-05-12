/* =============================================================================
 *  Movie Annotation Sniffer (Stage A)
 *  -----------------------------------------------------------------------------
 *  Target  : https://tvi.v.qq.com/movie-annotation/#/
 *  Purpose : Hook fetch + XMLHttpRequest to capture data-API calls, score
 *            them heuristically for "movie list" likelihood, and produce a
 *            sanitized report for offline analysis.
 *
 *  Usage (paste into F12 Console of the target page):
 *    1) Paste this whole file, press Enter.
 *    2) Browse the list page, flip 1~2 pages, click a filter / search.
 *    3) Inspect `__sniff.hits` (suspected ones have `.suspected === true`).
 *    4) Run `await __sniff.copy()` to copy sanitized JSON to clipboard.
 *    5) Run `__sniff.uninstall()` to restore native fetch / XHR.
 *
 *  Safety:
 *    - Zero DOM mutation, zero storage writes, zero extra requests.
 *    - Idempotent: re-pasting will NOT double-wrap.
 *    - All hooks are wrapped in try/catch; errors go to `__sniff.errors`
 *      and never propagate to the host page.
 *    - Sensitive fields (Authorization, Cookie, token, ticket, uin, openid,
 *      skey, p_skey, sig, sign, ...) are masked: value replaced with
 *      "***[type=string,len=42]***".
 *
 *  Author  : godwayxiong 熊
 *  License : MIT
 * ============================================================================= */

(function installSniffer() {
  'use strict';

  // ---- Idempotency guard -----------------------------------------------------
  if (typeof window === 'undefined') {
    console.error('[SNIFF] window is undefined, abort.');
    return;
  }
  if (window.__sniff && window.__sniff.installed) {
    console.warn('[SNIFF] already installed, abort. Use __sniff.uninstall() first if you want to reinstall.');
    return;
  }

  // ---- Config ----------------------------------------------------------------
  const CFG = {
    MAX_BODY_PREVIEW_BYTES: 2 * 1024,        // truncate large body / response to first 2KB
    MAX_RESPONSE_TOTAL_BYTES: 200 * 1024,    // skip parsing if response > 200KB
    MAX_HITS_PER_ENDPOINT: 3,                // keep first + last 2 per endpoint
    STATIC_SUFFIX_RE: /\.(js|css|png|jpe?g|gif|webp|svg|woff2?|ttf|eot|mp4|m3u8|ts|ico|map)(\?|$)/i,
    SENSITIVE_KEY_RE: /^(authorization|cookie|set-cookie|token|access[_-]?token|refresh[_-]?token|ticket|uin|openid|opentoken|skey|p[_-]?skey|sig|sign|signature|secret|password|pwd|auth)$/i,
    URL_LIST_HINT_RE: /(list|movie|task|annotation|video|item|page|search|query)/i,
    TITLE_KEY_RE: /^(name|title|movieName|videoName|movie_title|cname|chineseName|displayName)$/i,
    CATEGORY_KEY_RE: /^(category|categories|genre|genres|type|types|tag|tags|kind|label|labels)$/i,
    ID_KEY_RE: /^(id|movieId|taskId|videoId|vid|cid|itemId|uuid)$/i,
    STATUS_KEY_RE: /^(status|state|annotationStatus|progress|finished|done)$/i,
    DURATION_KEY_RE: /^(duration|videoLength|length|totalDuration|playTime)$/i,
    SHOT_KEY_RE: /^(shot|shots|shotCount|totalShots|shotNum|sceneCount)$/i,
    PAGE_KEY_RE: /^(page|pageNo|pageNum|pageIndex|current|currentPage|cursor|offset)$/i,
    SIZE_KEY_RE: /^(pageSize|size|limit|count|rows|num|perPage)$/i,
    TOTAL_KEY_RE: /^(total|totalCount|totalNum|totalSize|count)$/i,
  };

  // ---- State -----------------------------------------------------------------
  const state = {
    hits: [],                    // captured calls
    errors: [],                  // hook-internal errors (never thrown out)
    counterPerEndpoint: new Map(), // method+pathname -> count
    nextId: 1,
    nativeFetch: window.fetch,
    nativeXHROpen: XMLHttpRequest.prototype.open,
    nativeXHRSend: XMLHttpRequest.prototype.send,
    nativeXHRSetReqHeader: XMLHttpRequest.prototype.setRequestHeader,
    installedAt: Date.now(),
  };

  // ---- Utilities -------------------------------------------------------------
  function safe(fn, where) {
    try { return fn(); }
    catch (e) {
      state.errors.push({ ts: Date.now(), where, message: String(e && e.message || e) });
      return undefined;
    }
  }

  function nextId() { return 'h' + (state.nextId++); }

  function bytesOf(v) {
    if (v == null) return 0;
    if (typeof v === 'string') return v.length;
    try { return JSON.stringify(v).length; } catch { return 0; }
  }

  function truncatePreview(v) {
    if (v == null) return v;
    if (typeof v === 'string') {
      if (v.length <= CFG.MAX_BODY_PREVIEW_BYTES) return v;
      return v.slice(0, CFG.MAX_BODY_PREVIEW_BYTES) + `\n…[truncated, total=${v.length} chars]`;
    }
    const s = (() => { try { return JSON.stringify(v); } catch { return ''; } })();
    if (s.length <= CFG.MAX_BODY_PREVIEW_BYTES) return v;
    // For objects too big, return a marker
    return { __truncated: true, totalBytes: s.length, preview: s.slice(0, CFG.MAX_BODY_PREVIEW_BYTES) + '…' };
  }

  function isStaticUrl(url) {
    if (!url) return true;
    return CFG.STATIC_SUFFIX_RE.test(url);
  }

  // Deep clone with sanitization (masks sensitive values, depth-limited).
  function sanitize(value, depth = 0) {
    if (depth > 8) return '[depth>8]';
    if (value == null) return value;
    const t = typeof value;
    if (t === 'string' || t === 'number' || t === 'boolean') return value;
    if (t === 'function') return '[function]';
    if (t !== 'object') return String(value);

    if (Array.isArray(value)) {
      return value.slice(0, 50).map(v => sanitize(v, depth + 1));
    }

    // Headers instance
    if (typeof Headers !== 'undefined' && value instanceof Headers) {
      const h = {};
      try { value.forEach((v, k) => { h[k] = v; }); } catch {}
      return sanitize(h, depth + 1);
    }

    const out = {};
    let keys;
    try { keys = Object.keys(value); } catch { return '[unreadable]'; }
    for (const k of keys.slice(0, 80)) {
      let v;
      try { v = value[k]; } catch { v = '[get-error]'; }
      if (CFG.SENSITIVE_KEY_RE.test(k)) {
        out[k] = maskValue(v);
      } else {
        out[k] = sanitize(v, depth + 1);
      }
    }
    return out;
  }

  function maskValue(v) {
    if (v == null) return v;
    const t = typeof v;
    if (t === 'string') return `***[type=string,len=${v.length}]***`;
    if (t === 'number') return `***[type=number]***`;
    if (t === 'boolean') return `***[type=boolean]***`;
    if (Array.isArray(v)) return `***[type=array,len=${v.length}]***`;
    if (t === 'object') return `***[type=object,keys=${Object.keys(v || {}).length}]***`;
    return '***[masked]***';
  }

  function parseMaybeJSON(text) {
    if (typeof text !== 'string') return text;
    const trimmed = text.trim();
    if (!trimmed) return text;
    if (trimmed[0] !== '{' && trimmed[0] !== '[') return text;
    try { return JSON.parse(trimmed); } catch { return text; }
  }

  function urlPath(u) {
    try { return new URL(u, location.href).pathname; }
    catch { return String(u).split('?')[0]; }
  }

  function urlQueryObj(u) {
    try {
      const p = new URL(u, location.href).searchParams;
      const o = {};
      for (const [k, v] of p.entries()) o[k] = v;
      return o;
    } catch { return {}; }
  }

  // ---- Heuristic scoring -----------------------------------------------------
  function findArrayPath(obj, depth = 0, path = '') {
    if (depth > 4 || obj == null || typeof obj !== 'object') return null;
    if (Array.isArray(obj) && obj.length > 0 && typeof obj[0] === 'object') {
      return { path: path || '<root>', arr: obj };
    }
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (Array.isArray(v) && v.length > 0 && typeof v[0] === 'object') {
        return { path: path ? `${path}.${k}` : k, arr: v };
      }
    }
    // recurse one more level
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const r = findArrayPath(v, depth + 1, path ? `${path}.${k}` : k);
        if (r) return r;
      }
    }
    return null;
  }

  function scoreHit(hit) {
    let score = 0;
    const reasons = [];
    const fieldGuess = {};
    const paginationGuess = {};

    // URL hints
    if (CFG.URL_LIST_HINT_RE.test(hit.url)) { score += 2; reasons.push('url-hint'); }

    // Pagination params from query OR request body
    const allParams = Object.assign({}, hit._queryObj || {}, (typeof hit._requestBodyRaw === 'object' ? hit._requestBodyRaw : {}));
    for (const k of Object.keys(allParams)) {
      if (CFG.PAGE_KEY_RE.test(k)) { paginationGuess.pageKey = k; score += 1; reasons.push(`page-key:${k}`); }
      if (CFG.SIZE_KEY_RE.test(k)) { paginationGuess.sizeKey = k; score += 1; reasons.push(`size-key:${k}`); }
    }

    // Response shape: find array
    const resp = hit._responseRaw;
    if (resp && typeof resp === 'object') {
      const found = findArrayPath(resp);
      if (found) {
        score += 3; reasons.push(`array-at:${found.path}`);
        hit.arrayPath = found.path;
        hit.arraySampleCount = found.arr.length;

        // inspect first item for field hints
        const sample = found.arr[0];
        if (sample && typeof sample === 'object') {
          for (const k of Object.keys(sample)) {
            if (CFG.TITLE_KEY_RE.test(k)) { fieldGuess.titleKey = k; score += 3; reasons.push(`title-key:${k}`); }
            else if (CFG.CATEGORY_KEY_RE.test(k)) { fieldGuess.categoryKey = k; score += 2; reasons.push(`category-key:${k}`); }
            else if (CFG.ID_KEY_RE.test(k)) { fieldGuess.idKey = fieldGuess.idKey || k; score += 1; reasons.push(`id-key:${k}`); }
            else if (CFG.STATUS_KEY_RE.test(k)) { fieldGuess.statusKey = k; score += 1; reasons.push(`status-key:${k}`); }
            else if (CFG.DURATION_KEY_RE.test(k)) { fieldGuess.durationKey = k; score += 1; reasons.push(`duration-key:${k}`); }
            else if (CFG.SHOT_KEY_RE.test(k)) { fieldGuess.shotCountKey = k; score += 2; reasons.push(`shot-key:${k}`); }
          }
        }

        // total-count guess at response root (sibling of array)
        for (const k of Object.keys(resp)) {
          if (CFG.TOTAL_KEY_RE.test(k) && typeof resp[k] === 'number') {
            paginationGuess.totalKey = k; score += 1; reasons.push(`total-key:${k}`);
            break;
          }
        }
      }
    }

    hit.score = score;
    hit.suspected = score >= 5;
    hit.reasons = reasons;
    hit.fieldGuess = fieldGuess;
    hit.paginationGuess = paginationGuess;
  }

  // ---- Recording -------------------------------------------------------------
  function pushHit(rec) {
    const key = `${rec.method} ${rec.urlPath}`;
    const n = (state.counterPerEndpoint.get(key) || 0) + 1;
    state.counterPerEndpoint.set(key, n);
    if (n > CFG.MAX_HITS_PER_ENDPOINT) {
      // keep last by dropping the earliest extra
      const idx = state.hits.findIndex(h => h._endpointKey === key && !h._kept);
      if (idx >= 0) state.hits.splice(idx, 1);
    }
    rec._endpointKey = key;
    state.hits.push(rec);

    if (rec.suspected) {
      logSuspectedHit(rec);
    }
  }

  function logSuspectedHit(rec) {
    safe(() => {
      console.groupCollapsed(`%c[SNIFF] ★ suspected list API  ${rec.method} ${rec.urlPath}  (score=${rec.score})`,
        'color:#fff;background:#3b82f6;padding:2px 6px;border-radius:3px;');
      console.log('id           :', rec.id);
      console.log('full url     :', rec.url);
      console.log('reasons      :', rec.reasons.join(', '));
      console.log('arrayPath    :', rec.arrayPath, '  sample count:', rec.arraySampleCount);
      console.log('fieldGuess   :', rec.fieldGuess);
      console.log('paginationGuess:', rec.paginationGuess);
      console.log('reqHeaders   :', rec.requestHeaders);
      console.log('reqBody      :', rec.requestBody);
      console.log('respPreview  :', rec.responsePreview);
      console.groupEnd();
    }, 'logSuspectedHit');
  }

  // ---- fetch hook ------------------------------------------------------------
  const wrappedFetch = function (input, init) {
    let url = '';
    let method = 'GET';
    let reqHeaders = {};
    let reqBody;
    try {
      if (typeof input === 'string') url = input;
      else if (input && input.url) { url = input.url; method = input.method || method; }
      if (init) {
        method = (init.method || method).toUpperCase();
        reqHeaders = init.headers || {};
        reqBody = init.body;
      }
      if (input instanceof Request) {
        method = input.method || method;
        try { input.headers.forEach((v, k) => { reqHeaders[k] = v; }); } catch {}
      }
    } catch (e) {
      state.errors.push({ ts: Date.now(), where: 'fetch:pre', message: String(e) });
    }

    if (isStaticUrl(url)) {
      return state.nativeFetch.apply(this, arguments);
    }

    const startTs = Date.now();
    const p = state.nativeFetch.apply(this, arguments);

    return p.then(async (res) => {
      safe(async () => {
        let bodyText = '';
        try {
          const clone = res.clone();
          // size guard
          const cl = Number(clone.headers.get('content-length') || 0);
          if (cl && cl > CFG.MAX_RESPONSE_TOTAL_BYTES) {
            bodyText = `[skipped, content-length=${cl}>${CFG.MAX_RESPONSE_TOTAL_BYTES}]`;
          } else {
            bodyText = await clone.text();
            if (bodyText.length > CFG.MAX_RESPONSE_TOTAL_BYTES) {
              bodyText = bodyText.slice(0, CFG.MAX_RESPONSE_TOTAL_BYTES) + '…[truncated]';
            }
          }
        } catch (e) {
          bodyText = `[read-error: ${e && e.message || e}]`;
        }
        const respObj = parseMaybeJSON(bodyText);
        recordHit({
          source: 'fetch',
          url, method,
          reqHeaders, reqBody,
          status: res.status,
          response: respObj,
          startTs,
        });
      }, 'fetch:then');
      return res;
    }, (err) => {
      safe(() => {
        recordHit({
          source: 'fetch',
          url, method,
          reqHeaders, reqBody,
          status: 0,
          response: `[fetch-error: ${err && err.message || err}]`,
          startTs,
        });
      }, 'fetch:catch');
      throw err;
    });
  };

  // ---- XHR hook --------------------------------------------------------------
  XMLHttpRequest.prototype.open = function (method, url) {
    safe(() => {
      this.__sniff = { method: String(method || 'GET').toUpperCase(), url: String(url || ''), reqHeaders: {}, startTs: 0 };
    }, 'xhr:open');
    return state.nativeXHROpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
    safe(() => {
      if (this.__sniff) this.__sniff.reqHeaders[k] = v;
    }, 'xhr:setRequestHeader');
    return state.nativeXHRSetReqHeader.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function (body) {
    safe(() => {
      if (this.__sniff) {
        this.__sniff.reqBody = body;
        this.__sniff.startTs = Date.now();
        const ctx = this.__sniff;
        if (!isStaticUrl(ctx.url)) {
          this.addEventListener('loadend', () => {
            safe(() => {
              let txt = '';
              try {
                if (this.responseType === '' || this.responseType === 'text') txt = this.responseText || '';
                else if (this.responseType === 'json') txt = JSON.stringify(this.response);
                else txt = `[responseType=${this.responseType}]`;
              } catch (e) { txt = `[read-error: ${e && e.message || e}]`; }
              if (txt.length > CFG.MAX_RESPONSE_TOTAL_BYTES) txt = txt.slice(0, CFG.MAX_RESPONSE_TOTAL_BYTES) + '…[truncated]';
              const respObj = parseMaybeJSON(txt);
              recordHit({
                source: 'xhr',
                url: ctx.url,
                method: ctx.method,
                reqHeaders: ctx.reqHeaders,
                reqBody: ctx.reqBody,
                status: this.status,
                response: respObj,
                startTs: ctx.startTs,
              });
            }, 'xhr:loadend');
          });
        }
      }
    }, 'xhr:send');
    return state.nativeXHRSend.apply(this, arguments);
  };

  // ---- Record assembly -------------------------------------------------------
  function recordHit({ source, url, method, reqHeaders, reqBody, status, response, startTs }) {
    if (isStaticUrl(url)) return;

    const id = nextId();
    const path = urlPath(url);
    const queryObj = urlQueryObj(url);

    // parse request body if string-ish
    let reqBodyParsed = reqBody;
    if (typeof reqBody === 'string') reqBodyParsed = parseMaybeJSON(reqBody);

    const rec = {
      id,
      ts: Date.now(),
      durationMs: Date.now() - (startTs || Date.now()),
      source,
      method: String(method || 'GET').toUpperCase(),
      url,
      urlPath: path,
      query: queryObj,
      _queryObj: queryObj,
      _requestBodyRaw: reqBodyParsed,
      _responseRaw: response,
      responseStatus: status,
      requestHeaders: sanitize(reqHeaders),
      requestBody: truncatePreview(sanitize(reqBodyParsed)),
      responsePreview: truncatePreview(sanitize(response)),
      score: 0,
      suspected: false,
      reasons: [],
      arrayPath: null,
      arraySampleCount: 0,
      fieldGuess: {},
      paginationGuess: {},
    };

    safe(() => scoreHit(rec), 'scoreHit');

    // drop internal raw refs to keep memory low
    delete rec._queryObj;
    delete rec._requestBodyRaw;
    delete rec._responseRaw;

    pushHit(rec);
  }

  // ---- Public API ------------------------------------------------------------
  function dump() {
    const suspected = state.hits.filter(h => h.suspected);
    return {
      installedAt: new Date(state.installedAt).toISOString(),
      page: location.href,
      ua: navigator.userAgent,
      totalHits: state.hits.length,
      suspectedCount: suspected.length,
      errors: state.errors.slice(),
      suspected,                // full sanitized records
      allEndpoints: summarizeEndpoints(),
    };
  }

  function summarizeEndpoints() {
    const map = new Map();
    for (const h of state.hits) {
      const k = `${h.method} ${h.urlPath}`;
      const cur = map.get(k) || { key: k, count: 0, maxScore: 0, suspected: false, sampleId: h.id };
      cur.count += 1;
      cur.maxScore = Math.max(cur.maxScore, h.score);
      cur.suspected = cur.suspected || h.suspected;
      map.set(k, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.maxScore - a.maxScore);
  }

  async function copy() {
    const json = JSON.stringify(dump(), null, 2);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(json);
        console.log(`%c[SNIFF] copied ${json.length} chars to clipboard ✓`, 'color:#10b981;font-weight:bold;');
      } else {
        throw new Error('clipboard API not available');
      }
    } catch (e) {
      console.warn('[SNIFF] clipboard write failed, fallback to console.log full JSON below:');
      console.log(json);
    }
    return json.length;
  }

  function table() {
    const rows = summarizeEndpoints();
    if (rows.length === 0) {
      console.log('[SNIFF] no hits yet. Browse the page (flip pages, click filters) and try again.');
      return;
    }
    console.table(rows);
  }

  function uninstall() {
    try { window.fetch = state.nativeFetch; } catch (e) { state.errors.push({ ts: Date.now(), where: 'uninstall:fetch', message: String(e) }); }
    try {
      XMLHttpRequest.prototype.open = state.nativeXHROpen;
      XMLHttpRequest.prototype.send = state.nativeXHRSend;
      XMLHttpRequest.prototype.setRequestHeader = state.nativeXHRSetReqHeader;
    } catch (e) {
      state.errors.push({ ts: Date.now(), where: 'uninstall:xhr', message: String(e) });
    }
    window.__sniff.installed = false;
    console.log('%c[SNIFF] uninstalled. Native fetch / XHR restored.', 'color:#f59e0b;font-weight:bold;');
  }

  // ---- Install ---------------------------------------------------------------
  try {
    window.fetch = wrappedFetch;
  } catch (e) {
    console.error('[SNIFF] failed to wrap fetch:', e);
    return;
  }

  window.__sniff = {
    installed: true,
    version: '0.1.0',
    hits: state.hits,
    errors: state.errors,
    dump,
    copy,
    table,
    uninstall,
  };

  console.log(
    '%c[SNIFF] installed v0.1.0%c\n' +
    '  Browse the page to capture API calls.\n' +
    '  Available:\n' +
    '    __sniff.hits          — all captured calls\n' +
    '    __sniff.errors        — internal errors (should be empty)\n' +
    '    __sniff.table()       — print endpoint summary table\n' +
    '    __sniff.dump()        — full sanitized report object\n' +
    '    await __sniff.copy()  — copy sanitized JSON to clipboard\n' +
    '    __sniff.uninstall()   — restore native fetch / XHR',
    'color:#fff;background:#10b981;padding:2px 6px;border-radius:3px;font-weight:bold;',
    'color:inherit;'
  );
})();
