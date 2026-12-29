/*=== Instagram / Threads 圖片、影片下載按鈕 ===*/
// 注入腳本跑在頁面環境，無法直接呼叫 chrome.runtime；
// 透過 postMessage → content.js（inject-config.js 的 onMessage）→ background/media.js 轉送，結果以 RESULT 回傳

wlOnce('_media-download', () => {
  const LABEL = '圖片/影片'
  const ICON_PATHS = ['M12 4v11M7 10.5l5 5 5-5', 'M4.5 17.5v1.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-1.5'] // 下載圖示，與 Facebook 按鈕相同
  const MIN_SIZE = 150 // 小於此尺寸（px）的是頭像、圖示，不列入
  const IS_INSTAGRAM = /(^|\.)instagram\.com$/.test(location.hostname)

  class MediaDownloader {
    constructor() {
      this.pending = new Map()
      this.reqSeq = 0
      this.isBusy = false
      this.resetTimer = null

      this.btn = document.createElement('button')
      this.btn.id = 'wl-mediaDl-btn'
      this.btn.type = 'button'
      this.label = document.createElement('span')
      this.label.textContent = LABEL
      this.btn.append(this._createIcon(), this.label)

      this.frame = document.createElement('div')
      this.frame.id = 'wl-mediaDl-frame'
      this.frame.hidden = true

      this.init()
    }

    init() {
      document.body.append(this.btn, this.frame)
      this.bindEvents()
      this.detect()
    }

    bindEvents() {
      wlMessage({
        RESULT: event => {
          const { reqId, result } = event.data.data || {}
          this.pending.get(reqId)?.(result)
          this.pending.delete(reqId)
        },
      })
      this.btn.addEventListener('click', () => this.download())
      this.btn.addEventListener('mouseenter', () => this._showFrame())
      this.btn.addEventListener('mouseleave', () => { this.frame.hidden = true })
      // 網站為 SPA，換頁、捲動、滑到下一張都靠輪詢更新
      setInterval(() => this.detect(), 1000)
    }

    detect() {
      if (this.isBusy) return
      const media = this._findCurrent()
      this.btn.disabled = !media
      this.btn.title = !media ? '畫面上偵測不到圖片或影片' : media.el.tagName === 'VIDEO' ? '下載框起來的影片' : '下載框起來的圖片'
      if (!this.frame.hidden) this._showFrame()
    }

    async download() {
      const media = this._findCurrent()
      if (!media) return this.detect()

      const url = media.el.tagName === 'VIDEO' ? this._getVideoUrl(media.el) : this._getImageUrl(media.el)
      if (!url) return this._finish('找不到影片網址')

      this._setStatus('下載中…', true)
      const result = await this._request('MEDIA_DOWNLOAD', { url, name: this._getFileName(media.el, url) })
      if (result?.status !== 'success') console.warn(`[WL] 下載失敗：${result?.error || '沒有回應'}`)
      this._finish(result?.status === 'success' ? '已開始下載 ✓' : '下載失敗')
    }

    // ── 找出目前看的圖片 / 影片 ──────────────────────────
    // 先找最靠近畫面中央的貼文，貼文有多張時再取目前滑到的那一張
    _findCurrent() {
      if (IS_INSTAGRAM && location.pathname.startsWith('/stories/')) return null

      const groups = new Map() // 輪播容器（單張時為元素本身）→ 該組看得到的圖片 / 影片
      for (const el of document.querySelectorAll('img, video')) {
        if (!this._isPostMedia(el)) continue
        const rect = this._getVisibleRect(el)
        if (!rect || this._isCovered(el, rect)) continue
        const scroller = this._getScroller(el)
        const key = scroller || el
        if (!groups.has(key)) groups.set(key, { scroller, items: [] })
        groups.get(key).items.push({ el, rect })
      }

      const centerX = innerWidth / 2
      const centerY = innerHeight / 2
      const distance = (value, start, end) => Math.max(start - value, 0, value - end)
      const area = ({ rect }) => (rect.right - rect.left) * (rect.bottom - rect.top)
      const isVideo = ({ el }) => el.tagName === 'VIDEO'
      const resolution = ({ el }) => el.naturalWidth || 0

      const ranked = [...groups.values()].map(({ scroller, items }) => {
        // 輪播捲到幾成，就取可視範圍內同比例的位置：一次露出好幾張時（Threads），從第一張到最後一張都選得到
        let x = centerX
        if (scroller) {
          const box = scroller.getBoundingClientRect()
          x = box.left + scroller.clientWidth * scroller.scrollLeft / (scroller.scrollWidth - scroller.clientWidth)
        }
        // 影片底下常墊一張同位置的封面圖，距離相同時以影片優先；同位置疊兩張圖時取解析度高的
        const [current] = items.sort((a, b) => distance(x, a.rect.left, a.rect.right) - distance(x, b.rect.left, b.rect.right) || isVideo(b) - isVideo(a) || area(b) - area(a) || resolution(b) - resolution(a))
        return { ...current, offset: distance(centerY, current.rect.top, current.rect.bottom), offsetX: distance(centerX, current.rect.left, current.rect.right) }
      })
      return ranked.sort((a, b) => a.offset - b.offset || a.offsetX - b.offsetX || isVideo(b) - isVideo(a) || area(b) - area(a) || resolution(b) - resolution(a))[0] || null
    }

    _isPostMedia(el) {
      const { width, height } = el.getBoundingClientRect()
      if (width < MIN_SIZE || height < MIN_SIZE) return false
      // Instagram 個人頁、探索頁的縮圖是連往貼文的連結，不是完整圖片；header 內的是個人頁大頭貼
      if (IS_INSTAGRAM && el.closest('a[href*="/p/"], a[href*="/reel/"], header')) return false
      const src = el.currentSrc || el.src
      if (el.tagName === 'VIDEO') return !!src
      // external 開頭的主機是外部連結的預覽圖
      return /^https:\/\/(?!external)[^/]+\.(fbcdn\.net|cdninstagram\.com)\//.test(src)
    }

    // 扣掉被外層裁切與超出視窗的部分，完全看不到時回傳 null
    _getVisibleRect(el) {
      const box = el.getBoundingClientRect()
      const rect = { left: Math.max(box.left, 0), top: Math.max(box.top, 0), right: Math.min(box.right, innerWidth), bottom: Math.min(box.bottom, innerHeight) }
      for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        const { overflowX, overflowY, position } = getComputedStyle(parent)
        const clip = parent.getBoundingClientRect()
        if (overflowX !== 'visible') {
          rect.left = Math.max(rect.left, clip.left)
          rect.right = Math.min(rect.right, clip.right)
        }
        if (overflowY !== 'visible') {
          rect.top = Math.max(rect.top, clip.top)
          rect.bottom = Math.min(rect.bottom, clip.bottom)
        }
        if (position === 'fixed') break // 固定定位以視窗為準，不受更外層裁切（Threads 放大檢視）
      }
      return rect.right - rect.left > 1 && rect.bottom - rect.top > 1 ? rect : null
    }

    // 開啟貼文視窗或放大檢視時，底下的貼文會被滿版的遮罩蓋住
    _isCovered(el, rect) {
      const stack = document.elementsFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2)
      for (const top of stack) {
        if (top.contains(el)) return false
        if (top.clientWidth >= innerWidth * 0.9 && top.clientHeight >= innerHeight * 0.9) return true
      }
      return false
    }

    // 可左右捲動的輪播容器
    _getScroller(el) {
      for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (parent.scrollWidth > parent.clientWidth + 5 && /auto|scroll/.test(getComputedStyle(parent).overflowX)) return parent
      }
      return null
    }

    // ── 取得下載網址與檔名 ────────────────────────────────
    _getImageUrl(img) {
      const candidates = (img.srcset || '').split(/,\s+/).map(item => item.trim().split(/\s+/)).filter(([url]) => url)
      const [largest] = candidates.sort((a, b) => parseFloat(b[1]) - parseFloat(a[1]))
      return largest?.[0] || img.currentSrc || img.src
    }

    // Threads 直接是 MP4 網址；Instagram 是 blob:，改從播放器的 React 資料找影音合一的 MP4
    _getVideoUrl(video) {
      const src = video.currentSrc || video.src
      if (src.startsWith('https:')) return src

      const fiberKey = Object.keys(video).find(key => key.startsWith('__reactFiber'))
      let fiber = video[fiberKey]
      // 由播放器往外層找，最先找到的就是這支影片；找太外層會拿到其他貼文的影片
      for (let level = 0; fiber && level < 40; level++, fiber = fiber.return) {
        const urls = this._findVideoUrls(fiber.memoizedProps)
        if (urls.size === 1) return [...urls][0]
        if (urls.size > 1) return null // 同一層有多支影片，無法確定是哪一支
      }
      return null
    }

    _findVideoUrls(props) {
      const urls = new Set()
      const seen = new Set()
      const walk = (value, depth) => {
        if (!value || typeof value !== 'object' || depth > 8 || seen.size > 5000 || seen.has(value) || value instanceof Node || value === window) return
        seen.add(value)
        const url = value.hdSrc || value.sdSrc || value.video_versions?.[0]?.url
        if (typeof url === 'string' && url.startsWith('https:')) {
          urls.add(url)
          return
        }
        for (const key of Object.keys(value)) {
          if (key !== '_owner') walk(value[key], depth + 1)
        }
      }
      walk(props, 0)
      return urls
    }

    _getFileName(el, url) {
      const pattern = IS_INSTAGRAM ? /\/(?:p|reel|reels)\/([\w-]+)/ : /\/post\/([\w-]+)/
      // 動態牆上的貼文從自己的連結取代碼，單篇頁面沒有時用網址
      const post = el.closest('article, [data-pressable-container]')
      const link = [...(post?.querySelectorAll('a[href]') || [])].find(a => pattern.test(a.getAttribute('href')))
      const code = (link?.getAttribute('href') || location.pathname).match(pattern)?.[1] || Date.now()
      const ext = el.tagName === 'VIDEO' ? 'mp4' : new URL(url).pathname.match(/\.(jpe?g|png|webp|gif|heic)$/i)?.[1] || 'jpg'
      return `${IS_INSTAGRAM ? 'ig' : 'threads'}_${code}.${ext}`
    }

    // 逐一建立元素，不用 innerHTML：避免網站的 Trusted Types 規則擋下
    _createIcon() {
      const create = (tag, attrs) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
        Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value))
        return el
      }
      const svg = create('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' })
      ICON_PATHS.forEach(d => svg.append(create('path', { d, stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })))
      return svg
    }

    // ── 按鈕狀態與訊息 ────────────────────────────────────
    _showFrame() {
      const media = this._findCurrent()
      this.frame.hidden = !media
      if (!media) return
      const { left, top, right, bottom } = media.rect
      Object.assign(this.frame.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` })
    }

    _setStatus(text, isBusy) {
      clearTimeout(this.resetTimer)
      this.isBusy = isBusy
      this.label.textContent = text
      this.btn.disabled = isBusy
      this.btn.classList.toggle('is_busy', isBusy)
    }

    // 顯示結果，幾秒後恢復原本的文字
    _finish(text) {
      this._setStatus(text, false)
      this.resetTimer = setTimeout(() => {
        this._setStatus(LABEL, false)
        this.detect()
      }, 3000)
    }

    // 送訊息給 content.js，等待對應 reqId 的 RESULT
    _request(type, data) {
      const reqId = ++this.reqSeq
      return new Promise(resolve => {
        this.pending.set(reqId, resolve)
        window.postMessage({ from: '_media-download', to: 'content.js', type, data: { ...data, reqId } }, location.origin)
      })
    }
  }

  new MediaDownloader()
  wlLog('Instagram / Threads 下載 已載入')
})
