/* =============================================================================
 *  Movie Annotation Booster — 诊断脚本
 *  在当前页面 F12 Console 粘贴执行，输出诊断报告
 * ============================================================================= */

(async function diagnose() {
  'use strict';
  const TAG = '[DIAG]';

  const report = {};

  // 1. 页面基础信息
  report.url = location.href;
  report.title = document.title;
  console.log(`${TAG} 页面: ${report.url}`);

  // 2. 查找页面上的 tab/筛选按钮
  const all = Array.from(document.querySelectorAll('button,a,div,span,li'));
  const visibleTexts = all
    .filter(el => el.offsetParent !== null && el.children.length < 3)
    .map(el => (el.textContent || '').trim())
    .filter(t => t.length >= 1 && t.length <= 10);
  const uniqueTexts = [...new Set(visibleTexts)];
  report.visibleShortTexts = uniqueTexts;
  console.log(`${TAG} 可见短文本元素 (可能是 tab/category):`, uniqueTexts);

  // 3. 查找包含"全部"的元素
  const quanbuEls = all.filter(el => (el.textContent || '').trim() === '全部' && el.offsetParent !== null);
  report.quanbuFound = quanbuEls.length;
  console.log(`${TAG} "全部" 元素: ${quanbuEls.length} 个`, quanbuEls.map(el => el.tagName + '.' + el.className));

  // 4. 搜索页面全局状态中的电影数据
  const searchKeys = ['films', 'movies', 'movieList', 'filmList', 'catalog'];
  report.globalState = {};
  for (const key of searchKeys) {
    if (window[key] && Array.isArray(window[key])) {
      report.globalState[key] = window[key].length;
      console.log(`${TAG} window.${key}: ${window[key].length} 条`);
    }
  }

  // 5. 搜索 Vue/Pinia 状态
  try {
    const vueApp = document.querySelector('#app')?.__vue_app__;
    if (vueApp) {
      report.hasVueApp = true;
      console.log(`${TAG} 检测到 Vue 应用`);
    }
  } catch {}

  // 6. 搜索 sessionStorage / localStorage 中的 token
  const storageKeys = ['token', 'auth', 'authToken', 'X-Auth-Code'];
  report.storage = {};
  for (const key of storageKeys) {
    const val = sessionStorage.getItem(key) || localStorage.getItem(key);
    if (val) {
      report.storage[key] = val.substring(0, 30) + '...';
      console.log(`${TAG} ${key}: ${val.substring(0, 30)}...`);
    }
  }

  // 7. 尝试拦截下一个 /api/films 请求，只抓 header
  console.log(`${TAG} 开始监听 /api/films 请求（只抓 header，不干扰页面）...`);
  const capturedHeaders = {};
  let headerCaptureDone = false;

  const nativeFetch = window.fetch;
  window.fetch = function(input, init) {
    const u = typeof input === 'string' ? input : (input?.url || '');
    if (String(u).includes('/api/films') && !headerCaptureDone) {
      try {
        if (init?.headers) {
          if (init.headers instanceof Headers) init.headers.forEach((v,k) => { capturedHeaders[k] = v; });
          else Object.assign(capturedHeaders, init.headers);
        }
        if (input instanceof Request) {
          try { input.headers.forEach((v,k) => { capturedHeaders[k] = v; }); } catch {}
          // 读取 body
          try {
            const clone = input.clone();
            clone.text().then(t => {
              try {
                const body = JSON.parse(t);
                report.capturedBody = body;
                console.log(`${TAG} 捕获请求体:`, body);
              } catch {}
            });
          } catch {}
        }
        if (init?.body && typeof init.body === 'string') {
          try { report.capturedBody = JSON.parse(init.body); } catch {}
        }
        headerCaptureDone = true;
      } catch {}
    }
    return nativeFetch.apply(this, arguments);
  };

  // 8. 尝试点击"全部"触发请求
  if (quanbuEls.length > 0) {
    console.log(`${TAG} 点击"全部"触发请求...`);
    for (const el of quanbuEls) {
      try { el.click(); } catch {}
    }
    await new Promise(r => setTimeout(r, 2000));
  }

  // 恢复 fetch
  try { window.fetch = nativeFetch; } catch {}

  report.capturedHeaders = Object.keys(capturedHeaders);
  console.log(`${TAG} 捕获到的 header keys:`, report.capturedHeaders);

  // 9. 如果有 header，尝试直接发 POST 请求
  if (capturedHeaders['authorization'] || capturedHeaders['Authorization']) {
    console.log(`${TAG} 用捕获的 header 发 POST {"action":"list"} ...`);
    try {
      const res = await fetch('/movie-annotation/api/films?_t=' + Date.now(), {
        method: 'POST',
        credentials: 'include',
        headers: { ...capturedHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list' }),
      });
      const json = await res.json();
      console.log(`${TAG} POST 响应 status: ${res.status}`);
      console.log(`${TAG} 响应 keys:`, Object.keys(json));
      if (json.data) console.log(`${TAG} data.length: ${json.data.length}`);
      if (json.total !== undefined) console.log(`${TAG} total: ${json.total}`);
      report.directPost = {
        status: res.status,
        dataLength: json.data?.length,
        total: json.total,
        code: json.code,
        msg: json.msg,
        responseKeys: Object.keys(json),
        firstItem: json.data?.[0] ? JSON.stringify(json.data[0]).substring(0, 200) : null,
      };
    } catch (e) {
      console.log(`${TAG} 直接 POST 失败:`, e.message);
      report.directPostError = e.message;
    }
  } else {
    console.log(`${TAG} ❌ 未捕获到 auth header — 页面没有发起 /api/films 请求`);
    // 兜底: 尝试不带 token
    try {
      console.log(`${TAG} 兜底: 不带 auth header 尝试 POST...`);
      const res = await fetch('/movie-annotation/api/films?_t=' + Date.now(), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list' }),
      });
      const json = await res.json();
      report.fallbackPost = { status: res.status, code: json.code, msg: json.msg };
      console.log(`${TAG} 兜底响应:`, report.fallbackPost);
    } catch (e) {
      report.fallbackPostError = e.message;
    }
  }

  // 10. 输出完整报告
  console.log('%c========== 诊断报告 ==========', 'font-weight:bold;font-size:14px;');
  console.log(JSON.stringify(report, null, 2));

  // 复制到剪贴板
  try {
    await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    console.log('%c✅ 诊断报告已复制到剪贴板，请贴给我', 'color:#10b981;font-weight:bold;');
  } catch {
    console.log('%c⚠️ 无法复制，请手动复制上方 JSON 报告', 'color:#f59e0b');
  }
})();
