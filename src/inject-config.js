/**
 * 網站配置
 *
 * paths[].url 匹配規則:
 * - "example.com/page"      精確匹配 hostname + path
 * - "example.com/blog*"     前綴匹配，結尾 * 匹配 /blog、/blog/post-1 等
 * - "example.com/"          精確匹配 hostname 且僅限根路徑 "/"，不匹配其他子路徑
 * - "example.com"           僅匹配 hostname，不限制路徑（比對所有路徑）
 * - "*.example.com/*"       萬用字元主機，匹配所有子網域的所有路徑
 * - "*.example.com/admin*"  萬用字元主機 + 前綴路徑匹配
 *
 * 最外層 key 為識別名稱，僅作為 toggleKey 預設值，不參與 URL 比對。
 * toggleKey: 多個 entry 共用同一開關時設定相同值（預設使用 key）
 *
 * info.title:       toggleInject 顯示的功能名稱
 * info.description: toggleInject 顯示的說明文字
 * info.group:       toggleInject 分組標籤，無值時不分組
 * info.quickLink:   toggleInject 顯示的連結，無值時不顯示連結
 * info.favicon:     toggleInject 顯示的圖示，無值時 fallback 抓 primaryHost 的 favicon.ico
 *
 * paths[].features: 識別到以下字串就啟用對應行為，為陣列，沒有可以不寫
 * - "spa":    content.js 會針對該路徑掛 SPA URL 變化監聽
 * - "jquery": 該路徑額外注入 jQuery（提供 window.$ / window.jQuery），
 *             僅限確認過該網站沒有自己的 $ 衝突時才開啟
 *
 * paths[].init(send):      注入腳本載入後，content.js 呼叫此 function 取得初始資料再送 INIT
 * paths[].onMessage[type]: inject 腳本送來特定 type 時，由此處理（取代 content.js 的寫死邏輯）
 */
const inject_sites = {
  "line-today": {
    "info": {
      "title": "LINE Today 留言快速載入",
      "description": "文章頁留言快速載入，繞過原生每次 5 則的捲動限制，並可切換 最新/熱門；左側面板可批次讀取文章、留言並匯出 JSON / Markdown",
      "group": "瀏覽輔助",
      "quickLink": "https://today.line.me/tw/v3/tab"
    },
    "paths": [
      {
        // 全站注入：article.js 自行依 DOM 判斷是否為文章頁；index.js 批次面板於所有頁面顯示
        "url": "today.line.me",
        "features": ["spa"],
        "inject": {
          "css": ["src/inject/today.line.me/tw/v3/all.css"],
          "js": ["src/inject/today.line.me/tw/v3/article.js", "src/inject/today.line.me/tw/v3/index.js"]
        }
      }
    ]
  },
  "591": {
    "info": {
      "title": "591 房屋網",
      "description": "591 租屋網 / 買屋網表格化",
      "group": "瀏覽輔助",
      "quickLink": "https://rent.591.com.tw/list"
    },
    "paths": [
      {
        "url": "rent.591.com.tw/list",
        "features": ["spa", "jquery"],
        "inject": {
          "css": ["src/inject/591.com.tw/list.css"],
          "js": ["src/inject/591.com.tw/list.js", "src/inject/591.com.tw/rent.js"]
        }
      },
      {
        "url": "sale.591.com.tw/",
        "features": ["spa", "jquery"],
        "inject": {
          "css": ["src/inject/591.com.tw/list.css"],
          "js": ["src/inject/591.com.tw/list.js", "src/inject/591.com.tw/sale.js"]
        }
      }
    ]
  },
  "facebook": {
    "info": {
      "title": "Facebook 圖片 / 影片下載",
      "description": "左下角加上下載按鈕：影片頁優先下載影音合一 MP4（找不到時改下載 DASH 分軌，需 ffmpeg 合併），相片頁下載圖片；偵測不到時按鈕停用",
      "group": "媒體下載",
      "quickLink": "https://www.facebook.com/watch"
    },
    "paths": [
      {
        // 全站注入：按鈕自行輪詢網址 / DOM 判斷有無圖片或影片，SPA 換頁不需重新注入
        "url": "*.facebook.com",
        "inject": {
          "css": ["src/inject/facebook.com/video-download.css"],
          "js": ["src/inject/facebook.com/video-download.js"]
        },
        // inject 腳本無法呼叫 chrome.runtime，由此轉送 background.js 後把結果回傳
        "onMessage": {
          "FB_FIND": (data) => _relayToBackground('facebook_findVideo', data),
          "FB_DOWNLOAD": (data) => _relayToBackground('facebook_download', data),
        }
      }
    ]
  },
  "instagram": {
    "info": {
      "title": "Instagram 圖片 / 影片下載",
      "description": "右下角加上下載按鈕：下載畫面中央貼文的圖片或影片，多張時下載目前滑到的那一張；不支援限時動態",
      "group": "媒體下載",
      // 網站的 /favicon.ico 會回傳 HTML，改用頁面宣告的圖示網址（Threads 同）
      "favicon": "https://static.cdninstagram.com/rsrc.php/yr/r/rzWiSjZRxk5.webp",
      "quickLink": "https://www.instagram.com/"
    },
    "paths": [_mediaDownloadPath("*.instagram.com")]
  },
  "threads": {
    "info": {
      "title": "Threads 圖片 / 影片下載",
      "description": "右下角加上下載按鈕：下載畫面中央貼文的圖片或影片，多張時下載目前滑到的那一張",
      "group": "媒體下載",
      "favicon": "https://static.cdninstagram.com/rsrc.php/yn/r/fFvbm7ecCaM.webp",
      "quickLink": "https://www.threads.com/"
    },
    "paths": [_mediaDownloadPath("*.threads.com"), _mediaDownloadPath("*.threads.net")]
  }
}

// Instagram、Threads 共用同一支下載腳本；全站注入，按鈕自行輪詢判斷，SPA 換頁不需重新注入
function _mediaDownloadPath(url) {
  return {
    "url": url,
    "onMessage": {
      "MEDIA_DOWNLOAD": (data) => _relayToBackground('media_download', data),
    },
    "inject": {
      "css": ["src/inject/_media-download/media-download.css"],
      "js": ["src/inject/_media-download/media-download.js"]
    }
  };
}

// inject 腳本無法呼叫 chrome.runtime，由此轉送 background，再把結果以 RESULT 回傳
// reqId 由 inject 腳本產生，原樣帶回讓它對應是哪一次請求
function _relayToBackground(type, { reqId, ...data }) {
  chrome.runtime.sendMessage({ from: 'content.js', to: 'background.js', type, data }, (response) => {
    window.postMessage({ from: 'content.js', to: location.hostname, type: 'RESULT', data: { reqId, result: response?.data } }, location.origin);
  });
}

var SITE_CONFIGS = inject_sites;
