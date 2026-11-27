/* sim.js — fake player state for the concept previews.
   CONCEPT SIMULATION ONLY: no audio, no network, no app code. It only flips
   body[data-state] / body[data-icy] and paints canned text + a fake spectrum,
   so each skin can be judged in every transport state the real app has
   (audio.js FACEPLATE_STATE: standby | tuning | onair | nosignal). */
(() => {
  const STATES = ['standby', 'tuning', 'onair', 'nosignal'];
  const D = {
    station: 'KOSMOS FM', song: 'THE LOW TIDES — HARBOR LIGHTS',
    meta: 'AAC 128K · PT · 06:12',
    status: { standby: 'STANDBY', tuning: 'TUNING...', onair: 'ON AIR', nosignal: 'NO SIGNAL — RETRY 2/3' },
    state: { standby: 'STANDBY', tuning: 'TUNING', onair: 'ON AIR', nosignal: 'NO SIGNAL' },   // short lamp word
  };
  const body = document.body;
  const qs = new URLSearchParams(location.search);
  body.dataset.state = STATES.includes(qs.get('state')) ? qs.get('state') : 'onair';
  body.dataset.icy = qs.get('icy') === '0' ? '0' : '1';
  let elapsed = 42 * 60 + 10;

  /* ---- simulation bar ---- */
  const bar = document.createElement('div');
  bar.className = 'simbar';
  const mk = (tag, text) => { const e = document.createElement(tag); e.textContent = text; return e; };
  bar.append(mk('strong', 'CONCEPT SIMULATION'), mk('span', document.title + ' — no audio, canned data'));
  const sp = mk('span', ''); sp.className = 'sp'; bar.append(sp);
  const g1 = mk('span', ''); g1.className = 'grp'; g1.append(mk('span', 'state:'));
  const stateBtns = STATES.map(s => {
    const b = mk('button', s); b.onclick = () => { body.dataset.state = s; paint(); }; g1.append(b); return b;
  });
  const g2 = mk('span', ''); g2.className = 'grp';
  const icyBtn = mk('button', '');
  icyBtn.onclick = () => { body.dataset.icy = body.dataset.icy === '1' ? '0' : '1'; paint(); };
  g2.append(icyBtn);
  const back = mk('a', '← gallery'); back.href = 'index.html';
  bar.append(g1, g2, back);
  if (qs.get('bare') === '1') bar.style.display = 'none';   // export.mjs screenshots
  body.prepend(bar);

  /* ---- canned text bindings: [data-b="station|song|status|meta|clock|elapsed"] ---- */
  const p2 = n => String(n).padStart(2, '0');
  function paint() {
    const s = body.dataset.state, icy = body.dataset.icy === '1';
    stateBtns.forEach((b, i) => b.classList.toggle('on', STATES[i] === s));
    icyBtn.textContent = icy ? 'song title received: YES' : 'song title received: NO';
    const song = s === 'onair' && icy ? D.song : '';
    document.querySelectorAll('[data-b]').forEach(e => {
      const k = e.dataset.b;
      if (k === 'station') e.textContent = D.station;
      if (k === 'status') e.textContent = D.status[s];
      if (k === 'state') e.textContent = D.state[s];
      if (k === 'meta') e.textContent = D.meta;
      // on air with no title yet: the neutral wording "No song title received"
      // (never a claim about what the station will or will not send)
      if (k === 'song') { e.textContent = song || (s === 'onair' ? e.dataset.empty || '' : ''); e.classList.toggle('empty', !song); }
      if (k === 'ticker') e.textContent = D.station + (song ? '  ♪  ' + song : '') + '   ✦   ' + D.meta;
    });
    tick();
  }
  function tick() {
    const d = new Date();
    document.querySelectorAll('[data-b="clock"]').forEach(e => { e.textContent = p2(d.getHours()) + ':' + p2(d.getMinutes()); });
    const t = body.dataset.state === 'onair' ? elapsed : 0;
    const txt = body.dataset.state === 'onair' ? p2(Math.floor(t / 3600)) + ':' + p2(Math.floor(t / 60) % 60) + ':' + p2(t % 60) : '--:--:--';
    document.querySelectorAll('[data-b="elapsed"]').forEach(e => { e.textContent = txt; });
  }
  setInterval(() => { if (body.dataset.state === 'onair') elapsed++; tick(); }, 1000);

  /* ---- fake spectrum: canvas[data-viz="bars|mirror"] data-col="4" ---- */
  const cv = [...document.querySelectorAll('canvas[data-viz]')];
  function frame(now) {
    const on = body.dataset.state === 'onair';
    const t = now / 1000;
    let sum = 0;
    for (const c of cv) {
      const w = c.width = c.clientWidth, h = c.height = c.clientHeight;
      const g = c.getContext('2d');
      const cs = getComputedStyle(c);
      const fg = cs.getPropertyValue('--viz').trim() || '#3dff6e';
      const dim = cs.getPropertyValue('--viz-dim').trim() || fg;
      const col = Number(c.dataset.col) || 4, bw = Math.max(1, col - 2);
      const n = Math.floor(w / col), mirror = c.dataset.viz === 'mirror';
      for (let i = 0; i < n; i++) {
        const f = i / n;
        const v = on ? Math.max(0.04, (1 - f * 0.75) * (0.35 + 0.65 * Math.abs(Math.sin(t * (2.1 + (i % 7) * 0.37) + i * 1.7)))) : 0.03;
        sum += v;
        const bh = Math.max(1, Math.round(v * (mirror ? h / 2 : h)));
        g.fillStyle = on ? fg : dim;
        if (mirror) g.fillRect(i * col, Math.round(h / 2) - bh, bw, bh * 2);
        else g.fillRect(i * col, h - bh, bw, bh);
      }
      if (n) sum /= n;
    }
    // --lvl drives VU needles / lamps in skins that have them
    body.style.setProperty('--lvl', on ? (0.35 + 0.5 * Math.abs(Math.sin(t * 3.1)) * Math.abs(Math.sin(t * 1.3 + 1))).toFixed(3) : '0');
    requestAnimationFrame(frame);
  }
  paint();
  requestAnimationFrame(frame);
})();
