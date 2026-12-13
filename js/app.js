/* 街景散步：單頁網頁主程式。
 * 資安原則：不可信的文字（路線、單字、設定）一律用 textContent 或屬性設定，不用 innerHTML；
 * 外部網址只由程式自己組；金鑰只存在這台瀏覽器的 localStorage，不會寫進程式碼或備份檔。 */
'use strict';
(() => {
  const RF = window.RouteFormat;
  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view');

  /* ---------- 小工具 ---------- */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'href') el.setAttribute('href', safeHref(v));
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(9)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  }
  function svg(tag, attrs, ...kids) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
    for (const c of kids.flat(9)) if (c != null) el.append(c instanceof Node ? c : String(c));
    return el;
  }
  const clean = (kids) => kids.flat(9).filter((c) => c != null && c !== false);
  const add = (el, ...kids) => el.append(...clean(kids));
  const put = (el, ...kids) => el.replaceChildren(...clean(kids));
  // 只允許站內錨點與 https 網址
  function safeHref(u) { const s = String(u); return /^(#[\w-]*|https:\/\/[^\s]+)$/.test(s) ? s : '#'; }
  const ext = (href, text, cls) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', class: cls }, text);

  let toastTimer;
  function toast(msg, ms = 4200) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  function ask(msg, okText = '確定', danger = false) {
    const d = $('#dlg');
    $('#dlg-msg').textContent = msg; $('#dlg-text').hidden = true;
    const ok = $('#dlg-ok'), cancel = $('#dlg-cancel');
    ok.textContent = okText; ok.className = danger ? 'danger' : 'primary'; cancel.hidden = false;
    return new Promise((res) => {
      const done = (v) => { ok.onclick = cancel.onclick = d.oncancel = null; d.close(); res(v); };
      ok.onclick = () => done(true); cancel.onclick = () => done(false); d.oncancel = () => done(false);
      d.showModal();
    });
  }

  // 匯出：同一個視窗提供「下載」與「複製」（有些環境不允許下載）
  function exportDialog(title, filename, text) {
    const ta = h('textarea', { readonly: true, rows: 8, 'aria-label': '匯出內容' }); ta.value = text;
    const d = h('dialog', {},
      h('h3', { text: title }),
      h('p', { class: 'soft', text: '按「下載檔案」存起來；如果沒有開始下載，請按「複製」，貼到記事本存成 ' + filename + '。' }),
      ta,
      h('div', { class: 'row end wrap' },
        h('button', { type: 'button', class: 'ghost', onclick: () => d.close() }, '關閉'),
        h('button', { type: 'button', class: 'ghost', onclick: async () => {
          try { await navigator.clipboard.writeText(text); toast('已複製。'); }
          catch { ta.select(); toast('無法自動複製，已幫你全選，請按 Ctrl+C（Mac 按 ⌘C）。'); }
        } }, '複製'),
        h('button', { type: 'button', class: 'primary', onclick: () => {
          try {
            const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
            const a = h('a', {}); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
          } catch { toast('這個環境不允許下載，請改用「複製」。'); }
        } }, '下載檔案')));
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal();
  }

  function readFile(file, maxBytes) {
    return new Promise((res, rej) => {
      if (!file) return rej(new Error('沒有選到檔案。'));
      if (file.size > maxBytes) return rej(new Error('檔案太大（' + (file.size / 1e6).toFixed(1) + ' MB），請確認選對檔案。'));
      const r = new FileReader();
      r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('讀不到這個檔案，請再選一次。'));
      r.readAsText(file);
    });
  }
  const fmtKm = (m) => m >= 1000 ? (m / 1000).toFixed(1) + ' 公里' : Math.round(m) + ' 公尺';
  const fmtDate = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate(); };

  /* ---------- 儲存 ---------- */
  const K = { routes: 'walk.routes.v1', progress: 'walk.progress.v1', settings: 'walk.settings.v1', words: 'walk.words.v1', notes: 'walk.notes.v1' };
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); return true; }
      catch { toast('無法存到這台瀏覽器（空間已滿或被瀏覽器禁止）。請到「設定」匯出備份，再刪掉用不到的路線。', 8000); return false; }
    }
  };
  const settings = Object.assign({ mapsKey: '', playlists: [], playlistSel: 0, split: 55, wordPanel: null, kanaMode: 'hira', lastBackup: 0 }, store.get(K.settings, {}));
  const saveSettings = () => store.set(K.settings, settings);
  let progress = store.get(K.progress, {}); if (!progress || typeof progress !== 'object' || Array.isArray(progress)) progress = {};
  const saveProgress = () => store.set(K.progress, progress);
  let words = store.get(K.words, []); if (!Array.isArray(words)) words = [];
  const saveWords = () => store.set(K.words, words);
  let notes = store.get(K.notes, []); if (!Array.isArray(notes)) notes = [];
  const saveNotes = () => store.set(K.notes, notes);
  let builtin = [], builtinError = '';
  let imported = (store.get(K.routes, []) || []).map((r) => { try { return RF.validateRoute(r, { keepId: true }); } catch { return null; } }).filter(Boolean);
  const saveImported = () => store.set(K.routes, imported);
  const allRoutes = () => [...builtin, ...imported];
  const findRoute = (id) => allRoutes().find((r) => r.id === id);
  const prog = (id) => (progress[id] = Object.assign({ visited: [], s: 0, pos: null, pov: null, target: null }, progress[id]));

  /* ---------- 發音（瀏覽器內建，免費、免金鑰） ---------- */
  function speak(text) {
    if (!text) return;
    if (!('speechSynthesis' in window)) return toast('這個瀏覽器不支援語音。請改用 Chrome、Edge 或 Safari。');
    const voices = speechSynthesis.getVoices();
    const v = voices.find((x) => /^ja(-|_|$)/i.test(x.lang));
    if (voices.length && !v) toast('這台裝置沒有日文語音。Windows：設定 › 時間與語言 › 語音 › 新增日文；iPhone：設定 › 輔助使用 › 朗讀內容 › 聲音 › 日文。', 8000);
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); u.lang = 'ja-JP'; u.rate = 0.9; if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  if ('speechSynthesis' in window) speechSynthesis.getVoices();

  /* ---------- 路線縮圖 ---------- */
  function routeArt(route, w = 400, hgt = 200) {
    const pts = route.path.concat(route.spots.map((s) => [s.lat, s.lng]));
    const lats = pts.map((p) => p[0]), lngs = pts.map((p) => p[1]);
    const k = Math.cos(((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI / 180);
    const minX = Math.min(...lngs) * k, maxX = Math.max(...lngs) * k, minY = -Math.max(...lats), maxY = -Math.min(...lats);
    const sc = Math.min((w * 0.84) / ((maxX - minX) || 1e-9), (hgt * 0.76) / ((maxY - minY) || 1e-9));
    const ox = (w - (maxX - minX) * sc) / 2, oy = (hgt - (maxY - minY) * sc) / 2;
    const P = (p) => [(p[1] * k - minX) * sc + ox, (-p[0] - minY) * sc + oy];
    const visited = new Set((progress[route.id] || {}).visited || []);
    return svg('svg', { viewBox: `0 0 ${w} ${hgt}`, 'aria-hidden': 'true' },
      svg('polyline', { points: route.path.map((p) => P(p).map((n) => n.toFixed(1)).join(',')).join(' '), fill: 'none', stroke: 'var(--theme)', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
      route.spots.map((s) => { const [x, y] = P([s.lat, s.lng]); return svg('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 5, fill: visited.has(s.id) ? 'var(--theme)' : 'var(--paper)', stroke: 'var(--theme)', 'stroke-width': 2 }); }));
  }
  const routeLength = (r) => RF.cumulative(r.path).at(-1);

  /* ---------- 路由 ---------- */
  let cleanup = null;
  function render() {
    if (cleanup) { try { cleanup(); } catch { /* 忽略 */ } cleanup = null; }
    const hash = location.hash.slice(1) || 'home';
    const tab = hash.startsWith('walk-') ? 'home' : hash;
    document.querySelectorAll('.tabs a').forEach((a) => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    view.replaceChildren();
    document.body.classList.toggle('walking', hash.startsWith('walk-'));
    if (hash.startsWith('walk-')) {
      const r = findRoute(hash.slice(5));
      if (r) return viewWalk(r);
      view.append(h('div', { class: 'wrap-page' }, h('h2', { text: '找不到這條路線' }), h('p', { text: '可能已經被刪除了。' }), h('a', { class: 'btn primary', href: '#home' }, '回到路線列表')));
      return;
    }
    ({ words: viewWords, notes: viewNotes, import: viewImport, setup: viewSetup }[hash] || viewHome)();
  }

  /* ---------- 圖片儲存（IndexedDB）：路線背景照片與見聞截圖。
   * 存之前一律重新壓縮成 JPEG：統一格式、縮小檔案，也會去掉拍攝位置等 EXIF 資訊。 ---------- */
  let dbp = null;
  const openDb = () => dbp || (dbp = new Promise((res, rej) => {
    try {
      const q = indexedDB.open('walk-db', 2);
      q.onupgradeneeded = () => { for (const n of ['covers', 'photos']) if (!q.result.objectStoreNames.contains(n)) q.result.createObjectStore(n); };
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    } catch (e) { rej(e); }
  }));
  async function encodeImage(blob, maxW = 1600, maxH = 1200) {
    const bmp = await createImageBitmap(blob);
    const sc = Math.min(1, maxW / bmp.width, maxH / bmp.height);
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close();
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('壓縮失敗'))), 'image/jpeg', 0.85));
  }
  function imageStore(name) {
    const urls = new Map();
    const tx = async (mode, fn) => { const d = await openDb(); return new Promise((res, rej) => { const t = d.transaction(name, mode); const r = fn(t.objectStore(name)); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }); };
    const forget = (id) => { if (urls.get(id)) URL.revokeObjectURL(urls.get(id)); urls.delete(id); };
    return {
      async get(id) {
        if (urls.has(id)) return urls.get(id);
        try { const b = await tx('readonly', (s) => s.get(id)); const u = b instanceof Blob ? URL.createObjectURL(b) : null; urls.set(id, u); return u; } catch { return null; }
      },
      async set(id, file) {
        if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error('只能用 JPG、PNG、WebP 或 GIF 圖片。iPhone 的 HEIC 照片請先存成 JPEG 或用截圖。');
        if (file.size > 25e6) throw new Error('圖片太大（超過 25 MB），請換一張小一點的。');
        let blob; try { blob = await encodeImage(file); } catch { throw new Error('讀不出這張圖片，請換一張試試。'); }
        try { await tx('readwrite', (s) => s.put(blob, id)); }
        catch { throw new Error('瀏覽器空間不足，存不下這張圖片。請到「設定」匯出備份，再刪掉一些見聞或照片。'); }
        forget(id);
      },
      async del(id) { try { await tx('readwrite', (s) => s.delete(id)); } catch { /* 忽略 */ } forget(id); },
      async all() { // 備份用：{ id: dataURL }
        const out = {};
        try {
          const keys = await tx('readonly', (s) => s.getAllKeys());
          for (const k of keys || []) {
            const b = await tx('readonly', (s) => s.get(k));
            if (b instanceof Blob) out[k] = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
          }
        } catch { /* 沒有圖片 */ }
        return out;
      },
      async fromDataUrl(id, dataUrl) { // 還原備份：只接受 base64 圖片，並重新壓縮
        const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
        if (!m || m[2].length > 8e6) return false;
        const bin = atob(m[2]), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        try { await this.set(id, new File([u8], 'img', { type: 'image/' + m[1] })); return true; } catch { return false; }
      }
    };
  }
  const covers = imageStore('covers'), photos = imageStore('photos');
  const wipeImages = () => { try { indexedDB.deleteDatabase('walk-db'); } catch { /* 忽略 */ } };
  // 把背景圖放進元素：先放插畫，有照片再換上
  function paintCover(el, r) {
    el.style.backgroundImage = 'url("' + Scenes.url(r.theme, r.id) + '")';
    covers.get(r.id).then((u) => { if (u && /^blob:/.test(u)) el.style.backgroundImage = 'url("' + u + '")'; });
  }
  /* 共用的圖片視窗：Ctrl+V／⌘V 貼上剪貼簿圖片、拖曳、或選擇檔案。所有上傳圖片的功能都用這個。
   * opts.extra：額外放在視窗裡的欄位；opts.file：一開始就帶入的圖片；opts.allowEmpty()：沒有圖片也能按確定 */
  function imageDialog(title, onFile, opts = {}) {
    const err = h('p', { class: 'err', role: 'alert' });
    const preview = h('img', { class: 'paste-preview', alt: '預覽', hidden: true });
    let chosen = null, purl = null;
    const okText = opts.okText || '使用這張';
    const okBtn = h('button', { type: 'button', class: 'primary', disabled: true }, okText);
    const refresh = () => { okBtn.disabled = !(chosen || (opts.allowEmpty && opts.allowEmpty())); };
    const take = (file) => {
      err.textContent = '';
      if (!file || !/^image\//.test(file.type)) { err.textContent = '剪貼簿或檔案裡沒有圖片。請先複製一張圖片（例如截圖或在圖片上按右鍵「複製圖片」），再貼上。'; return; }
      chosen = file; if (purl) URL.revokeObjectURL(purl); purl = URL.createObjectURL(file);
      preview.src = purl; preview.hidden = false; zone.classList.add('has'); refresh();
    };
    const fromItems = (items) => { for (const it of items || []) if (it.kind === 'file' && /^image\//.test(it.type)) return it.getAsFile(); return null; };
    const inId = 'img-pick-' + Math.random().toString(36).slice(2, 8);
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', class: 'visually-hidden', id: inId, onchange: (e) => take(e.target.files[0]) });
    // 手機沒有 Ctrl+V：長按這個框選「貼上」也可以（只接收圖片，不會插入任何文字或 HTML）
    const zone = h('div', { class: 'drop paste-zone', contenteditable: 'true', role: 'textbox', 'aria-label': '在這裡貼上圖片', spellcheck: 'false' },
      h('b', { contenteditable: 'false', text: '按 Ctrl+V（Mac 是 ⌘V）貼上圖片' }),
      h('span', { contenteditable: 'false', class: 'soft', text: '也可以把圖片拖進來；手機請長按這裡選「貼上」' }));
    zone.addEventListener('beforeinput', (e) => { if (e.inputType !== 'insertFromPaste') e.preventDefault(); });
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); take(e.dataTransfer.files[0]); });
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    // 剪貼簿有圖片就拿圖片；只有文字時，在文字欄位裡照常貼上，在其他地方則提示
    const onPaste = (e) => {
      const f = fromItems(e.clipboardData && e.clipboardData.items);
      if (f) { e.preventDefault(); take(f); return; }
      if (e.target.closest('textarea,input')) return;
      e.preventDefault(); take(null);
    };
    const d = h('dialog', { class: 'imgdlg' },
      h('h3', { text: title }), zone, preview, opts.extra || null, err,
      h('div', { class: 'row end wrap' },
        h('label', { class: 'btn ghost', for: inId }, '選擇檔案'), input,
        h('button', { type: 'button', class: 'ghost', onclick: () => d.close() }, '取消'), okBtn));
    d.addEventListener('input', refresh);
    okBtn.addEventListener('click', async () => {
      okBtn.disabled = true; okBtn.textContent = '處理中…';
      try { await onFile(chosen); d.close(); } catch (e) { err.textContent = e.message; okBtn.textContent = okText; refresh(); }
    });
    d.addEventListener('paste', onPaste);
    d.addEventListener('close', () => { if (purl) URL.revokeObjectURL(purl); d.remove(); });
    document.body.append(d); d.showModal();
    refresh();
    if (opts.file) take(opts.file);
    else if (opts.current) opts.current.then((u) => { if (u && !chosen) { preview.src = u; preview.hidden = false; } });
    (opts.focus || zone).focus();
  }
  function pickCover(r) {
    imageDialog('換「' + r.name + '」的背景照片', async (file) => { await covers.set(r.id, file); toast('已換上新照片。'); render(); });
  }

  /* ---------- 途中見聞 ---------- */
  const cleanMemo = (v) => String(v || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 500);
  const fmtTime = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const nearestOf = (route, p) => route.spots.reduce((b, x) => { const d = RF.dist(p, [x.lat, x.lng]); return d < b.d ? { x, d } : b; }, { x: null, d: Infinity });
  const placeText = (n) => (n.spotName ? n.spotName + (n.spotDist < 300 ? ' 附近' : ' 一帶') : '路線上') + '・' + n.lat.toFixed(5) + ', ' + n.lng.toFixed(5);
  // ctx: { route, pos:[lat,lng], pov }；note：要編輯的見聞；file：貼上的圖片
  function noteDialog(ctx, file, note) {
    const memo = h('textarea', { rows: 3, maxlength: 500, placeholder: '寫幾句話：看到什麼、想到什麼（選填）', 'aria-label': '見聞備註', class: 'memo' });
    memo.value = note ? note.memo : '';
    const where = note ? placeText(note) : (() => { const n = nearestOf(ctx.route, ctx.pos); return placeText({ spotName: n.x && n.x.name, spotDist: n.d, lat: ctx.pos[0], lng: ctx.pos[1] }); })();
    const extra = h('div', { class: 'note-extra' }, h('label', {}, '備註', memo), h('small', { text: '位置：' + where + (note ? '' : '（自動記下，之後可以一鍵回到這裡）') }));
    imageDialog(note ? '編輯見聞' : '記下途中見聞', async (img) => {
      if (note) {
        note.memo = cleanMemo(memo.value);
        if (img) { await photos.set(note.id, img); note.hasPhoto = true; }
        saveNotes(); toast('已更新見聞。');
      } else {
        const n = nearestOf(ctx.route, ctx.pos);
        const rec = { id: RF.newId('n-'), routeId: ctx.route.id, routeName: ctx.route.name, lat: Math.round(ctx.pos[0] * 1e6) / 1e6, lng: Math.round(ctx.pos[1] * 1e6) / 1e6,
          pov: ctx.pov ? { heading: Math.round(ctx.pov.heading) || 0, pitch: Math.round(ctx.pov.pitch) || 0 } : null,
          spotId: n.x ? n.x.id : null, spotName: n.x ? n.x.name : '', spotDist: Math.round(n.d), memo: cleanMemo(memo.value), created: Date.now(), hasPhoto: false };
        if (img) { await photos.set(rec.id, img); rec.hasPhoto = true; }
        notes.unshift(rec);
        if (!saveNotes()) { notes.shift(); await photos.del(rec.id); throw new Error('瀏覽器空間不足，存不下這則見聞。'); }
        toast('記下了：' + (rec.spotName ? rec.spotName + ' 附近' : '這個地點'));
      }
      if (ctx && ctx.onSaved) ctx.onSaved();
      if (location.hash === '#notes') render();
    }, { extra, file, okText: note ? '儲存' : '記下來', allowEmpty: () => !!note || memo.value.trim() !== '', focus: file ? memo : null, current: note && note.hasPhoto ? photos.get(note.id) : null });
  }
  function goToNote(n) {
    if (!findRoute(n.routeId)) return toast('這則見聞的路線已經被刪除，沒辦法回去了。');
    const P = prog(n.routeId);
    P.pos = [n.lat, n.lng]; if (n.pov) P.pov = n.pov; P.updated = Date.now(); saveProgress();
    if (location.hash === '#walk-' + n.routeId) render(); else location.hash = '#walk-' + n.routeId;
  }

  /* ---------- 首頁 ---------- */
  const doneCount = (r) => ((progress[r.id] || {}).visited || []).filter((id) => r.spots.some((s) => s.id === id)).length;
  function viewHome() {
    const routes = allRoutes();
    const visitedTotal = routes.reduce((n, r) => n + doneCount(r), 0);
    const needBackup = (words.length || visitedTotal) && Date.now() - (settings.lastBackup || 0) > 14 * 864e5;
    // 主視覺：最近走過、還沒走完的路線；沒有就用第一條
    const recent = routes.filter((r) => progress[r.id] && doneCount(r) < r.spots.length).sort((a, b) => (progress[b.id].updated || 0) - (progress[a.id].updated || 0))[0];
    const feat = recent || routes[0];
    let hero = null;
    if (feat) {
      const d = doneCount(feat), t = feat.spots.find((x) => !((progress[feat.id] || {}).visited || []).includes(x.id));
      hero = h('section', { class: 'feature t-' + feat.theme },
        h('div', { class: 'feature-in' },
          h('small', { text: recent ? '上次走到一半' : '今天想去哪裡散步？' }),
          h('h1', { text: feat.name }),
          h('p', { text: recent && t ? '下一站是「' + t.name + '」，已經走了 ' + d + ' / ' + feat.spots.length + ' 個景點。' : (feat.description || '沿著地圖和街景慢慢走，抵達景點時會念出日文名字。') }),
          h('div', { class: 'row wrap' },
            h('a', { class: 'btn accent big', href: '#walk-' + feat.id }, recent ? '繼續散步' : '開始散步'),
            h('span', { class: 'chip', text: RF.THEMES[feat.theme].label + '・' + fmtKm(routeLength(feat)) }))));
      paintCover(hero, feat);
    }
    const page = h('div', {},
      hero,
      h('div', { class: 'wrap-page' },
        h('div', { class: 'stats' },
          h('div', {}, h('b', { text: String(routes.length) }), h('small', { text: '條路線' })),
          h('div', {}, h('b', { text: String(visitedTotal) }), h('small', { text: '個景點到過' })),
          h('div', {}, h('b', { text: String(words.length) }), h('small', { text: '個單字' }))),
        needBackup ? h('p', { class: 'notice' }, (settings.lastBackup ? '超過兩週沒有備份了。' : '還沒有備份過。') + 'Safari 太久沒開網站可能會清掉資料，建議到 ', h('a', { href: '#setup' }, '設定'), ' 匯出一次備份。') : null,
        builtinError ? h('p', { class: 'notice err', text: builtinError }) : null,
        h('h2', { text: '所有路線' }),
        h('div', { class: 'cards' }, routes.map(routeCard),
          h('a', { class: 'card add', href: '#import' }, h('h3', { text: '＋ 加入新路線' }), h('p', { class: 'soft', text: '上傳路線 JSON，或從 Google 我的地圖匯出的 KML 轉換。' })))));
    view.append(page);
  }

  function routeCard(r) {
    const done = doneCount(r), pct = Math.round((done / r.spots.length) * 100);
    const isBuiltin = builtin.includes(r);
    const art = h('a', { class: 'art', href: '#walk-' + r.id, 'aria-label': '開始散步：' + r.name },
      h('span', { class: 'chip', text: RF.THEMES[r.theme].label }), h('span', { class: 'mini' }, routeArt(r, 200, 110)));
    paintCover(art, r);
    return h('article', { class: 'card t-' + r.theme }, art,
      h('div', { class: 'body' },
        h('h3', { text: r.name }),
        h('small', { text: fmtKm(routeLength(r)) + '・' + r.spots.length + ' 個景點' + (isBuiltin ? '・內建' : '') }),
        r.description ? h('p', { class: 'soft clamp', text: r.description }) : null,
        h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': '完成度' }, h('i', { style: 'width:' + pct + '%' })),
        h('small', { text: '完成 ' + done + ' / ' + r.spots.length + (pct === 100 ? '　全部走完了！' : '') }),
        h('div', { class: 'acts' },
          h('a', { class: 'btn accent', href: '#walk-' + r.id }, done ? '繼續散步' : '開始散步'),
          h('details', { class: 'more' }, h('summary', { class: 'btn ghost' }, '更多'),
            h('div', { class: 'menu' },
              h('button', { type: 'button', class: 'ghost', onclick: (e) => { e.target.closest('details').open = false; pickCover(r); } }, '換背景照片'),
              h('button', { type: 'button', class: 'ghost', onclick: async () => { await covers.del(r.id); toast('已改回插畫。'); render(); } }, '改回插畫'),
              h('button', { type: 'button', class: 'ghost', onclick: () => exportRoute(r) }, '匯出路線'),
              done ? h('button', { type: 'button', class: 'ghost', onclick: async () => {
                if (await ask('要把「' + r.name + '」的進度歸零嗎？到過的景點和停留位置都會清除，單字不受影響。', '歸零', true)) { delete progress[r.id]; saveProgress(); render(); }
              } }, '進度歸零') : null,
              isBuiltin ? null : h('button', { type: 'button', class: 'danger', onclick: async () => {
                if (await ask('要刪除路線「' + r.name + '」嗎？這條路線的進度和背景照片會一起刪除，單字會保留。建議先「匯出路線」留一份。', '刪除', true)) {
                  imported = imported.filter((x) => x !== r); delete progress[r.id]; saveImported(); saveProgress(); await covers.del(r.id); render(); toast('已刪除。');
                }
              } }, '刪除路線'))))));
  }

  function exportRoute(r) {
    const out = { format: RF.FORMAT, version: 1, id: r.id, name: r.name, theme: r.theme, description: r.description, path: r.path, spots: r.spots };
    const fname = (r.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'route') + '.json';
    exportDialog('匯出路線', fname, JSON.stringify(out, null, 2));
  }

  /* ---------- 散步頁 ---------- */
  let current = null; // { route, pos } 讓單字面板知道目前在哪
  function viewWalk(route) {
    const cum = RF.cumulative(route.path), total = cum.at(-1);
    const P = prog(route.id);
    const validIds = new Set(route.spots.map((s) => s.id));
    P.visited = P.visited.filter((id) => validIds.has(id));
    let pos = Array.isArray(P.pos) ? P.pos : RF.pointAt(route.path, cum, P.s || 0);
    let s = RF.nearestOnPath(route.path, cum, pos).s;
    let mode = 'sketch', G = null, drawerOpen = false, musicOpen = false;
    current = { route, get pos() { return pos; }, get pov() { return G ? G.pano.getPov() : null; } };
    const routeNotes = () => notes.filter((n) => n.routeId === route.id);
    const newNote = (file) => noteDialog({ route, pos, pov: G ? G.pano.getPov() : null, onSaved: () => update() }, file || null);
    // 在散步頁直接按 Ctrl+V 貼上截圖，就會開「記下途中見聞」
    const onPagePaste = (e) => {
      if (document.querySelector('dialog[open]') || e.target.closest('input,textarea,[contenteditable]')) return;
      const it = Array.from((e.clipboardData && e.clipboardData.items) || []).find((x) => x.kind === 'file' && /^image\//.test(x.type));
      if (it) { e.preventDefault(); newNote(it.getAsFile()); }
    };
    document.addEventListener('paste', onPagePaste);

    const color = RF.THEMES[route.theme].color;
    const mapPane = h('div', { class: 'pane', id: 'map-pane' });
    const panoPane = h('div', { class: 'pane', id: 'pano-pane' });
    const divider = h('div', { class: 'divider', role: 'separator', tabindex: 0, 'aria-orientation': 'vertical', 'aria-label': '拖曳調整地圖與街景寬度', 'aria-valuenow': settings.split });
    const nextBox = h('div', { class: 'next', 'aria-live': 'polite' });
    const arriveBtn = h('button', { type: 'button', class: 'accent', hidden: true, onclick: arrive }, '抵達！');
    const backBtn = h('button', { type: 'button', class: 'ghost', onclick: () => step(-30), 'aria-label': '往回走 30 公尺' }, '◀ 後退');
    const fwdBtn = h('button', { type: 'button', class: 'ghost', onclick: () => step(30), 'aria-label': '往前走 30 公尺' }, '前進 ▶');
    const music = h('section', { class: 'music', hidden: true, 'aria-label': '音樂' });
    const progLabel = h('small', {});

    const root = h('section', { class: 'walk t-' + route.theme, style: '--split:' + settings.split + '%' },
      h('div', { class: 'walkbar' },
        h('a', { class: 'btn ghost', href: '#home' }, '← 路線'),
        h('h1', { text: route.name }), h('span', { class: 'chip', text: RF.THEMES[route.theme].label }), progLabel,
        h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'ghost', onclick: () => toggleDrawer() }, '景點列表'),
        h('button', { type: 'button', class: 'ghost', onclick: () => toggleMusic() }, '音樂'),
        h('button', { type: 'button', class: 'ghost', onclick: () => newNote(), title: '也可以在這頁直接按 Ctrl+V 貼上截圖' }, '見聞'),
        h('button', { type: 'button', class: 'primary', onclick: () => openWordPanel() }, '記單字')),
      h('div', { class: 'split' }, mapPane, divider, panoPane),
      h('div', {}, music, h('div', { class: 'walkfoot' }, backBtn, fwdBtn, nextBox, arriveBtn)));
    view.append(root);

    /* 分隔線：拖曳或方向鍵 */
    const setSplit = (v) => { settings.split = Math.max(25, Math.min(75, Math.round(v))); root.style.setProperty('--split', settings.split + '%'); divider.setAttribute('aria-valuenow', settings.split); };
    divider.addEventListener('pointerdown', (e) => {
      divider.setPointerCapture(e.pointerId);
      const rect = divider.parentElement.getBoundingClientRect();
      const move = (ev) => setSplit(((ev.clientX - rect.left) / rect.width) * 100);
      const up = () => { divider.removeEventListener('pointermove', move); saveSettings(); if (G) google.maps.event.trigger(G.pano, 'resize'); };
      divider.addEventListener('pointermove', move); divider.addEventListener('pointerup', up, { once: true });
    });
    divider.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { setSplit(settings.split + (e.key === 'ArrowLeft' ? -5 : 5)); saveSettings(); e.preventDefault(); } });

    /* 目標景點與距離 */
    // 下一站：自己指定的優先；否則是「目前位置往前」第一個還沒到的景點；都沒有就回頭找最前面還沒到的
    const spotS = new Map(route.spots.map((x) => [x.id, RF.nearestOnPath(route.path, cum, [x.lat, x.lng]).s]));
    const targetSpot = () => {
      const open = route.spots.filter((x) => !P.visited.includes(x.id));
      return open.find((x) => x.id === P.target) || open.find((x) => spotS.get(x.id) >= s - 250) || open[0] || null;
    };
    const nearestSpot = () => route.spots.reduce((b, x) => { const d = RF.dist(pos, [x.lat, x.lng]); return d < b.d ? { spot: x, d } : b; }, { spot: null, d: Infinity });
    let saveT;
    function setPos(p, opts = {}) {
      pos = p; if (!opts.keepS) s = RF.nearestOnPath(route.path, cum, pos).s;
      P.pos = [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6]; P.s = s; P.updated = Date.now();
      clearTimeout(saveT); saveT = setTimeout(saveProgress, 600);
      update();
    }
    function update() {
      const t = targetSpot();
      progLabel.textContent = P.visited.length + ' / ' + route.spots.length;
      nextBox.replaceChildren();
      if (!t) { add(nextBox, h('b', { text: '全部景點都到過了，辛苦了！' })); arriveBtn.hidden = true; }
      else {
        const d = RF.dist(pos, [t.lat, t.lng]);
        add(nextBox, h('small', { text: '下一站' }), ' ', h('b', { text: t.name }), ' ',
          t.nameJa ? h('span', { lang: 'ja', text: t.nameJa }) : null, h('br'),
          h('span', { class: 'soft', text: d <= 200 ? '就在附近（' + Math.round(d) + ' 公尺）' : '還有 ' + fmtKm(d) }));
        arriveBtn.hidden = d > 200;
      }
      backBtn.hidden = fwdBtn.hidden = mode !== 'sketch';
      if (mode === 'sketch') { drawSketch(); drawPanoCard(); }
      if (G) { G.refreshMarkers(); G.refreshNotes(); }
      if (drawerOpen) drawDrawer();
    }
    function step(m) { s = Math.max(0, Math.min(total, s + m)); setPos(RF.pointAt(route.path, cum, s), { keepS: true }); }
    function arrive() {
      const t = targetSpot(); if (!t) return;
      if (!P.visited.includes(t.id)) P.visited.push(t.id);
      P.target = null; saveProgress();
      speak(t.reading || t.nameJa || t.name);
      toast('抵達「' + t.name + '」！' + (P.visited.length === route.spots.length ? '這條路線全部走完了。' : ''));
      update();
    }
    function jumpToNote(n) {
      if (G) return G.jumpNote(n);
      s = RF.nearestOnPath(route.path, cum, [n.lat, n.lng]).s; setPos([n.lat, n.lng], { keepS: true });
      toast('回到見聞的位置' + (n.memo ? '：' + n.memo.slice(0, 30) : '') + '。');
    }
    function jumpTo(spot) {
      if (G) return G.jump(spot);
      const near = RF.nearestOnPath(route.path, cum, [spot.lat, spot.lng]);
      s = near.s; setPos([spot.lat, spot.lng], { keepS: true });
    }

    /* 景點列表 */
    const drawer = h('aside', { class: 'drawer', hidden: true, 'aria-label': '景點列表' });
    mapPane.append(drawer);
    function toggleDrawer() { drawerOpen = !drawerOpen; drawer.hidden = !drawerOpen; if (drawerOpen) drawDrawer(); }
    function drawDrawer() {
      const t = targetSpot();
      put(drawer, 
        h('div', { class: 'row' }, h('h3', { text: '景點列表', style: 'flex:1;margin:0' }), h('button', { type: 'button', class: 'ghost', onclick: toggleDrawer }, '關閉')),
        h('ol', { class: 'spotlist' }, route.spots.map((x, i) => {
          const done = P.visited.includes(x.id), w = RF.wikiUrls(x.wiki);
          return h('li', { class: (done ? 'done ' : '') + (t && t.id === x.id ? 'target' : '') },
            h('span', { class: 'n', text: String(i + 1) }),
            h('div', {}, h('b', { text: x.name }), h('br'),
              x.nameJa ? h('small', { lang: 'ja', text: x.nameJa + (x.reading ? '（' + x.reading + '）' : '') }) : null,
              w ? h('div', { class: 'row wrap' }, ext(w.ja, '日文維基'), ext(w.zh, '中文翻譯版')) : null),
            h('div', { style: 'display:grid;gap:4px' },
              h('button', { type: 'button', class: 'ghost', onclick: () => jumpTo(x) }, '前往'),
              done ? h('button', { type: 'button', class: 'ghost', onclick: () => { P.visited = P.visited.filter((v) => v !== x.id); saveProgress(); update(); } }, '取消已到')
                : h('button', { type: 'button', class: 'ghost', onclick: () => { P.target = x.id; saveProgress(); update(); } }, '設為下一站')));
        })));
    }

    /* 音樂：使用者自選的 Spotify 播放清單（打開時才載入，平常不連 Spotify） */
    function toggleMusic() { musicOpen = !musicOpen; music.hidden = !musicOpen; if (musicOpen) drawMusic(); else music.replaceChildren(); }
    function drawMusic() {
      const lists = settings.playlists;
      if (!lists.length) { music.replaceChildren(h('p', {}, '還沒有播放清單。到 ', h('a', { href: '#setup' }, '設定'), ' 貼上 Spotify 播放清單的分享連結就能在這裡播放。')); return; }
      const idx = Math.min(settings.playlistSel || 0, lists.length - 1);
      const sel = h('select', { 'aria-label': '選擇播放清單', onchange: (e) => { settings.playlistSel = Number(e.target.value); saveSettings(); drawMusic(); } },
        lists.map((pl, i) => { const o = h('option', { value: i, text: pl.name }); o.selected = i === idx; return o; }));
      const frame = h('iframe', { title: 'Spotify 播放器', loading: 'lazy', allow: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture', referrerpolicy: 'strict-origin-when-cross-origin' });
      frame.src = 'https://open.spotify.com/embed/playlist/' + lists[idx].id + '?theme=0';
      put(music, h('div', { class: 'row', style: 'margin-bottom:6px' }, sel, h('button', { type: 'button', class: 'ghost', onclick: toggleMusic }, '收起')), frame,
        h('small', { text: '在這個瀏覽器登入 Spotify（Premium）可以聽完整歌曲，沒登入只會播 30 秒試聽。如果播放器空白，代表目前的環境擋住了 Spotify，部署到正式網址後就能用。' }));
    }

    /* ---- 示意地圖（沒有金鑰時） ---- */
    const lats = route.path.map((p) => p[0]).concat(route.spots.map((x) => x.lat));
    const lngs = route.path.map((p) => p[1]).concat(route.spots.map((x) => x.lng));
    const kx = Math.cos(((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI / 180), S = 1e5;
    const X = (lng) => (lng - Math.min(...lngs)) * kx * S, Y = (lat) => (Math.max(...lats) - lat) * S;
    const W0 = X(Math.max(...lngs)) || 100, H0 = Y(Math.min(...lats)) || 100, pad = Math.max(W0, H0) * 0.08;
    let vb = { x: -pad, y: -pad, w: W0 + pad * 2, h: H0 + pad * 2 };
    const sk = svg('svg', { class: 'map-svg', role: 'img', 'aria-label': '示意地圖：點路線附近可以移動過去，拖曳可以平移', preserveAspectRatio: 'xMidYMid meet' });
    const pxScale = () => { const r = sk.getBoundingClientRect(); return Math.max(vb.w / (r.width || 1), vb.h / (r.height || 1)); };
    function drawSketch() {
      if (!sk.isConnected) return;
      sk.setAttribute('viewBox', [vb.x, vb.y, vb.w, vb.h].map((n) => n.toFixed(2)).join(' '));
      const k = pxScale(), t = targetSpot();
      put(sk, 
        svg('polyline', { points: route.path.map((p) => X(p[1]).toFixed(1) + ',' + Y(p[0]).toFixed(1)).join(' '), fill: 'none', stroke: color, 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke', opacity: 0.85 }),
        route.spots.map((x, i) => {
          const done = P.visited.includes(x.id), cx = X(x.lng), cy = Y(x.lat);
          return svg('g', { 'data-spot': x.id, style: 'cursor:pointer' },
            t && t.id === x.id ? svg('circle', { cx, cy, r: 13 * k, fill: 'none', stroke: color, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }) : null,
            svg('circle', { cx, cy, r: 8 * k, fill: done ? color : 'var(--paper)', stroke: color, 'stroke-width': 2.5, 'vector-effect': 'non-scaling-stroke' }),
            svg('text', { x: cx + 12 * k, y: cy + 4 * k, 'font-size': 12 * k }, (i + 1) + ' ' + x.name),
            svg('title', {}, x.name));
        }),
        routeNotes().map((n) => svg('g', { 'data-note': n.id, style: 'cursor:pointer' },
          svg('rect', { x: X(n.lng) - 6 * k, y: Y(n.lat) - 6 * k, width: 12 * k, height: 12 * k, rx: 2 * k, fill: '#e8b84a', stroke: 'var(--ink)', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke', transform: `rotate(45 ${X(n.lng)} ${Y(n.lat)})` }),
          svg('title', {}, '見聞：' + (n.memo || n.spotName || fmtTime(n.created))))),
        svg('circle', { cx: X(pos[1]), cy: Y(pos[0]), r: 9 * k, fill: 'var(--ink)', stroke: 'var(--paper)', 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke' }));
    }
    const zoom = (f, cx, cy) => { cx ??= vb.x + vb.w / 2; cy ??= vb.y + vb.h / 2; vb = { x: cx - (cx - vb.x) * f, y: cy - (cy - vb.y) * f, w: vb.w * f, h: vb.h * f }; drawSketch(); };
    const toUser = (e) => { const pt = sk.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return pt.matrixTransform(sk.getScreenCTM().inverse()); };
    let drag = null;
    sk.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, vb: { ...vb }, moved: false, k: pxScale() }; sk.setPointerCapture(e.pointerId); });
    sk.addEventListener('pointermove', (e) => {
      if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 5) drag.moved = true;
      if (drag.moved) { vb = { ...drag.vb, x: drag.vb.x - dx * drag.k, y: drag.vb.y - dy * drag.k }; drawSketch(); }
    });
    sk.addEventListener('pointerup', (e) => {
      if (!drag) return; const moved = drag.moved; drag = null; if (moved) return;
      const hits = document.elementsFromPoint(e.clientX, e.clientY);
      const gn = hits.map((el) => el.closest && el.closest('[data-note]')).find(Boolean);
      if (gn) { const n = notes.find((x) => x.id === gn.getAttribute('data-note')); if (n) return jumpToNote(n); }
      const g = hits.map((el) => el.closest && el.closest('[data-spot]')).find(Boolean);
      if (g) { const spot = route.spots.find((x) => x.id === g.getAttribute('data-spot')); if (spot) return jumpTo(spot); }
      const u = toUser(e), lat = Math.max(...lats) - u.y / S, lng = Math.min(...lngs) + u.x / (kx * S);
      const near = RF.nearestOnPath(route.path, cum, [lat, lng]); s = near.s;
      setPos(RF.pointAt(route.path, cum, s), { keepS: true });
    });
    sk.addEventListener('wheel', (e) => { e.preventDefault(); const u = toUser(e); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, u.x, u.y); }, { passive: false });
    const roSketch = new ResizeObserver(() => drawSketch());

    function drawPanoCard() {
      const { spot, d } = nearestSpot(); if (!spot) return;
      const w = RF.wikiUrls(spot.wiki);
      const sv = 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + pos[0].toFixed(6) + ',' + pos[1].toFixed(6);
      put(panoPane, h('div', { class: 'pano-ph' },
        h('small', { text: d < 250 ? '你在這裡附近' : '最近的景點（' + fmtKm(d) + '）' }),
        h('div', { class: 'ja', lang: 'ja', text: spot.nameJa || spot.name }),
        spot.reading ? h('div', { class: 'rd', lang: 'ja', text: spot.reading }) : null,
        h('h2', { text: spot.name }),
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', class: 'primary', onclick: () => speak(spot.reading || spot.nameJa || spot.name) }, '發音'),
          w ? ext(w.ja, '日文維基', 'btn ghost') : null, w ? ext(w.zh, '中文翻譯版', 'btn ghost') : null),
        h('p', { class: 'soft' }, mapsNote || '這是示意畫面。到「設定」填入 Google 地圖金鑰後，這裡會變成可以走動的街景。', ' ', ext(sv, '先在 Google 地圖看這裡的街景（會開新分頁）'))));
    }

    let mapsNote = '';
    function startSketch(note) {
      mode = 'sketch'; mapsNote = note || ''; G = null;
      mapPane.replaceChildren(sk, drawer,
        h('div', { class: 'mapctl' },
          h('button', { type: 'button', 'aria-label': '放大', onclick: () => zoom(1 / 1.4) }, '＋'),
          h('button', { type: 'button', 'aria-label': '縮小', onclick: () => zoom(1.4) }, '－'),
          h('button', { type: 'button', 'aria-label': '看整條路線', onclick: () => { vb = { x: -pad, y: -pad, w: W0 + pad * 2, h: H0 + pad * 2 }; drawSketch(); } }, '全')),
        h('span', { class: 'maptag', text: '示意地圖・點路線移動，方向鍵前進後退' }));
      roSketch.observe(sk);
      update();
    }
    const onKey = (e) => {
      if (mode !== 'sketch' || e.target.closest('input,textarea,select,[contenteditable],.divider')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { step(30); e.preventDefault(); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { step(-30); e.preventDefault(); }
    };
    document.addEventListener('keydown', onKey);

    /* ---- Google 地圖＋街景（有金鑰時） ---- */
    async function startGoogle() {
      panoPane.replaceChildren(h('p', { class: 'loading', text: '正在載入 Google 地圖…' }));
      try { await loadMaps(settings.mapsKey); }
      catch (err) { startSketch(err.message); return; }
      if (!root.isConnected) return;
      mode = 'google';
      const gm = google.maps, ll = (p) => ({ lat: p[0], lng: p[1] });
      const mapEl = h('div', { class: 'gmap' }), panoEl = h('div', { class: 'gmap' });
      mapPane.replaceChildren(mapEl, drawer); panoPane.replaceChildren(panoEl);
      const map = new gm.Map(mapEl, { center: ll(pos), zoom: 16, streetViewControl: false, mapTypeControl: false, fullscreenControl: false, clickableIcons: false });
      new gm.Polyline({ map, path: route.path.map(ll), strokeColor: color, strokeOpacity: 0.85, strokeWeight: 5 });
      const pano = new gm.StreetViewPanorama(panoEl, { position: ll(pos), pov: P.pov || { heading: 0, pitch: 0 }, addressControl: false, fullscreenControl: false, motionTracking: false, motionTrackingControl: false });
      map.setStreetView(pano);
      const sv = new gm.StreetViewService();
      const markers = route.spots.map((x, i) => {
        const m = new gm.Marker({ map, position: ll([x.lat, x.lng]), title: x.name, label: { text: String(i + 1), color: '#fff', fontSize: '11px' } });
        m.addListener('click', () => jumpTo(x)); return m;
      });
      const bearing = (a, b) => { const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r), x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r); return (Math.atan2(y, x) / r + 360) % 360; };
      let noteMarkers = [];
      G = {
        pano,
        refreshNotes() {
          noteMarkers.forEach((m) => m.setMap(null));
          noteMarkers = routeNotes().map((n) => {
            const m = new gm.Marker({ map, position: ll([n.lat, n.lng]), title: '見聞：' + (n.memo || n.spotName || ''), zIndex: 500,
              icon: { path: 'M 0 -7 L 7 0 L 0 7 L -7 0 Z', scale: 1.3, fillColor: '#e8b84a', fillOpacity: 1, strokeColor: '#1f1c18', strokeWeight: 1.5 } });
            m.addListener('click', () => jumpToNote(n)); return m;
          });
        },
        async jumpNote(n) {
          try {
            const { data } = await sv.getPanorama({ location: ll([n.lat, n.lng]), radius: 50, preference: gm.StreetViewPreference.NEAREST, source: gm.StreetViewSource.OUTDOOR });
            pano.setPano(data.location.pano); if (n.pov) pano.setPov(n.pov);
          } catch { map.panTo(ll([n.lat, n.lng])); toast('這個見聞附近找不到街景，先把地圖移過去。'); }
        },
        refreshMarkers() { const t = targetSpot(); markers.forEach((m, i) => { const x = route.spots[i], done = P.visited.includes(x.id); m.setIcon({ path: gm.SymbolPath.CIRCLE, scale: t && t.id === x.id ? 13 : 11, fillColor: done ? color : '#7a7268', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 }); }); },
        async jump(spot) {
          try {
            const { data } = await sv.getPanorama({ location: ll([spot.lat, spot.lng]), radius: 150, preference: gm.StreetViewPreference.NEAREST, source: gm.StreetViewSource.OUTDOOR });
            pano.setPano(data.location.pano);
            const at = data.location.latLng;
            pano.setPov(spot.pov || { heading: bearing([at.lat(), at.lng()], [spot.lat, spot.lng]), pitch: 0 });
          } catch { map.panTo(ll([spot.lat, spot.lng])); toast('「' + spot.name + '」附近 150 公尺內沒有街景，先把地圖移過去。'); }
        }
      };
      // 「我在這裡」：地圖上跟著街景移動、轉向的箭頭
      const walkerIcon = (heading) => ({ path: gm.SymbolPath.FORWARD_CLOSED_ARROW, scale: 6, rotation: heading || 0, fillColor: '#c8402a', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 });
      const walker = new gm.Marker({ map, position: ll(pos), icon: walkerIcon(P.pov && P.pov.heading), zIndex: 1000, clickable: false, title: '目前位置' });
      pano.addListener('position_changed', () => { const p = pano.getPosition(); if (p) { walker.setPosition(p); setPos([p.lat(), p.lng()]); map.panTo(p); } });
      let povT; pano.addListener('pov_changed', () => { walker.setIcon(walkerIcon(pano.getPov().heading)); clearTimeout(povT); povT = setTimeout(() => { const v = pano.getPov(); P.pov = { heading: Math.round(v.heading), pitch: Math.round(v.pitch) }; saveProgress(); }, 800); });
      sv.getPanorama({ location: ll(pos), radius: 120, source: gm.StreetViewSource.OUTDOOR }).then(({ data }) => pano.setPano(data.location.pano)).catch(() => toast('目前位置附近沒有街景。打開「景點列表」按「前往」跳到景點。'));
      update();
    }

    if (settings.mapsKey) startGoogle(); else startSketch();
    cleanup = () => { document.removeEventListener('keydown', onKey); document.removeEventListener('paste', onPagePaste); roSketch.disconnect(); clearTimeout(saveT); saveProgress(); current = null; };
  }

  /* Google Maps 載入：金鑰來自設定頁，網址用 encodeURIComponent 組合 */
  let mapsPromise = null;
  function loadMaps(key) {
    if (window.google && window.google.maps && window.google.maps.Map) return Promise.resolve();
    if (mapsPromise) return mapsPromise;
    mapsPromise = new Promise((res, rej) => {
      const bad = (msg) => { mapsPromise = null; rej(new Error(msg)); };
      window.gm_authFailure = () => toast('Google 拒絕了這把地圖金鑰。請到 Google Cloud 確認：金鑰的網站限制有包含這個網址，而且已啟用 Maps JavaScript API。改好後重新整理。', 10000);
      window.__walkMapsReady = () => res();
      const sc = document.createElement('script');
      sc.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&v=weekly&language=zh-TW&region=JP&loading=async&callback=__walkMapsReady';
      sc.async = true;
      sc.onerror = () => bad('Google 地圖載不進來，所以先用示意地圖。可能是網路斷線，或目前的預覽環境基於安全擋住了外部程式；部署到正式網址後就能使用。');
      document.head.append(sc);
      setTimeout(() => { if (!(window.google && google.maps && google.maps.Map)) bad('Google 地圖載入逾時，先用示意地圖。請檢查網路後重新整理。'); }, 15000);
    });
    return mapsPromise;
  }

  /* ---------- 記單字面板 ---------- */
  const wp = $('#wordpanel'), wpKana = $('#wp-kana'), wpKanji = $('#wp-kanji'), wpMeaning = $('#wp-meaning'), wpNote = $('#wp-note'), wpMode = $('#wp-mode'), wpTr = $('#wp-translate');
  let editingId = null;
  const hasWK = () => !!window.wanakana;
  function bindKana() {
    if (!hasWK()) return;
    try { wanakana.unbind(wpKana); } catch { /* 尚未綁定 */ }
    wanakana.bind(wpKana, { IMEMode: settings.kanaMode === 'kata' ? 'toKatakana' : 'toHiragana' });
    wpMode.textContent = settings.kanaMode === 'kata' ? '片假名' : '平假名';
    wpMode.setAttribute('aria-pressed', String(settings.kanaMode === 'kata'));
  }
  function placePanel() {
    const p = settings.wordPanel, w = wp.offsetWidth || 360, hh = wp.offsetHeight || 420;
    const x = p ? p.x : window.innerWidth - w - 16, y = p ? p.y : 140;
    wp.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x)) + 'px';
    wp.style.top = Math.max(8, Math.min(window.innerHeight - Math.min(hh, window.innerHeight - 16) - 8, y)) + 'px';
  }
  function updateTr() { const t = wpKanji.value.trim() || wpKana.value.trim(); wpTr.href = 'https://translate.google.com/?sl=ja&tl=zh-TW&op=translate' + (t ? '&text=' + encodeURIComponent(t) : ''); }
  function openWordPanel(word) {
    editingId = word ? word.id : null;
    $('#wp-title').textContent = word ? '編輯單字' : '記單字';
    wpKana.value = word ? word.kana : ''; wpKanji.value = word ? word.kanji : ''; wpMeaning.value = word ? word.meaning : '';
    let note = word ? word.note : '';
    if (!word && current) {
      const near = current.route.spots.reduce((b, x) => { const d = RF.dist(current.pos, [x.lat, x.lng]); return d < b.d ? { x, d } : b; }, { x: null, d: Infinity });
      if (near.x) note = near.x.name + (near.d < 300 ? ' 附近' : ' 一帶') + '（' + current.route.name + '）';
    }
    wpNote.value = note;
    wp.hidden = false; bindKana(); placePanel(); updateTr();
    if (!hasWK()) toast('拼音轉假名的工具沒有載入，請直接輸入假名，或重新整理再試。');
    wpKana.focus();
  }
  $('#wp-close').addEventListener('click', () => { wp.hidden = true; });
  wpMode.addEventListener('click', () => { settings.kanaMode = settings.kanaMode === 'kata' ? 'hira' : 'kata'; saveSettings(); bindKana(); wpKana.focus(); });
  wpKana.addEventListener('input', updateTr); wpKanji.addEventListener('input', updateTr);
  $('#wp-say').addEventListener('click', () => speak(wpKanji.value.trim() || wpKana.value.trim()));
  $('#wp-form').addEventListener('submit', (e) => {
    e.preventDefault();
    let kana = RF.cleanText(wpKana.value, 80);
    if (hasWK()) kana = settings.kanaMode === 'kata' ? wanakana.toKatakana(kana) : wanakana.toKana(kana);
    if (!kana) { toast('請先填讀音。'); wpKana.focus(); return; }
    const data = { kana, kanji: RF.cleanText(wpKanji.value, 80), meaning: RF.cleanText(wpMeaning.value, 120), note: RF.cleanText(wpNote.value, 200) };
    const old = editingId && words.find((w) => w.id === editingId);
    if (old) Object.assign(old, data);
    else words.unshift(Object.assign({ id: RF.newId('w-'), created: Date.now(), level: 0, due: Date.now(), routeId: current ? current.route.id : null }, data));
    saveWords();
    toast(old ? '已更新。' : '存進單字本了：' + (data.kanji || data.kana));
    if (old) wp.hidden = true; else { wpKana.value = wpKanji.value = wpMeaning.value = ''; wpKana.focus(); }
    if (location.hash === '#words') render();
  });
  // 拖曳面板（電腦），位置會記住
  $('#wp-drag').addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || window.innerWidth <= 700) return;
    const r = wp.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
    const el = e.currentTarget; el.setPointerCapture(e.pointerId);
    const move = (ev) => { settings.wordPanel = { x: ev.clientX - ox, y: ev.clientY - oy }; placePanel(); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', () => { el.removeEventListener('pointermove', move); saveSettings(); }, { once: true });
  });
  window.addEventListener('resize', () => { if (!wp.hidden) placePanel(); });

  /* ---------- 單字本 ---------- */
  const INTERVALS = [1, 3, 7, 14, 30]; // 天
  function viewWords() {
    let q = '', revealed = false;
    const due = () => words.filter((w) => w.meaning && (w.due || 0) <= Date.now());
    const reviewBox = h('section', { class: 'review', 'aria-live': 'polite' });
    const listBox = h('ul', { class: 'wlist' });
    function drawReview() {
      const list = due(), w = list[0];
      reviewBox.replaceChildren(h('h2', { text: '今天的複習' }));
      if (!words.some((x) => x.meaning)) { add(reviewBox, h('p', { class: 'soft', text: '還沒有可以複習的字。記單字時填上「中文意思」，就會依照記憶曲線出現在這裡。' })); return; }
      if (!w) { const next = words.filter((x) => x.meaning).sort((a, b) => a.due - b.due)[0]; add(reviewBox, h('p', { text: '今天的份都複習完了！' }), next ? h('p', { class: 'soft', text: '下一次複習：' + fmtDate(next.due) }) : null); return; }
      add(reviewBox, 
        h('small', { text: '還有 ' + list.length + ' 個' }),
        h('div', { class: 'q', lang: 'ja', text: w.kanji || w.kana }),
        w.kanji ? h('div', { class: revealed ? '' : 'soft', lang: 'ja', text: revealed ? w.kana : '讀音？' }) : null,
        revealed ? h('h3', { text: w.meaning }) : null,
        h('div', { class: 'row wrap', style: 'justify-content:center' },
          h('button', { type: 'button', class: 'ghost', onclick: () => speak(w.kanji || w.kana) }, '發音'),
          revealed ? [
            h('button', { type: 'button', class: 'danger', onclick: () => grade(w, false) }, '忘了'),
            h('button', { type: 'button', class: 'primary', onclick: () => grade(w, true) }, '記得')]
            : h('button', { type: 'button', class: 'primary', onclick: () => { revealed = true; drawReview(); } }, '看答案')));
    }
    function grade(w, ok) {
      w.level = ok ? Math.min((w.level || 0) + 1, INTERVALS.length - 1) : 0;
      w.due = Date.now() + INTERVALS[ok ? w.level : 0] * 864e5 - 36e5; // 提早一小時，隔天同時段就會出現
      saveWords(); revealed = false; drawReview(); drawList();
    }
    function drawList() {
      const k = q.trim().toLowerCase();
      const shown = words.filter((w) => !k || [w.kana, w.kanji, w.meaning, w.note].some((v) => (v || '').toLowerCase().includes(k)));
      listBox.replaceChildren(...(shown.length ? shown.map((w) => h('li', {},
        h('div', {},
          h('span', { class: 'jp', lang: 'ja', text: w.kanji || w.kana }), ' ', w.kanji ? h('span', { lang: 'ja', class: 'soft', text: w.kana }) : null,
          h('div', { text: w.meaning || '（還沒填意思）', class: w.meaning ? '' : 'soft' }),
          h('small', { text: [w.note, w.meaning ? '下次複習 ' + fmtDate(w.due) : ''].filter(Boolean).join('・') })),
        h('div', { class: 'acts' },
          h('button', { type: 'button', class: 'ghost', onclick: () => speak(w.kanji || w.kana) }, '發音'),
          h('button', { type: 'button', class: 'ghost', onclick: () => openWordPanel(w) }, '編輯'),
          h('button', { type: 'button', class: 'danger', onclick: async () => { if (await ask('要刪除「' + (w.kanji || w.kana) + '」嗎？', '刪除', true)) { words = words.filter((x) => x !== w); saveWords(); drawList(); drawReview(); } } }, '刪除'))))
        : [h('li', {}, h('p', { class: 'soft', text: words.length ? '找不到符合的字。' : '單字本還是空的。散步時看到招牌、路標上的字，按「記單字」把它記下來吧。' }))]));
    }
    view.append(h('div', { class: 'wrap-page' },
      h('h1', { text: '單字本' }),
      h('div', { class: 'words-grid' }, reviewBox,
        h('section', {},
          h('div', { class: 'row', style: 'margin-bottom:10px' },
            h('input', { type: 'search', placeholder: '搜尋讀音、漢字、意思或備註', 'aria-label': '搜尋單字', oninput: (e) => { q = e.target.value; drawList(); } }),
            h('button', { type: 'button', class: 'primary', onclick: () => openWordPanel() }, '＋ 新增')),
          h('p', { class: 'soft', text: '共 ' + words.length + ' 個字。複習間隔大約是 1、3、7、14、30 天：記得就拉長，忘了就從頭開始。' }),
          listBox))));
    drawReview(); drawList();
  }

  /* ---------- 見聞頁 ---------- */
  function viewNotes() {
    let filter = settings.notesFilter && (settings.notesFilter === 'all' || findRoute(settings.notesFilter)) ? settings.notesFilter : 'all';
    const grid = h('div', { class: 'notes-grid' });
    const routesWith = allRoutes().filter((r) => notes.some((n) => n.routeId === r.id));
    const sel = h('select', { 'aria-label': '選擇路線', onchange: (e) => { filter = e.target.value; settings.notesFilter = filter; saveSettings(); draw(); } },
      h('option', { value: 'all', text: '全部路線' }), routesWith.map((r) => h('option', { value: r.id, text: r.name })));
    sel.value = filter;
    function bigView(n) {
      const img = h('img', { class: 'note-big', alt: n.memo || '見聞截圖' });
      photos.get(n.id).then((u) => { if (u) img.src = u; });
      const d = h('dialog', { class: 'imgdlg wide' }, img, n.memo ? h('p', { text: n.memo }) : null, h('small', { text: fmtTime(n.created) + '・' + placeText(n) }),
        h('div', { class: 'row end' }, h('button', { type: 'button', class: 'ghost', onclick: () => d.close() }, '關閉'), h('button', { type: 'button', class: 'primary', onclick: () => { d.close(); goToNote(n); } }, '回到這裡')));
      d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
    }
    function draw() {
      const list = notes.filter((n) => filter === 'all' || n.routeId === filter);
      if (!list.length) { put(grid, h('p', { class: 'soft', text: notes.length ? '這條路線還沒有見聞。' : '還沒有見聞。散步時看到有趣的東西，用街景截圖後在散步頁按 Ctrl+V 貼上，或按「見聞」，就會記在這裡，連同當下的位置。' })); return; }
      put(grid, list.map((n) => {
        const r = findRoute(n.routeId);
        const pic = h('button', { type: 'button', class: 'note-pic' + (n.hasPhoto ? '' : ' empty'), 'aria-label': '放大看', onclick: () => n.hasPhoto && bigView(n) }, n.hasPhoto ? null : h('span', { text: '沒有圖片' }));
        if (n.hasPhoto) photos.get(n.id).then((u) => { if (u) pic.style.backgroundImage = 'url("' + u + '")'; });
        return h('article', { class: 'note-card' + (r ? ' t-' + r.theme : '') }, pic,
          h('div', { class: 'body' },
            n.memo ? h('p', { class: 'memo', text: n.memo }) : null,
            h('small', { text: fmtTime(n.created) + '・' + (r ? r.name : n.routeName + '（已刪除）') }),
            h('small', { class: 'soft', text: placeText(n) }),
            h('div', { class: 'acts' },
              h('button', { type: 'button', class: 'accent', disabled: !r, onclick: () => goToNote(n) }, '回到這裡'),
              h('button', { type: 'button', class: 'ghost', onclick: () => noteDialog(null, null, n) }, '編輯'),
              h('button', { type: 'button', class: 'danger', onclick: async () => {
                if (await ask('要刪除這則見聞嗎？圖片也會一起刪除。', '刪除', true)) { notes = notes.filter((x) => x !== n); saveNotes(); await photos.del(n.id); draw(); }
              } }, '刪除'))));
      }));
    }
    view.append(h('div', { class: 'wrap-page' },
      h('div', { class: 'row wrap', style: 'justify-content:space-between;align-items:end' },
        h('div', {}, h('h1', { text: '途中見聞' }), h('p', { class: 'soft', text: '共 ' + notes.length + ' 則。按「回到這裡」會打開那條路線，站回當時的位置和視角。' })),
        routesWith.length > 1 ? sel : null),
      grid));
    draw();
  }

  /* ---------- 匯入 ---------- */
  function viewImport() {
    const editorBox = h('section', { class: 'panel editor', hidden: true, id: 'editor' });
    const errBox = h('p', { class: 'err', role: 'alert' });
    async function handle(file, kind) {
      errBox.textContent = '';
      try {
        const text = await readFile(file, kind === 'kml' ? RF.LIMITS.kmlBytes : RF.LIMITS.jsonBytes);
        const route = kind === 'kml' || /<kml[\s>]/i.test(text.slice(0, 2000)) ? RF.parseKml(text) : RF.parseJsonRoute(text);
        openEditor(route, editorBox);
      } catch (e) { errBox.textContent = e.message || '匯入失敗，請確認檔案後再試一次。'; }
    }
    const fileBox = (kind, accept, label) => {
      const input = h('input', { type: 'file', accept, class: 'visually-hidden', id: 'f-' + kind, onchange: (e) => { handle(e.target.files[0], kind); e.target.value = ''; } });
      const drop = h('div', { class: 'drop' }, h('span', { text: '把檔案拖到這裡，或' }), h('label', { class: 'btn primary', for: 'f-' + kind, style: 'display:inline-flex;justify-self:center' }, label), input);
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handle(e.dataTransfer.files[0], kind); });
      return drop;
    };
    const sample = JSON.stringify(RF.SAMPLE, null, 2);
    view.append(h('div', { class: 'wrap-page' },
      h('h1', { text: '加入新路線' }),
      h('p', { text: '有兩種方法。不管用哪一種，匯入後都會先讓你檢查內容、選主題、補日文名，確認後才加進路線列表。' }),
      errBox,
      editorBox,
      h('div', { class: 'cols' },
        h('section', { class: 'panel' },
          h('h2', { text: '方法一：從 Google 我的地圖（推薦）' }),
          h('p', { class: 'soft', text: '在地圖上點一點就好，不用自己查座標。' }),
          h('ol', { class: 'steps' },
            h('li', {}, '打開 ', ext('https://www.google.com/maps/d/', 'Google 我的地圖'), '，按「建立新地圖」。'),
            h('li', { text: '用「畫線」工具選「步行路線」，從起點一路點到終點，畫出散步路線。' }),
            h('li', { text: '用「新增標記」在每個景點放一個標記：標題填中文名稱，說明欄的第一行可以填日文名稱（例如「長谷寺」），匯入時會自動帶入。' }),
            h('li', { text: '標記的先後順序就是景點順序。' }),
            h('li', { text: '按地圖名稱旁的「⋮」→「匯出至 KML/KMZ」，勾選「匯出為 KML 而非 KMZ」後下載。' }),
            h('li', { text: '把下載的 .kml 檔丟到下面。' })),
          fileBox('kml', '.kml,application/vnd.google-earth.kml+xml,application/xml,text/xml', '選擇 KML 檔')),
        h('section', { class: 'panel' },
          h('h2', { text: '方法二：上傳路線 JSON' }),
          h('p', { class: 'soft', text: '適合已經整理好的路線，或之前從這裡「匯出」的路線檔。內建的鎌倉路線也是這個格式。' }),
          fileBox('json', '.json,application/json', '選擇 JSON 檔'),
          h('details', {},
            h('summary', { text: '路線 JSON 的格式說明' }),
            h('ul', {},
              h('li', { text: 'name：路線名稱（必填）' }),
              h('li', { text: 'theme：red＝街景、green＝山林、blue＝海邊（匯入時也可以再選）' }),
              h('li', { text: 'path：路線座標 [[緯度, 經度], ...]，可省略，省略時會用景點依序連線' }),
              h('li', { text: 'spots：景點清單。每個景點有 name（中文名）、lat、lng（必填），nameJa（日文名）、reading（讀音假名）、wiki（日文維基條目名稱）、pov（街景視角 heading 0–360、pitch）選填' })),
            h('p', { class: 'soft', text: '基於安全，檔案只會被當成資料：只讀上面這些欄位，其他內容和任何網址都會被忽略；維基只會連到日文維基百科。' }),
            h('pre', { text: sample }),
            h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { type: 'button', class: 'ghost', onclick: () => exportDialog('路線範本', 'my-route.json', sample) }, '複製範本')))))));
  }

  function openEditor(route, box) {
    const draft = JSON.parse(JSON.stringify(route));
    const nameIn = h('input', { maxlength: RF.LIMITS.name, required: true }); nameIn.value = draft.name;
    const descIn = h('input', { maxlength: RF.LIMITS.desc, placeholder: '一句話介紹（選填）' }); descIn.value = draft.description || '';
    const preview = h('div', { class: 'preview t-' + draft.theme });
    const themeName = 'theme-' + Math.random().toString(36).slice(2, 7);
    const themePick = h('fieldset', {}, h('legend', { text: '主題（必選）' }), h('div', { class: 'theme-pick' },
      Object.entries(RF.THEMES).map(([k, t]) => {
        const r = h('input', { type: 'radio', name: themeName, value: k, onchange: () => { draft.theme = k; preview.className = 'preview t-' + k; } });
        r.checked = route.theme === k && !!route._themePicked;
        if (r.checked) preview.className = 'preview t-' + k;
        return h('label', { class: 't-' + k }, r, h('span', { class: 'dot' }), t.label + '（' + { red: '紅', green: '綠', blue: '藍' }[k] + '）');
      })));
    const pathFromSpots = draft.path.length === draft.spots.length && draft.spots.every((x, i) => x.lat === draft.path[i][0] && x.lng === draft.path[i][1]);
    const rows = h('div', { class: 'spotrows' });
    const err = h('p', { class: 'err', role: 'alert' });
    function drawPreview() { preview.replaceChildren(routeArt(Object.assign({}, draft, { id: '__draft' }), 600, 260)); }
    function drawRows() {
      rows.replaceChildren(...draft.spots.map((sp, i) => {
        const f = (key, label, max, ja) => { const inp = h('input', { maxlength: max, lang: ja ? 'ja' : null, 'aria-label': '第 ' + (i + 1) + ' 個景點的' + label }); inp.value = sp[key] || ''; inp.addEventListener('input', () => { sp[key] = inp.value; }); return h('label', {}, label, inp); };
        const rd = f('reading', '讀音（可打拼音）', RF.LIMITS.reading, true);
        if (hasWK()) wanakana.bind(rd.querySelector('input'), { IMEMode: 'toHiragana' });
        return h('div', { class: 'spotrow' }, h('span', { class: 'n', text: String(i + 1) }),
          f('name', '中文名', RF.LIMITS.name), f('nameJa', '日文名', RF.LIMITS.name, true), rd, f('wiki', '日文維基條目', RF.LIMITS.wiki, true),
          h('button', { type: 'button', class: 'ghost', 'aria-label': '刪除第 ' + (i + 1) + ' 個景點', onclick: () => { if (draft.spots.length > 1) { draft.spots.splice(i, 1); if (pathFromSpots) draft.path = draft.spots.map((x) => [x.lat, x.lng]); drawRows(); drawPreview(); } else toast('至少要留 1 個景點。'); } }, '刪除'));
      }));
    }
    box.hidden = false;
    put(box,
      h('h2', { text: '檢查新路線' }),
      h('p', { class: 'soft', text: '路線全長約 ' + fmtKm(routeLength(draft)) + '、' + draft.path.length + ' 個座標點、' + draft.spots.length + ' 個景點。日文名和讀音可以之後再補，讀音會用在抵達時的語音。' }),
      preview,
      h('label', {}, '路線名稱', nameIn), themePick, h('label', {}, '介紹', descIn),
      h('h3', { text: '景點' }), rows, err,
      h('div', { class: 'row end wrap' },
        h('button', { type: 'button', class: 'ghost', onclick: () => { box.hidden = true; box.replaceChildren(); } }, '取消'),
        h('button', { type: 'button', class: 'primary', onclick: () => {
          err.textContent = '';
          if (!box.querySelector('input[type=radio]:checked')) { err.textContent = '請選擇路線主題：街景（紅）、山林（綠）或海邊（藍）。'; return; }
          try {
            draft.name = nameIn.value; draft.description = descIn.value;
            const clean = RF.validateRoute(draft);
            imported.push(clean);
            if (!saveImported()) { imported.pop(); err.textContent = '瀏覽器空間不足，沒辦法存下這條路線。請先匯出備份並刪除不用的路線。'; return; }
            toast('已加入路線「' + clean.name + '」。'); location.hash = '#home';
          } catch (e) { err.textContent = e.message; }
        } }, '加入路線')));
    drawRows(); drawPreview();
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ---------- 設定 ---------- */
  function parsePlaylist(v) {
    const m = String(v).trim().match(/^(?:https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?playlist\/|spotify:playlist:)([A-Za-z0-9]{22})(?:[?#].*)?$/);
    return m ? m[1] : null;
  }
  function viewSetup() {
    // Google 地圖金鑰
    const keyIn = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'AIza 開頭的金鑰', 'aria-label': 'Google 地圖金鑰' }); keyIn.value = settings.mapsKey;
    const keyStatus = h('p', { class: 'soft', text: settings.mapsKey ? '已設定金鑰（只存在這台瀏覽器）。' : '還沒設定，散步頁會使用示意地圖。' });
    // 播放清單
    const plName = h('input', { placeholder: '名稱，例如：湘南海邊', maxlength: 40, 'aria-label': '播放清單名稱' });
    const plUrl = h('input', { placeholder: 'https://open.spotify.com/playlist/…', 'aria-label': 'Spotify 播放清單連結' });
    const plList = h('ul', { class: 'wlist' });
    const drawPl = () => plList.replaceChildren(...settings.playlists.map((p, i) => h('li', {}, h('div', {}, h('b', { text: p.name }), h('br'), h('small', { text: 'playlist/' + p.id })),
      h('div', { class: 'acts' }, h('button', { type: 'button', class: 'danger', onclick: () => { settings.playlists.splice(i, 1); saveSettings(); drawPl(); } }, '移除')))));
    drawPl();
    const backupErr = h('p', { class: 'err', role: 'alert' });

    view.append(h('div', { class: 'wrap-page' }, h('h1', { text: '設定' }),
      h('div', { class: 'cols' },
        h('section', { class: 'panel' },
          h('h2', { text: 'Google 地圖金鑰' }),
          h('p', { text: '金鑰只存在這台瀏覽器，不會寫進程式碼，也不會放進備份檔。換電腦時要重新輸入。' }),
          h('div', { class: 'row' }, keyIn, h('button', { type: 'button', class: 'ghost', onclick: (e) => { keyIn.type = keyIn.type === 'password' ? 'text' : 'password'; e.target.textContent = keyIn.type === 'password' ? '顯示' : '隱藏'; } }, '顯示')),
          h('div', { class: 'row wrap' },
            h('button', { type: 'button', class: 'primary', onclick: () => {
              const v = keyIn.value.trim();
              if (!/^[A-Za-z0-9_-]{30,60}$/.test(v)) { toast('金鑰格式看起來不對。Google 地圖金鑰通常是 AIza 開頭、39 個字元，請重新複製一次。'); return; }
              settings.mapsKey = v; saveSettings(); keyStatus.textContent = '已儲存。打開任一條路線就會改用 Google 地圖與街景。'; toast('金鑰已儲存。');
            } }, '儲存'),
            h('button', { type: 'button', class: 'ghost', onclick: () => { settings.mapsKey = ''; keyIn.value = ''; saveSettings(); keyStatus.textContent = '已清除，散步頁會使用示意地圖。'; } }, '清除')),
          keyStatus,
          h('details', {}, h('summary', { text: '怎麼申請、怎麼保護金鑰（一定要做）' }),
            h('ol', { class: 'steps' },
              h('li', {}, '到 ', ext('https://console.cloud.google.com/google/maps-apis/credentials', 'Google Cloud 憑證頁'), ' 建立 API 金鑰。'),
              h('li', { text: '應用程式限制：選「網站」，只加入這個網站的網址（例如 https://你的網址/*）。' }),
              h('li', { text: 'API 限制：只勾選「Maps JavaScript API」。街景也包含在裡面。' }),
              h('li', { text: '配額：在「API 和服務 › Maps JavaScript API › 配額」把每日地圖載入次數設成免費額度以內（例如每天 300 次）。' }),
              h('li', { text: '建議另外設定預算快訊，超過 1 美元就寄信通知。' })))),
        h('section', { class: 'panel' },
          h('h2', { text: '音樂（Spotify 播放清單）' }),
          h('p', { text: '在 Spotify 播放清單按「分享 › 複製播放清單連結」，貼到這裡。散步頁按「音樂」就能選擇播放。' }),
          h('label', {}, '名稱', plName), h('label', {}, '連結', plUrl),
          h('button', { type: 'button', class: 'primary', onclick: () => {
            const id = parsePlaylist(plUrl.value);
            if (!id) { toast('看不懂這個連結。請貼 Spotify 播放清單的分享連結（open.spotify.com/playlist/ 開頭）。'); return; }
            if (settings.playlists.length >= 30) { toast('最多 30 個播放清單。'); return; }
            settings.playlists.push({ name: RF.cleanText(plName.value, 40) || '播放清單 ' + (settings.playlists.length + 1), id });
            saveSettings(); plName.value = plUrl.value = ''; drawPl(); toast('已加入。');
          } }, '加入播放清單'),
          plList,
          h('p', { class: 'soft', text: '目前是簡單版：用 Spotify 官方的嵌入播放器，不需要任何金鑰。登入 Spotify Premium 可以聽完整歌曲。' })),
        h('section', { class: 'panel' },
          h('h2', { text: '備份' }),
          h('p', { text: '資料只存在這個瀏覽器裡。換電腦、換手機，或怕 Safari 清掉資料時，用備份檔搬過去。' }),
          h('p', { class: 'soft', text: settings.lastBackup ? '上次備份：' + new Date(settings.lastBackup).toLocaleDateString('zh-TW') : '還沒有備份過。' }),
          h('div', { class: 'row wrap' },
            h('button', { type: 'button', class: 'primary', onclick: exportBackup }, '匯出備份'),
            h('label', { class: 'btn ghost', for: 'backup-in' }, '匯入備份'),
            h('input', { type: 'file', id: 'backup-in', accept: '.json,application/json', class: 'visually-hidden', onchange: async (e) => {
              backupErr.textContent = '';
              try { const n = await importBackup(await readFile(e.target.files[0], 60e6)); toast('已匯入：' + n.routes + ' 條路線、' + n.words + ' 個單字、' + n.notes + ' 則見聞。'); render(); }
              catch (err) { backupErr.textContent = err.message; }
              e.target.value = '';
            } })),
          backupErr,
          h('p', { class: 'soft', text: '匯入備份是「合併」：同一條路線、同一個單字會用備份裡的版本，其他資料保留。備份檔不含金鑰。' }),
          h('hr', { style: 'border:0;border-top:1px solid var(--line);width:100%' }),
          h('button', { type: 'button', class: 'danger', onclick: async () => {
            if (await ask('要清除這個瀏覽器裡的所有資料嗎？匯入的路線、進度、單字、金鑰和設定都會刪除，無法復原。建議先匯出備份。', '全部清除', true)) {
              Object.values(K).forEach((k) => { try { localStorage.removeItem(k); } catch { /* 忽略 */ } }); wipeImages();
              location.hash = '#home'; location.reload();
            }
          } }, '清除所有資料')))));
  }

  async function exportBackup() {
    const { mapsKey, ...safeSettings } = settings; // 備份不含金鑰
    const data = { format: 'jp-walk-backup', version: 1, exportedAt: new Date().toISOString(), routes: imported, progress, words, settings: safeSettings, covers: await covers.all(), notes, photos: await photos.all() };
    settings.lastBackup = Date.now(); saveSettings();
    const d = new Date(), stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    exportDialog('匯出備份', 'walk-backup-' + stamp + '.json', JSON.stringify(data));
  }

  async function importBackup(text) {
    let data; try { data = JSON.parse(text); } catch { throw new Error('看不懂這個備份檔（JSON 格式有錯）。請確認是從這裡匯出的備份。'); }
    if (!data || data.format !== 'jp-walk-backup') {
      if (data && (data.format === RF.FORMAT || data.spots)) throw new Error('這是路線檔，不是備份檔。請到「匯入」頁加入路線。');
      throw new Error('這不是本網站的備份檔。');
    }
    if (data.version !== 1) throw new Error('備份檔版本不相容（只支援第 1 版）。');
    const okId = (v) => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,47}$/.test(v);
    const builtinIds = new Set(builtin.map((r) => r.id));
    let nR = 0, nW = 0;
    for (const r of (Array.isArray(data.routes) ? data.routes : []).slice(0, 200)) {
      try { const c = RF.validateRoute(r, { keepId: true }); if (builtinIds.has(c.id)) continue; imported = imported.filter((x) => x.id !== c.id); imported.push(c); nR++; } catch { /* 略過壞掉的路線 */ }
    }
    if (data.progress && typeof data.progress === 'object') for (const [id, p] of Object.entries(data.progress)) {
      if (!okId(id) || !p || typeof p !== 'object') continue;
      const pos = Array.isArray(p.pos) && p.pos.length === 2 && p.pos.every(Number.isFinite) && Math.abs(p.pos[0]) <= 90 && Math.abs(p.pos[1]) <= 180 ? p.pos : null;
      progress[id] = { visited: (Array.isArray(p.visited) ? p.visited : []).filter(okId).slice(0, 500), s: Number.isFinite(p.s) ? p.s : 0, pos, pov: null, target: null, updated: Number.isFinite(p.updated) ? p.updated : 0 };
    }
    for (const w of (Array.isArray(data.words) ? data.words : []).slice(0, 20000)) {
      if (!w || typeof w !== 'object') continue;
      const kana = RF.cleanText(w.kana, 80); if (!kana) continue;
      const id = typeof w.id === 'string' && /^[\w-]{1,40}$/.test(w.id) ? w.id : RF.newId('w-');
      const clean = { id, kana, kanji: RF.cleanText(w.kanji, 80), meaning: RF.cleanText(w.meaning, 120), note: RF.cleanText(w.note, 200),
        level: Number.isInteger(w.level) ? Math.max(0, Math.min(INTERVALS.length - 1, w.level)) : 0,
        due: Number.isFinite(w.due) ? w.due : Date.now(), created: Number.isFinite(w.created) ? w.created : Date.now(), routeId: okId(w.routeId) ? w.routeId : null };
      words = words.filter((x) => x.id !== id); words.push(clean); nW++;
    }
    words.sort((a, b) => b.created - a.created);
    const st = data.settings || {};
    if (Array.isArray(st.playlists)) for (const p of st.playlists.slice(0, 30)) {
      if (p && typeof p.id === 'string' && /^[A-Za-z0-9]{22}$/.test(p.id) && !settings.playlists.some((x) => x.id === p.id)) settings.playlists.push({ id: p.id, name: RF.cleanText(p.name, 40) || '播放清單' });
    }
    saveImported(); saveProgress(); saveWords(); saveSettings();
    let nN = 0;
    for (const n of (Array.isArray(data.notes) ? data.notes : []).slice(0, 5000)) {
      if (!n || typeof n !== 'object' || typeof n.id !== 'string' || !/^n-[\w]{1,40}$/.test(n.id)) continue;
      const lat = Number(n.lat), lng = Number(n.lng); if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) continue;
      const pov = n.pov && Number.isFinite(n.pov.heading) ? { heading: n.pov.heading % 360, pitch: Math.max(-90, Math.min(90, Number(n.pov.pitch) || 0)) } : null;
      const clean = { id: n.id, routeId: okId(n.routeId) ? n.routeId : '', routeName: RF.cleanText(n.routeName, 60), lat, lng, pov,
        spotId: okId(n.spotId) ? n.spotId : null, spotName: RF.cleanText(n.spotName, 60), spotDist: Number.isFinite(n.spotDist) ? n.spotDist : 0,
        memo: cleanMemo(n.memo), created: Number.isFinite(n.created) ? n.created : Date.now(), hasPhoto: false };
      if (data.photos && typeof data.photos[n.id] === 'string') clean.hasPhoto = await photos.fromDataUrl(n.id, data.photos[n.id]);
      notes = notes.filter((x) => x.id !== n.id); notes.push(clean); nN++;
    }
    notes.sort((a, b) => b.created - a.created); saveNotes();
    const known = new Set(allRoutes().map((r) => r.id));
    if (data.covers && typeof data.covers === 'object') for (const [id, u] of Object.entries(data.covers).slice(0, 200)) if (okId(id) && known.has(id)) await covers.fromDataUrl(id, u);
    return { routes: nR, words: nW, notes: nN };
  }

  /* ---------- 啟動 ---------- */
  async function init() {
    try {
      const res = await fetch('routes/kamakura-enoden.json', { credentials: 'same-origin' });
      if (!res.ok) throw new Error(String(res.status));
      builtin = [RF.validateRoute(await res.json(), { keepId: true })];
    } catch {
      builtinError = '內建的鎌倉路線載入失敗。請確認是用網址開啟網站（不是直接雙擊檔案），然後重新整理。';
    }
    window.addEventListener('hashchange', render);
    render();
  }
  init();
})();
