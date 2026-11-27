# 台股即時行情代理

此 Worker 以 Durable Object 維持一條 Fugle WebSocket 上游，將固定初始清單的聚合報價轉成網站共用行情格式，再分送給瀏覽器。GitHub Pages 前端只連 Worker，不接觸 Fugle API 金鑰。

## 預設安全狀態

- `PUBLIC_RETRANSMISSION_LICENSE_CONFIRMED` 預設為 `false`，`/stream` 會回傳 503。
- 未設定 `FUGLE_API_KEY` 或 `MARKET_STALE_AFTER_MS` 時不會連接供應商。
- `/stream` 限制為設定的 `ALLOWED_ORIGIN`，Worker 另以 `MARKET_MAX_CLIENTS` 限制同時連線數。
- Origin 檢查只是一層瀏覽器來源限制，不能代替 Cloudflare 的流量限制規則。公開部署前應為 Worker 設定 Rate Limiting／用量告警與支出上限。
- 不要將 API 金鑰寫進程式碼、HTML、GitHub Secrets 後再傳給瀏覽器，或貼在聊天訊息中。

## 部署前提

先取得資料供應商對公開網站顯示及再傳輸行情的書面許可，確認 Fugle 方案及用戶數上限，並按服務實際更新頻率決定逾時門檻。原型中的授權旗標保持關閉時，不會建立公開行情串流。

## 確認前置條件後的部署流程

1. 在 Cloudflare Workers 帳戶為 `FUGLE_API_KEY` 設定 secret。
2. 依供應商服務水準設定 `MARKET_STALE_AFTER_MS`；將 `PUBLIC_RETRANSMISSION_LICENSE_CONFIRMED` 改為 `true` 前，先確認書面授權涵蓋此網站的公開再傳輸。
3. 執行 `npx wrangler deploy --config backend/cloudflare/wrangler.toml`。
4. 將部署後的 `wss://<worker-host>/stream` 設為 `index.html` 根元素的 `data-market-feed-url`。
5. 確認 Worker health、WebSocket 來源限制、上游斷線重連、過期封鎖和費用告警，再對外使用。

本原型只訂閱 `market-data.js` 目前列出的六檔示範股票；指數行情、擴充代碼清單、Cloudflare 實際部署與工作階段上限尚未驗證。
