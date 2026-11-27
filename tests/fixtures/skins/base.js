/* Fake device skins for tests/skin-host.spec.mjs (served through page.route
   at /__fixtures/skins/*, never part of the app). makeSkin(id, over) returns
   a minimal VALID contract-1 skin with a canvas-free DOM; every call is
   recorded in window.__fx[id] so the spec can see what the host did. */
export function rec(id) {
  window.__fx = window.__fx || {};
  return (window.__fx[id] = window.__fx[id] || {
    mount: 0, unmount: 0, frame: 0, setMini: [], setDrawer: [], setFinish: [], states: 0,
  });
}

export function makeSkin(id, over = {}) {
  const r = rec(id);
  const skin = {
    id,
    label: id.toUpperCase(),
    contract: 1,
    finishes: [
      { id: 'one', label: 'ONE', vars: { '--fx-bg': 'rgb(10, 20, 30)' } },
      { id: 'two', label: 'TWO', vars: { '--fx-bg': 'rgb(200, 100, 50)' } },
    ],
    geometry: {
      full: { w: 480, h: 300, resize: 'none' },
      mini: { w: 400, h: 110 },
      drawer: { h: 200 },
      minFull: { w: 480, h: 300 },
    },
    mount(root, ctx) {
      r.mount++;
      const body = document.createElement('div');
      body.className = 'fx-body';
      body.dataset.fx = id;
      const play = document.createElement('button');
      play.textContent = 'PLAY';
      play.addEventListener('click', () => ctx.engine.toggle(), { signal: ctx.signal });
      const status = document.createElement('span');
      status.className = 'fx-status';
      status.textContent = ctx.engine.getState().statusText;
      body.append(play, status);
      root.appendChild(body);
      ctx.engine.subscribe(s => { r.states++; status.textContent = s.statusText; });
      r.ctx = ctx;
    },
    unmount() { r.unmount++; },
    setMini(on) { r.setMini.push(on); },
    setDrawer(open) { r.setDrawer.push(open); },
    setFinish(f) { r.setFinish.push(f); },
    keyContext() { return { listFocused: false, mini: false }; },
    ...over,
  };
  return skin;
}
