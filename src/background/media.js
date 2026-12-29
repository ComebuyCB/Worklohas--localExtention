// ── Instagram / Threads 圖片、影片下載（inject/_media-download/media-download.js）────
// 訊息源自網頁環境，網頁本身也能送出同樣的訊息，所以只放行 Meta 圖片 / 影片主機與固定格式的檔名
const MEDIA_HOSTS = ['.fbcdn.net', '.cdninstagram.com'];

function assertMediaDownload({ url, name }) {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' || !MEDIA_HOSTS.some(host => hostname.endsWith(host))) throw new Error('不允許的下載網址');
  if (!/^(ig|threads)_[\w-]+\.(mp4|jpe?g|png|webp|gif|heic)$/i.test(name)) throw new Error('不允許的檔名');
}

onMessages({
  async media_download({ data }) {
    assertMediaDownload(data);
    await chrome.downloads.download({ url: data.url, filename: data.name });
  },
});
