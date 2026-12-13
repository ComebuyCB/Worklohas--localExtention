/*=== 背景腳本：popup 開關清單抓取 favicon、Facebook 影片下載 ===*/

async function blobToDataUrl(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const base64 = btoa(binary);
  return `data:${blob.type || 'image/x-icon'};base64,${base64}`;
}

async function fetchFaviconAsDataUrl(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  return blobToDataUrl(blob);
}

// ── Facebook 影片下載 ─────────────────────────────────────
const FB_MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const FB_KEYS = ['hd_src', 'playable_url_quality_hd', 'browser_native_hd_url', 'sd_src', 'playable_url', 'browser_native_sd_url'];
const FB_UA_RULE_ID = 1;

// 只改「擴充自己發出」的請求的 User-Agent（tabId -1），不影響正在看的 FB 分頁
async function fbMobileUA(on) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [FB_UA_RULE_ID],
    addRules: on ? [{
      id: FB_UA_RULE_ID, priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'user-agent', operation: 'set', value: FB_MOBILE_UA }] },
      condition: { urlFilter: '||facebook.com/', tabIds: [-1], resourceTypes: ['xmlhttprequest', 'other'] }
    }] : []
  });
}

function fbEfgTag(url) {
  try {
    const s = new URL(url).searchParams.get('efg').replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(s + '='.repeat((4 - s.length % 4) % 4))).vencode_tag || '';
  } catch { return ''; }
}

// 從 HTML 找「影音合一」的 MP4，排除 DASH 分軌
function fbExtract(html, id) {
  html = html.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const idPos = [...html.matchAll(new RegExp(id, 'g'))].map(m => m.index);
  const out = [];
  const add = (url, key, index) => {
    const tag = fbEfgTag(url);
    if (!/\.mp4/.test(url) || /bytestart/.test(url) || /^dash/i.test(tag)) return;
    const r = FB_KEYS.indexOf(key);
    out.push({ url, key, tag, index, rank: r >= 0 ? r : (/hd|720|1080/i.test(tag) ? 10 : 11) });
  };
  for (const m of html.matchAll(/"([a-z_]+)":"(https:\\?\/\\?\/[^"]+)"/g)) {
    try { add(JSON.parse(`"${m[2]}"`), m[1], m.index); } catch { }
  }
  for (const m of html.matchAll(/video_redirect\/\?src=([^"&]+)/g)) {
    try { add(decodeURIComponent(m[1]), 'video_redirect', m.index); } catch { }
  }
  const near = out.filter(c => idPos.some(p => Math.abs(p - c.index) < 50000)); // 排除推薦影片
  return (near.length ? near : out).sort((a, b) => a.rank - b.rank);
}

async function fbFindVideo(id) {
  const watch = encodeURIComponent(`https://www.facebook.com/watch/?v=${id}`);
  const sources = [
    [`https://www.facebook.com/plugins/video.php?href=${watch}&show_text=0`, false],
    [`https://m.facebook.com/watch/?v=${id}`, true],
    [`https://m.facebook.com/reel/${id}`, true],
    [`https://www.facebook.com/reel/${id}`, true],
  ];
  const log = [];
  try {
    for (const [src, mobile] of sources) {
      try {
        await fbMobileUA(mobile);
        const res = await fetch(src, { credentials: 'include' });
        const hits = fbExtract(await res.text(), id);
        log.push(`${src} → HTTP ${res.status}，${hits.length ? hits.map(h => h.key).join(', ') : '無'}`);
        if (hits.length) return { ...hits[0], src, log };
      } catch (e) { log.push(`${src} → 失敗 ${e.message}`); }
    }
  } finally { await fbMobileUA(false); }
  return { log };
}

// ── 訊息監聽 ──────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message.from || message.to !== 'background.js' || !message.type) { return true; }

  (async () => {
    if (message.type === 'getFavicon') {
      try {
        const dataUrl = await fetchFaviconAsDataUrl(message.data.url);
        sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data: { dataUrl } });
      } catch (_) {
        sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data: { dataUrl: null } });
      }
      return;
    }

    if (message.type === 'fbFind') {
      sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data: await fbFindVideo(message.data.id) });
      return;
    }

    if (message.type === 'download') {
      try {
        await Promise.all(message.data.items.map(i => chrome.downloads.download({ url: i.url, filename: i.name })));
        sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data: { status: 'ok' } });
      } catch (e) {
        sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data: { status: 'error', error: String(e) } });
      }
      return;
    }

    sendResponse({ from: 'background.js', to: message.from, type: 'RESPONSE', data: { status: 'error', error: `未知的訊息類型：${message.type}` } });
  })();

  return true;
});
