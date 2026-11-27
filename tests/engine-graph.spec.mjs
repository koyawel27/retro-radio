/* Engine purity gate (skin-evolution Phase 1, ENGINE-CONVENTIONS.md):
   every file in app/js/engine/ must stay free of page access and of UI
   imports. Node-level (no browser page): reads the sources, strips comments
   and string contents, then checks
     - imports: only ../state.js ../api.js ../proxy.js ../tz.js ../scan.js
       and sibling engine modules — never dom.js, render.js, the search.js
       shim, or anything under ui/ or skins/;
     - code: no getElementById / querySelector / document.body / classList /
       .textContent / innerHTML.
   checkEngineDir() is pure, so the self-test below proves the gate trips on
   planted violations in a scratch copy (never touching a real engine file). */
import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ENGINE = fileURLToPath(new URL('../app/js/engine/', import.meta.url));
const APPJS = resolve(ENGINE, '..');

const ALLOWED_TOP = new Set(['state.js', 'api.js', 'proxy.js', 'tz.js', 'scan.js']);
const FORBIDDEN_CODE = [
  /getElementById/, /querySelector/, /document\s*\.\s*body/, /classList/,
  /\.\s*textContent/, /innerHTML/,
];

/* drop comments; keep string delimiters but blank their contents, except
   import specifiers which are pulled out separately before blanking */
function stripComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; out += ' '; continue; }
    if (c === '"' || c === "'" || c === '`') {
      const q = c;
      out += q; i++;
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') { out += src[i] + (src[i + 1] || ''); i += 2; continue; }
        out += src[i]; i++;
      }
      out += q; i++;
      continue;
    }
    out += c; i++;
  }
  return out;
}

function blankStrings(code) {
  return code.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, m => m[0] + ' '.repeat(m.length - 2) + m[0]);
}

function importsOf(code) {
  const specs = [];
  const re = /\bimport\s*(?:[\w*{}\s,]+\s*from\s*)?(['"])([^'"]+)\1|\bimport\s*\(\s*(['"])([^'"]+)\3\s*\)|\bexport\s*[\w*{}\s,]+\s*from\s*(['"])([^'"]+)\5/g;
  let m;
  while ((m = re.exec(code))) specs.push(m[2] || m[4] || m[6]);
  return specs;
}

/* → array of "file: problem" strings (empty = clean) */
function checkEngineDir(dir, appJs) {
  const problems = [];
  for (const f of readdirSync(dir).filter(x => x.endsWith('.js'))) {
    const code = stripComments(readFileSync(join(dir, f), 'utf8'));
    for (const spec of importsOf(code)) {
      const target = resolve(dir, spec);
      const rel = relative(appJs, target).split(sep).join('/');
      const sibling = rel.startsWith('engine/') && !rel.slice(7).includes('/');
      if (!(sibling || ALLOWED_TOP.has(rel))) problems.push(`${f}: imports ${spec}`);
    }
    const bare = blankStrings(code);
    for (const re of FORBIDDEN_CODE) if (re.test(bare)) problems.push(`${f}: uses ${re.source}`);
  }
  return problems;
}

test('engine modules import no UI and touch no page (Phase 1 gate)', () => {
  const files = readdirSync(ENGINE).filter(x => x.endsWith('.js'));
  expect(files).toEqual(expect.arrayContaining(['player.js', 'snapshot.js', 'window.js', 'keys.js']));
  expect(checkEngineDir(ENGINE, APPJS)).toEqual([]);
});

test('the gate trips on planted violations (scratch copy)', () => {
  const root = mkdtempSync(join(tmpdir(), 'rr-graph-'));
  try {
    const dir = join(root, 'engine');
    mkdirSync(dir);
    for (const f of readdirSync(ENGINE).filter(x => x.endsWith('.js'))) copyFileSync(join(ENGINE, f), join(dir, f));
    expect(checkEngineDir(dir, root)).toEqual([]);

    const plants = {
      'p1.js': "import { el } from '../dom.js';\n",
      'p2.js': "import { renderList } from '../render.js';\n",
      'p3.js': "import { doSearch } from '../search.js';\n",
      'p4.js': "import x from '../skins/classic/lcd.js';\n",
      'p5.js': "export { y } from '../ui/stationlist.js';\n",
      'p6.js': "const m = import('../skins/deck/index.js');\n",
      'p7.js': "export const f = () => document.getElementById('lcd');\n",
      'p8.js': "export const f = n => n.classList.add('x');\n",
      'p9.js': "export const f = () => document.body;\n",
      'p10.js': "export const f = n => { n.textContent = 'a'; };\n",
      'p11.js': "export const f = n => { n.innerHTML = ''; };\n",
      'p12.js': "export const f = () => document.querySelector('x');\n",
    };
    for (const [name, src] of Object.entries(plants)) {
      writeFileSync(join(dir, name), src);
      const found = checkEngineDir(dir, root);
      expect(found.length, name).toBe(1);
      expect(found[0].startsWith(name + ':'), found[0]).toBe(true);
      rmSync(join(dir, name));
    }

    // comments and strings mentioning the names are fine; sibling engine
    // imports (engine/search.js is not the shim) are fine
    writeFileSync(join(dir, 'ok.js'),
      "/* dom.js classList innerHTML */\n// document.body.textContent\n" +
      "import { x } from './search.js';\nexport const s = 'querySelector';\n");
    expect(checkEngineDir(dir, root)).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

