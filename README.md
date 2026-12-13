# 街景散步

個人用的日本街景散步網站。純前端、無後端、無帳號，資料只存在瀏覽器（localStorage），可匯出／匯入備份。

## 檔案
- `index.html`、`css/style.css`、`js/app.js`（主程式）、`js/route.js`（路線格式驗證、KML 轉換、距離計算）
- `routes/kamakura-enoden.json`：內建鎌倉路線（座標為大約位置）
- `vendor/wanakana.min.js`：WanaKana 5.3.1（MIT），從 npm 官方套件取出，tarball sha512 已和 npm 登記值比對一致
- `_headers`：Cloudflare Pages 用的安全標頭

## 路線格式（format: "jp-walk-route", version: 1）
name、theme（red 街景／green 山林／blue 海邊）、description、path [[lat,lng],…]、
spots [{ id, name, nameJa, reading, lat, lng, wiki（日文維基條目名稱）, pov{heading,pitch} }]

## 資安重點
- 不可信文字一律 textContent；匯入只取認得的欄位；不使用檔案裡的網址（維基網址由程式組）。
- KML 拒絕 DOCTYPE/ENTITY；說明欄只去標籤取純文字，不解析 HTML。
- Google 地圖金鑰只在設定頁輸入、存 localStorage，不進程式碼、不進備份檔。
- CSP 只允許自己、Google 地圖、Google Fonts、Spotify 嵌入。
- Google Cloud 金鑰務必設：網站網址限制、只開 Maps JavaScript API、每日配額上限、預算快訊。
