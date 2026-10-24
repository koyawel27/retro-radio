/* dc-lite.js — minimal offline renderer for the exported Claude Design
   canvas sources (designs/source/*.dc.html). Supports exactly the subset
   those files use: {{dotted.path}} holes, <sc-if value>, <sc-for list as>,
   <dc-import name> (sibling component, attributes become props), and a
   `class Component extends DCLogic { renderVals() }` script.
   Usage (browser): window.DCLite.render(fileName, files) -> HTMLElement,
   where `files` maps "Name.dc.html" -> source text. */
(function () {
  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState() {}
    forceUpdate() {}
  }

  const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  const WHOLE = /^\{\{\s*([^}]+?)\s*\}\}$/;

  function lookup(path, scope) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (path === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    if (/^'.*'$|^".*"$/.test(path)) return path.slice(1, -1);
    let v = scope;
    for (const k of path.split('.')) {
      if (v == null) return undefined;
      v = v[k];
    }
    return v;
  }

  function resolve(text, scope) {
    const m = WHOLE.exec(text);
    if (m) return lookup(m[1], scope);
    return text.replace(HOLE, (_, p) => {
      const v = lookup(p, scope);
      return v == null ? '' : String(v);
    });
  }

  const cache = {};
  function parse(name, files) {
    if (cache[name]) return cache[name];
    const src = files[name];
    if (src == null) throw new Error('dc-lite: missing file ' + name);
    const doc = new DOMParser().parseFromString(src, 'text/html');
    const root = doc.querySelector('x-dc');
    const script = doc.querySelector('script[data-dc-script]');
    const Component = new Function('DCLogic', script.textContent + '\nreturn Component;')(DCLogic);
    cache[name] = { root, Component };
    return cache[name];
  }

  const camel = s => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

  function renderChildren(node, scope, out, files) {
    node.childNodes.forEach(ch => renderNode(ch, scope, out, files));
  }

  function renderNode(node, scope, out, files) {
    if (node.nodeType === 3) {
      out.appendChild(document.createTextNode(resolve(node.textContent, scope) ?? ''));
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.localName;
    if (tag === 'helmet') return;
    if (tag === 'sc-if') {
      if (resolve(node.getAttribute('value') || '', scope)) renderChildren(node, scope, out, files);
      return;
    }
    if (tag === 'sc-for') {
      const list = resolve(node.getAttribute('list') || '', scope) || [];
      const as = node.getAttribute('as') || 'item';
      list.forEach((item, i) => renderChildren(node, Object.assign({}, scope, { [as]: item, $index: i }), out, files));
      return;
    }
    if (tag === 'dc-import') {
      const props = {};
      for (const a of node.attributes) {
        if (a.name === 'name' || a.name.startsWith('hint-')) continue;
        props[camel(a.name)] = resolve(a.value, scope);
      }
      out.appendChild(renderFile(node.getAttribute('name') + '.dc.html', files, props));
      return;
    }
    const el = document.createElementNS(node.namespaceURI, node.localName);
    for (const a of node.attributes) {
      const v = resolve(a.value, scope);
      if (v === undefined || v === null || v === false) continue;
      el.setAttribute(a.name, String(v));
    }
    renderChildren(node, scope, el, files);
    out.appendChild(el);
  }

  function renderFile(name, files, props) {
    const { root, Component } = parse(name, files);
    const inst = new Component(props || {});
    const vals = inst.renderVals ? inst.renderVals() : {};
    const frag = document.createElement('div');
    frag.style.display = 'contents';
    renderChildren(root, vals, frag, files);
    return frag;
  }

  window.DCLite = { render: (name, files, props) => renderFile(name, files, props) };
})();
