/* 路線格式：驗證、KML 轉換、距離計算。
 * 匯入的檔案一律只當資料：只取出認得的欄位，其餘全部丟掉；
 * 文字只會用 textContent 顯示，網址由程式自己組（只連日文維基），不使用檔案裡的任何網址。 */
'use strict';
window.RouteFormat = (() => {
  const FORMAT = 'jp-walk-route';
  const THEMES = {
    red: { label: '街景', color: '#c8402a' },
    green: { label: '山林', color: '#3f7a4a' },
    blue: { label: '海邊', color: '#2f6f9f' }
  };
  const LIMITS = { jsonBytes: 2e6, kmlBytes: 5e6, spots: 500, path: 20000, name: 60, desc: 300, reading: 80, wiki: 120 };

  const fail = (msg) => { throw new Error(msg); };

  // 去掉控制字元、前後空白，並限制長度
  function cleanText(v, max) {
    if (v == null) return '';
    if (typeof v !== 'string' && typeof v !== 'number') return '';
    return String(v).replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }
  const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  const okLat = (v) => Number.isFinite(v) && v >= -90 && v <= 90;
  const okLng = (v) => Number.isFinite(v) && v >= -180 && v <= 180;
  const round = (v) => Math.round(v * 1e6) / 1e6;

  function newId(prefix) {
    const r = (window.crypto && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(36).slice(2, 12);
    return prefix + r;
  }
  const okId = (v) => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,47}$/.test(v);

  /* 驗證一條路線，回傳全新的乾淨物件。opts.keepId：保留檔案裡的 id（內建路線、備份還原用）。 */
  function validateRoute(input, opts = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('檔案內容不是一條路線。請確認是用本網站的路線格式（JSON）。');
    if (input.format != null && input.format !== FORMAT) fail('這不是路線檔（format 欄位應該是 "jp-walk-route"）。如果是備份檔，請到「設定」頁的「匯入備份」。');
    if (input.version != null && input.version !== 1) fail('路線檔版本是 ' + cleanText(input.version, 10) + '，這個網站只看得懂第 1 版。');

    const name = cleanText(input.name, LIMITS.name);
    if (!name) fail('路線缺少名稱（name）。請在下方填上路線名稱。');
    const theme = Object.prototype.hasOwnProperty.call(THEMES, input.theme) ? input.theme : null;
    if (!theme && !opts.allowNoTheme) fail('請選擇路線主題：街景（紅）、山林（綠）或海邊（藍）。');

    if (!Array.isArray(input.spots) || input.spots.length === 0) fail('路線裡沒有任何景點。至少要有 1 個景點才能散步。');
    if (input.spots.length > LIMITS.spots) fail('景點太多（' + input.spots.length + ' 個），上限是 ' + LIMITS.spots + ' 個。請拆成幾條路線。');
    const usedIds = new Set();
    const spots = input.spots.map((s, i) => {
      const n = i + 1;
      if (!s || typeof s !== 'object') fail('第 ' + n + ' 個景點格式不對。');
      const lat = num(s.lat), lng = num(s.lng);
      if (!okLat(lat) || !okLng(lng)) fail('第 ' + n + ' 個景點的座標不正確（lat 要在 -90～90，lng 要在 -180～180）。');
      const sName = cleanText(s.name, LIMITS.name) || cleanText(s.nameJa, LIMITS.name);
      if (!sName) fail('第 ' + n + ' 個景點沒有名稱。請填中文名或日文名。');
      let id = okId(s.id) && !usedIds.has(s.id) ? s.id : 's' + n + '-' + newId('').slice(0, 4);
      usedIds.add(id);
      const out = { id, name: sName, nameJa: cleanText(s.nameJa, LIMITS.name), reading: cleanText(s.reading, LIMITS.reading), lat: round(lat), lng: round(lng) };
      const wiki = cleanText(s.wiki, LIMITS.wiki).replace(/^https?:\/\/ja\.(m\.)?wikipedia\.org\/wiki\//i, '');
      if (wiki) {
        if (/^[a-z]+:\/\//i.test(wiki) || /[<>#?]/.test(wiki)) fail('第 ' + n + ' 個景點的維基欄位請只填條目名稱（例如「長谷寺 (鎌倉市)」），不要填其他網址。');
        out.wiki = wiki;
      }
      if (s.pov && typeof s.pov === 'object') {
        const hd = num(s.pov.heading), pt = num(s.pov.pitch);
        if (Number.isFinite(hd)) out.pov = { heading: ((hd % 360) + 360) % 360, pitch: Number.isFinite(pt) ? Math.max(-90, Math.min(90, pt)) : 0 };
      }
      return out;
    });

    let path = [];
    if (input.path != null) {
      if (!Array.isArray(input.path)) fail('路線座標（path）格式不對，應該是 [[緯度, 經度], ...]。');
      if (input.path.length > LIMITS.path) fail('路線座標太多（' + input.path.length + ' 點），上限是 ' + LIMITS.path + ' 點。');
      path = input.path.map((p, i) => {
        const lat = num(Array.isArray(p) ? p[0] : p && p.lat), lng = num(Array.isArray(p) ? p[1] : p && p.lng);
        if (!okLat(lat) || !okLng(lng)) fail('路線座標第 ' + (i + 1) + ' 點不正確。');
        return [round(lat), round(lng)];
      });
    }
    if (path.length < 2) path = spots.map((s) => [s.lat, s.lng]);
    if (path.length < 2) path = [path[0], path[0]];

    return {
      format: FORMAT, version: 1,
      id: opts.keepId && okId(input.id) ? input.id : newId('r-'),
      name, theme: theme || 'red',
      description: cleanText(input.description, LIMITS.desc),
      path, spots
    };
  }

  function parseJsonRoute(text) {
    if (text.length > LIMITS.jsonBytes) fail('檔案太大（超過 2 MB）。路線檔通常只有幾十 KB，請確認選對檔案。');
    let data;
    try { data = JSON.parse(text); } catch (e) { fail('看不懂這個 JSON 檔（格式有錯）。可以先用「複製範本」對照，或改用 KML 匯入。'); }
    const r = validateRoute(data, { allowNoTheme: true });
    r._themePicked = Object.prototype.hasOwnProperty.call(THEMES, data && data.theme);
    return r;
  }

  /* Google 我的地圖匯出的 KML → 草稿路線（之後讓使用者選主題、補日文名） */
  function parseKml(text) {
    if (text.length > LIMITS.kmlBytes) fail('檔案太大（超過 5 MB）。請確認是 KML 檔。');
    if (text.slice(0, 2) === 'PK') fail('這是 KMZ（壓縮檔）。請在 Google 我的地圖匯出時勾選「匯出為 KML 而非 KMZ」，再上傳一次。');
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) fail('這個 KML 含有不允許的宣告（DOCTYPE/ENTITY），基於安全不匯入。請直接用 Google 我的地圖重新匯出。');
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) fail('這不是有效的 KML 檔。請用 Google 我的地圖的「匯出至 KML/KMZ」重新匯出。');
    const kids = (el, tag) => Array.from(el.getElementsByTagNameNS('*', tag));
    const firstText = (el, tag) => { const c = Array.from(el.children).find((x) => x.localName === tag); return c ? c.textContent : ''; };
    const coords = (s) => s.trim().split(/\s+/).map((t) => t.split(',').map(Number)).filter((a) => okLng(a[0]) && okLat(a[1])).map((a) => [round(a[1]), round(a[0])]);
    // 說明欄可能含 HTML：不解析它，直接把標籤去掉只留純文字（之後也只用 textContent 顯示）
    const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    const plain = (s) => (s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>?/g, '')
      .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => e[0] === '#' ? (() => { const c = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ''; })() : (ENT[e.toLowerCase()] ?? ''));

    const spots = [], path = [];
    kids(doc, 'Placemark').forEach((pm) => {
      const name = cleanText(firstText(pm, 'name'), LIMITS.name);
      const point = kids(pm, 'Point')[0];
      kids(pm, 'LineString').forEach((ls) => { const c = kids(ls, 'coordinates')[0]; if (c) path.push(...coords(c.textContent)); });
      if (point) {
        const c = kids(point, 'coordinates')[0]; const p = c ? coords(c.textContent)[0] : null;
        if (p) {
          const descLine = plain(firstText(pm, 'description')).split('\n')[0];
          spots.push({ name: name || '景點 ' + (spots.length + 1), nameJa: cleanText(descLine, LIMITS.name), lat: p[0], lng: p[1] });
        }
      }
    });
    if (!spots.length) fail('KML 裡找不到任何景點標記。請在 Google 我的地圖用「新增標記」標出景點後再匯出。');
    const docEl = kids(doc, 'Document')[0];
    return validateRoute({ name: (docEl && cleanText(firstText(docEl, 'name'), LIMITS.name)) || '新路線', spots, path: path.slice(0, LIMITS.path) }, { allowNoTheme: true });
  }

  /* ---- 距離 ---- */
  const R = 6371008.8, rad = (d) => d * Math.PI / 180;
  function dist(a, b) {
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function cumulative(path) { const c = [0]; for (let i = 1; i < path.length; i++) c.push(c[i - 1] + dist(path[i - 1], path[i])); return c; }
  function pointAt(path, cum, s) {
    const total = cum[cum.length - 1]; s = Math.max(0, Math.min(total, s));
    let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
    const seg = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / seg;
    return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t];
  }
  function nearestOnPath(path, cum, p) {
    const k = Math.cos(rad(p[0])); let best = { d: Infinity, s: 0 };
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const ax = a[1] * k, ay = a[0], bx = b[1] * k, by = b[0], px = p[1] * k, py = p[0];
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
      const q = [ay + dy * t, (ax + dx * t) / k], d = dist(p, q);
      if (d < best.d) best = { d, s: cum[i - 1] + (cum[i] - cum[i - 1]) * t };
    }
    return best;
  }

  function wikiUrls(title) {
    if (!title) return null;
    const t = encodeURIComponent(title.replace(/ /g, '_'));
    return { ja: 'https://ja.wikipedia.org/wiki/' + t, zh: 'https://ja-wikipedia-org.translate.goog/wiki/' + t + '?_x_tr_sl=ja&_x_tr_tl=zh-TW&_x_tr_hl=zh-TW' };
  }

  const SAMPLE = {
    format: FORMAT, version: 1, name: '我的新路線', theme: 'red', description: '一句話介紹這條路線（選填）',
    path: [[35.0037, 135.7788], [35.0005, 135.7810], [34.9948, 135.7850]],
    spots: [
      { name: '八坂神社', nameJa: '八坂神社', reading: 'やさかじんじゃ', lat: 35.0037, lng: 135.7788, wiki: '八坂神社' },
      { name: '二年坂', nameJa: '二寧坂', reading: 'にねいざか', lat: 34.9983, lng: 135.7808, pov: { heading: 180, pitch: 0 } }
    ]
  };

  return { FORMAT, THEMES, LIMITS, validateRoute, parseJsonRoute, parseKml, dist, cumulative, pointAt, nearestOnPath, wikiUrls, cleanText, newId, SAMPLE };
})();
