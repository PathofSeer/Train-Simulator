import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');
const SCRIPTS_DIR = path.join(ROOT, 'scripts');
const TESTS_DIR = path.join(ROOT, 'tests');
const MAIN_TS = path.join(SRC_DIR, 'main.ts');
const STYLES_CSS = path.join(SRC_DIR, 'styles.css');
const INDEX_HTML = path.join(ROOT, 'index.html');
const MAX_MAIN_LINES = 220;

// Dynamically interpolated runtime CSS classes & body state toggles
const DYNAMIC_CLASS_WHITELIST = new Set([
  // Signal aspects
  'green', 'yellow', 'red',
  // Medals & stamps
  'gold', 'silver', 'bronze', 'none', 'mastery', 'pinpoint', 'silk', 'pb', 'mail',
  // Toast & alert kinds
  'info', 'good', 'warn', 'bad', 'is-critical', 'is-warn', 'is-info',
  // Audio zone badges (devDrawer.ts)
  'open', 'valley', 'bridge', 'tunnel',
  // Pace / PB / reputation deltas
  'ahead', 'behind', 'even', 'rep-pos', 'rep-neg',
  // Global body.* state toggles
  'acc-high-contrast', 'acc-larger-ui', 'acc-reduced-motion',
  'title-curtain-active', 'photo-mode-active', 'hud-minimal',
]);

function walkTs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, out);
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
}

function resolveImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.mjs`,
    `${base}.js`,
    path.join(base, 'index.ts'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

function parseImportEdges(filePath, source) {
  const clean = stripComments(source);
  const edges = [];
  const re = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(clean)) !== null) {
    const resolved = resolveImport(filePath, m[1]);
    if (resolved && resolved.endsWith('.ts')) edges.push(resolved);
  }
  return edges;
}

function parseExports(source) {
  const clean = stripComments(source);
  const names = new Set();

  // Direct declarations: export [default] [async] (function|class|const|let|var|type|interface|enum) Name
  const declRe = /\bexport\s+(?:declare\s+)?(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  let m;
  while ((m = declRe.exec(clean)) !== null) names.add(m[1]);

  // Named export lists: export [type] { a, b as c } [from '...']
  const listRe = /\bexport\s+(?:type\s+)?\{([^}]+)\}/g;
  while ((m = listRe.exec(clean)) !== null) {
    const parts = m[1].split(',');
    for (const raw of parts) {
      const tok = raw.trim().replace(/^type\s+/, '');
      if (!tok) continue;
      const asMatch = tok.match(/\bas\s+([A-Za-z_$][A-Za-z0-9_$]*)$/);
      names.add(asMatch ? asMatch[1] : tok);
    }
  }
  return [...names];
}

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

function auditMainLines() {
  const text = fs.readFileSync(MAIN_TS, 'utf8');
  const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  return { ok: lines <= MAX_MAIN_LINES, lines };
}

function auditCycles(srcFiles, graph) {
  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
  const stack = [];
  const cycles = [];
  const seenKey = new Set();

  function dfs(node) {
    state.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (!next.startsWith(SRC_DIR + path.sep)) continue;
      const st = state.get(next) ?? 0;
      if (st === 1) {
        const idx = stack.indexOf(next);
        const cycle = stack.slice(idx).concat(next).map(rel);
        const key = cycle.slice(0, -1).sort().join('->');
        if (!seenKey.has(key)) {
          seenKey.add(key);
          cycles.push(cycle);
        }
      } else if (st === 0) {
        dfs(next);
      }
    }
    stack.pop();
    state.set(node, 2);
  }

  for (const f of srcFiles) {
    if ((state.get(f) ?? 0) === 0) dfs(f);
  }
  return cycles;
}

function auditOrphans(srcFiles, allFiles, graph) {
  const roots = [MAIN_TS];
  for (const f of allFiles) {
    if (f.startsWith(SCRIPTS_DIR + path.sep) || f.startsWith(TESTS_DIR + path.sep)) roots.push(f);
  }
  const visited = new Set();
  const queue = [...roots];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const next of graph.get(cur) ?? []) {
      if (!visited.has(next)) queue.push(next);
    }
  }
  return srcFiles.filter((f) => !visited.has(f)).map(rel);
}

function auditUnusedExports(srcFiles, allFiles, contents) {
  const unused = [];
  const otherTokenCache = new Map();
  for (const f of allFiles) {
    const stripped = stripComments(contents.get(f));
    const tokens = new Set(stripped.match(/[A-Za-z_$][A-Za-z0-9_$]*/g) ?? []);
    otherTokenCache.set(f, tokens);
  }

  for (const f of srcFiles) {
    if (f === MAIN_TS) continue;
    const exports = parseExports(contents.get(f));
    for (const name of exports) {
      let used = false;
      for (const other of allFiles) {
        if (other === f) continue;
        if (otherTokenCache.get(other)?.has(name)) {
          used = true;
          break;
        }
      }
      if (!used) unused.push(`${rel(f)}: ${name}`);
    }
  }
  return unused;
}

function extractCssSelectors(cssText) {
  // Remove comments and @keyframes bodies safely
  const noComments = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const classes = new Set();
  const ids = new Set();

  // Only inspect selector segments before '{'
  const lines = noComments.replace(/\r/g, '');
  let i = 0;
  let selectorBuf = '';
  let depth = 0;
  let inKeyframes = false;
  let keyframesDepth = -1;

  while (i < lines.length) {
    const ch = lines[i];
    if (ch === '{') {
      const sel = selectorBuf.trim();
      selectorBuf = '';
      if (/^@(-webkit-)?keyframes\b/i.test(sel)) {
        inKeyframes = true;
        keyframesDepth = depth;
      } else if (!inKeyframes && !/^@(media|supports|layer|container|font-face|property)\b/i.test(sel)) {
        // Scan class and ID tokens within selector text
        const clsRe = /\.(-?[A-Za-z_][A-Za-z0-9_-]*)/g;
        const idRe = /#([A-Za-z_][A-Za-z0-9_-]*)/g;
        let m;
        while ((m = clsRe.exec(sel)) !== null) classes.add(m[1]);
        while ((m = idRe.exec(sel)) !== null) ids.add(m[1]);
      }
      depth++;
    } else if (ch === '}') {
      depth--;
      selectorBuf = '';
      if (inKeyframes && depth === keyframesDepth) {
        inKeyframes = false;
        keyframesDepth = -1;
      }
    } else if (ch === ';') {
      // Skip declaration statements (and @import/@charset)
      selectorBuf = '';
    } else {
      selectorBuf += ch;
    }
    i++;
  }
  return { classes: [...classes].sort(), ids: [...ids].sort() };
}

function auditDeadCss(srcFiles, contents) {
  const css = fs.readFileSync(STYLES_CSS, 'utf8');
  const { classes, ids } = extractCssSelectors(css);
  const corpusParts = [fs.readFileSync(INDEX_HTML, 'utf8')];
  for (const f of srcFiles) corpusParts.push(contents.get(f));
  const corpus = corpusParts.join('\n');

  const deadClasses = [];
  for (const cls of classes) {
    if (DYNAMIC_CLASS_WHITELIST.has(cls)) continue;
    const re = new RegExp(`(?<![A-Za-z0-9_-])${cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_-])`);
    if (!re.test(corpus)) deadClasses.push(`.${cls}`);
  }
  const deadIds = [];
  for (const id of ids) {
    const re = new RegExp(`(?<![A-Za-z0-9_-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_-])`);
    if (!re.test(corpus)) deadIds.push(`#${id}`);
  }
  return { deadClasses, deadIds, classCount: classes.length, idCount: ids.length };
}

