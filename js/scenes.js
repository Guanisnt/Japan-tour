/* 三種主題的預設插畫（程式內建的固定 SVG，不含任何外部資源或使用者文字）。
 * 依路線 id 算出一個種子，讓同主題的不同路線有些微變化。 */
'use strict';
window.Scenes = (() => {
  function seedOf(str) { let h = 2166136261; for (const c of String(str)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { let s = seed || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; }; }
  const f = (n) => n.toFixed(1);

  function sea(r) {
    const sunX = 110 + r() * 200, isl = 470 + r() * 120;
    let waves = '';
    for (let i = 0; i < 9; i++) { const y = 300 + i * 17, x = r() * 700; waves += `<path d="M${f(x)} ${y} q 18 -7 36 0 t 36 0" stroke="#fff" stroke-opacity=".55" stroke-width="2" fill="none"/>`; }
    return `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9cc8e4"/><stop offset="1" stop-color="#f3e6cf"/></linearGradient>
<linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b82b4"/><stop offset="1" stop-color="#1f4f78"/></linearGradient></defs>
<rect width="800" height="450" fill="url(#s)"/>
<circle cx="${f(sunX)}" cy="120" r="46" fill="#fff4d6" opacity=".9"/>
<path d="M0 205 C120 170 230 185 330 200 L330 290 L0 290Z" fill="#7d9aa6" opacity=".55"/>
<path d="M${f(isl - 120)} 290 C${f(isl - 80)} 230 ${f(isl - 30)} 205 ${f(isl + 20)} 208 C${f(isl + 70)} 212 ${f(isl + 110)} 245 ${f(isl + 150)} 290Z" fill="#41604f"/>
<rect x="${f(isl + 8)}" y="160" width="8" height="52" fill="#e9e2d4"/><path d="M${f(isl + 2)} 160 h20 l-4 -12 h-12z" fill="#e9e2d4"/>
<rect y="285" width="800" height="165" fill="url(#w)"/>${waves}
<path d="M0 395 C200 380 420 388 800 372 L800 450 L0 450Z" fill="#e8d6b0"/>
<g transform="translate(${f(60 + r() * 120)} 344)"><rect width="150" height="34" rx="8" fill="#f1ead6"/><rect y="20" width="150" height="14" rx="4" fill="#2f6b4f"/>
<rect x="14" y="7" width="22" height="11" rx="2" fill="#5d7f93"/><rect x="46" y="7" width="22" height="11" rx="2" fill="#5d7f93"/><rect x="78" y="7" width="22" height="11" rx="2" fill="#5d7f93"/><rect x="110" y="7" width="22" height="11" rx="2" fill="#5d7f93"/></g>`;
  }

  function street(r) {
    let houses = '', x = -20;
    while (x < 820) {
      const w = 110 + r() * 60, h = 120 + r() * 50, top = 450 - 70 - h;
      houses += `<g><rect x="${f(x)}" y="${f(top)}" width="${f(w)}" height="${f(h)}" fill="#5a3b2a"/>
<path d="M${f(x - 14)} ${f(top + 4)} L${f(x + w / 2)} ${f(top - 38)} L${f(x + w + 14)} ${f(top + 4)}Z" fill="#2b2522"/>
<rect x="${f(x + 10)}" y="${f(top + 26)}" width="${f(w - 20)}" height="${f(h * 0.45)}" fill="#8a6142"/>`;
      for (let k = x + 16; k < x + w - 14; k += 9) houses += `<rect x="${f(k)}" y="${f(top + 26)}" width="2.5" height="${f(h * 0.45)}" fill="#3e2a1e"/>`;
      if (r() > 0.35) houses += `<ellipse cx="${f(x + w - 22)}" cy="${f(top + 20)}" rx="9" ry="13" fill="#d8452c"/><rect x="${f(x + w - 26)}" y="${f(top + 5)}" width="8" height="3" fill="#2b2522"/>`;
      houses += '</g>'; x += w + 18;
    }
    const px = 300 + r() * 260;
    return `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2b38a"/><stop offset="1" stop-color="#f6e3c8"/></linearGradient></defs>
<rect width="800" height="450" fill="url(#s)"/>
<circle cx="${f(120 + r() * 120)}" cy="90" r="38" fill="#fff1dc" opacity=".85"/>
<g fill="#b9735b" opacity=".7"><rect x="${f(px)}" y="70" width="44" height="160"/>
${[0, 1, 2, 3, 4].map((i) => `<path d="M${f(px - 34 + i * 4)} ${80 + i * 32} h${112 - i * 8} l-14 -12 h${-84 + i * 8}z"/>`).join('')}<rect x="${f(px + 20)}" y="30" width="4" height="44"/></g>
${houses}
<rect y="380" width="800" height="70" fill="#a9927a"/><path d="M0 410 H800" stroke="#8c7660" stroke-width="2"/>`;
  }

  function forest(r) {
    const ridge = (y, amp, col, op) => {
      let d = `M0 ${y}`; for (let x = 0; x <= 800; x += 80) d += ` L${x} ${f(y - r() * amp)}`;
      return `<path d="${d} L800 450 L0 450Z" fill="${col}" opacity="${op}"/>`;
    };
    let trees = '';
    for (let i = 0; i < 16; i++) {
      const x = r() * 800, s = 0.6 + r() * 0.8, y = 400 + r() * 30;
      trees += `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})"><rect x="-4" y="-10" width="8" height="24" fill="#3b2b20"/>
<path d="M0 -120 L34 -50 L18 -50 L44 -10 L-44 -10 L-18 -50 L-34 -50Z" fill="#2f5a3a"/></g>`;
    }
    return `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe2d6"/><stop offset="1" stop-color="#f1eee2"/></linearGradient></defs>
<rect width="800" height="450" fill="url(#s)"/>
<path d="M${f(380 + r() * 120)} 70 L${f(560 + r() * 80)} 260 L200 260Z" fill="#9fb3b0"/><path d="M${f(470)} 95 l30 34 l-14 -4 l-12 10 l-10 -12 l-16 8z" fill="#f4f6f2" opacity=".9"/>
${ridge(250, 50, '#7fa08a', 0.8)}${ridge(310, 60, '#5d8a69', 0.9)}
<rect y="300" width="800" height="40" fill="#f1eee2" opacity=".35"/>
${ridge(370, 40, '#456f51', 1)}${trees}
<path d="M360 450 C380 420 420 410 430 390" stroke="#d9c8a6" stroke-width="16" fill="none" stroke-linecap="round"/>`;
  }

  const cache = new Map();
  function url(theme, id) {
    const key = theme + '|' + id;
    if (!cache.has(key)) {
      const r = rng(seedOf(id));
      const body = theme === 'blue' ? sea(r) : theme === 'green' ? forest(r) : street(r);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice">${body}</svg>`;
      cache.set(key, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    }
    return cache.get(key);
  }
  return { url };
})();