const srcFiles = walkTs(SRC_DIR);
const scriptFiles = walkTs(SCRIPTS_DIR);
const testFiles = walkTs(TESTS_DIR);
const allFiles = [...srcFiles, ...scriptFiles, ...testFiles];

const contents = new Map();
const graph = new Map();
for (const f of allFiles) {
  const text = fs.readFileSync(f, 'utf8');
  contents.set(f, text);
  graph.set(f, parseImportEdges(f, text));
}

const mainCheck = auditMainLines();
const cycles = auditCycles(srcFiles, graph);
const orphans = auditOrphans(srcFiles, allFiles, graph);
const unusedExports = auditUnusedExports(srcFiles, allFiles, contents);
const { deadClasses, deadIds, classCount, idCount } = auditDeadCss(srcFiles, contents);

console.log(`Architecture Audit — Highland Steam 1936`);
console.log(`  main.ts lines:  ${mainCheck.lines} / ${MAX_MAIN_LINES} (${mainCheck.ok ? 'OK' : 'FAIL'})`);
console.log(`  circular deps:  ${cycles.length}`);
for (const c of cycles) console.log(`    CYCLE: ${c.join(' -> ')}`);
console.log(`  orphan files:   ${orphans.length}`);
for (const o of orphans) console.log(`    ORPHAN: ${o}`);
console.log(`  unused exports: ${unusedExports.length}`);
for (const u of unusedExports) console.log(`    EXPORT: ${u}`);
console.log(`  dead CSS:       ${deadClasses.length + deadIds.length} (checked ${classCount} classes, ${idCount} ids)`);
for (const c of deadClasses) console.log(`    CSS CLASS: ${c}`);
for (const id of deadIds) console.log(`    CSS ID: ${id}`);

const failed =
  !mainCheck.ok ||
  cycles.length > 0 ||
  orphans.length > 0 ||
  unusedExports.length > 0 ||
  deadClasses.length > 0 ||
  deadIds.length > 0;

if (failed) {
  process.exitCode = 1;
} else {
  console.log('AUDIT PASSED (0 violations)');
}
