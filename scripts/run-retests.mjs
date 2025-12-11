import fs from 'node:fs';
import path from 'node:path';

function getArg(name, fallback = undefined) {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return fallback;
  const val = process.argv[idx + 1];
  if (!val || val.startsWith('--')) return fallback;
  return val;
}

function hasFlag(name) {
  return process.argv.includes(name);
}

function normalizeDigits(s) {
  return (s || '').replace(/\D+/g, '');
}

function stripParens(s) {
  return (s || '').replace(/\([^)]*\)/g, '').trim();
}

function stripMarkdown(s) {
  return String(s || '').replace(/\*\*/g, '').trim();
}

function extractQuotedPhrases(s) {
  const out = [];
  const re = /"([^"]+)"|“([^”]+)”|‘([^’]+)’|'([^']+)'/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const phrase = (m[1] || m[2] || m[3] || m[4] || '').trim();
    if (phrase) out.push(phrase);
  }
  return out;
}

function extract8DigitNumbers(s) {
  const out = new Set();
  const matches = s.match(/\b\d{4}\s?\d{4}\b/g) || [];
  for (const m of matches) out.add(normalizeDigits(m));
  return [...out];
}

function extractLargeNumbers(s) {
  // Capture numbers like 97,217 or 100000 etc.
  const out = new Set();
  const matches = s.match(/\b\d{1,3}(?:,\d{3})+\b|\b\d{4,}\b/g) || [];
  for (const m of matches) out.add(normalizeDigits(m));
  return [...out];
}

function deriveChecks({ vehicleReg, expectedText }) {
  const checks = [];
  const expectedRaw = (expectedText || '').trim();
  if (!expectedRaw) return checks;

  // Remove markdown emphasis and ( ... ) detail notes, so we validate only the core expectations.
  const expectedClean = stripMarkdown(expectedRaw);
  const expectedCore = stripParens(expectedClean);

  if (vehicleReg) {
    checks.push({
      kind: 'contains_ci',
      value: vehicleReg,
      description: `Response should mention vehicle reg (${vehicleReg})`
    });
  }

  // Warranty heuristic
  if (expectedCore.toLowerCase().includes('no warranty')) {
    checks.push({
      kind: 'regex_ci',
      value: String.raw`(no|not|does\s+not|doesn't).{0,80}warranty|warranty information is not available`,
      description: 'Response should indicate no warranty'
    });
  }

  // If expected includes a quoted phrase, validate the key pieces (robust to formatting).
  const quoted = extractQuotedPhrases(expectedClean);
  if (quoted.length) {
    // Use the first quoted phrase as the canonical "expected phrase".
    const q = quoted[0];
    const parts = q.split(/\s*-\s*/g).map(p => p.trim()).filter(Boolean);
    const candidates = (parts.length ? parts : [q]).filter(p => p.length >= 6);
    // Be conservative: validate only the most informative (usually longest) phrase segment.
    const best = candidates.sort((a, b) => b.length - a.length)[0];
    if (best) {
      checks.push({
        kind: 'contains_ci',
        value: best,
        description: `Response should include quoted phrase (${best})`
      });
    }
  }

  // Month check (useful for warranty/service due dates)
  const monthRegexByName = {
    january: String.raw`\bjan(?:uary)?\b`,
    february: String.raw`\bfeb(?:ruary)?\b`,
    march: String.raw`\bmar(?:ch)?\b`,
    april: String.raw`\bapr(?:il)?\b`,
    may: String.raw`\bmay\b`,
    june: String.raw`\bjun(?:e)?\b`,
    july: String.raw`\bjul(?:y)?\b`,
    august: String.raw`\baug(?:ust)?\b`,
    september: String.raw`\bsep(?:t(?:ember)?)?\b`,
    october: String.raw`\boct(?:ober)?\b`,
    november: String.raw`\bnov(?:ember)?\b`,
    december: String.raw`\bdec(?:ember)?\b`
  };
  const coreLower = expectedCore.toLowerCase();
  for (const [name, reSrc] of Object.entries(monthRegexByName)) {
    if (coreLower.includes(name)) {
      checks.push({
        kind: 'regex_ci',
        value: reSrc,
        description: `Response should include month (${name})`
      });
      break;
    }
  }

  // Prefer validating concrete numbers: mileages, counts, hotlines, etc.
  for (const n of extract8DigitNumbers(expectedCore)) {
    checks.push({
      kind: 'digits_contains',
      value: n,
      description: `Response should include phone number digits (${n})`
    });
  }

  for (const n of extractLargeNumbers(expectedCore)) {
    checks.push({
      kind: 'digits_contains',
      value: n,
      description: `Response should include number (${n})`
    });
  }

  // Keywords: service types like "PMP SVC", "PMS SVC", "EURO 5" etc.
  const keywordTokens = [
    'PMP', 'PMS', 'SVC', 'EURO', 'TUAS', 'CHANGI', 'PANDAN', 'WOODLANDS', 'AMK',
    'BOOKING HOTLINE', 'GENERAL HOTLINE', 'WARRANTY'
  ];
  const upper = expectedCore.toUpperCase();
  for (const tok of keywordTokens) {
    if (upper.includes(tok)) {
      checks.push({
        kind: 'contains_ci',
        value: tok,
        description: `Response should include keyword (${tok})`
      });
    }
  }

  return checks;
}

function statusSuggestsFailure(statusText) {
  if (!statusText) return false;
  const clean = stripMarkdown(String(statusText)).toLowerCase();
  if (clean.includes('still needs fix')) return true;
  if (clean.includes(':x:')) return true;
  return false;
}

function applyChecks(message, checks) {
  const results = [];
  const msg = String(message || '');
  const msgLower = msg.toLowerCase();
  const msgDigits = normalizeDigits(msg);

  for (const c of checks) {
    if (c.kind === 'contains_ci') {
      const ok = msgLower.includes(String(c.value).toLowerCase());
      results.push({ ...c, ok });
      continue;
    }
    if (c.kind === 'digits_contains') {
      const ok = msgDigits.includes(String(c.value));
      results.push({ ...c, ok });
      continue;
    }
    if (c.kind === 'regex_ci') {
      const re = new RegExp(c.value, 'i');
      const ok = re.test(msg);
      results.push({ ...c, ok });
      continue;
    }
    results.push({ ...c, ok: false, error: `Unknown check kind: ${c.kind}` });
  }
  return results;
}

function parseMarkdownRetest(md, fileName) {
  const vehicleMatch = md.match(/^\*\*Vehicle:\*\*\s*([A-Z0-9-]+)/mi);
  const vehicleReg = vehicleMatch ? vehicleMatch[1].trim().toUpperCase() : null;

  const questions = [];

  // Find all question headers, then slice out their sections
  const re = /^###\s+Q(\d+):\s*(.+?)\s*$/gmi;
  const hits = [];
  let m;
  while ((m = re.exec(md)) !== null) {
    hits.push({ qNo: Number(m[1]), question: m[2].trim(), idx: m.index });
  }

  for (let i = 0; i < hits.length; i++) {
    const start = hits[i].idx;
    const end = i + 1 < hits.length ? hits[i + 1].idx : md.length;
    const section = md.slice(start, end);
    const expectedMatch = section.match(/^\*\*Expected:\*\*\s*(.+?)\s*$/mi);
    const expectedText = expectedMatch ? expectedMatch[1].trim() : null;
    const statusMatch = section.match(/^\*\*Status:\*\*\s*(.+?)\s*$/mi);
    const statusText = statusMatch ? statusMatch[1].trim() : null;

    questions.push({
      id: `${path.basename(fileName)}:Q${hits[i].qNo}`,
      qNo: hits[i].qNo,
      vehicleReg,
      query: hits[i].question,
      expectedText,
      statusText
    });
  }

  return { vehicleReg, questions };
}

async function httpPostJson(url, body, { timeoutMs }) {
  if (typeof fetch !== 'function') {
    throw new Error('Global fetch() is not available. Please run with Node 18+.');
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // ignore
    }
    return { ok: res.ok, status: res.status, text, json };
  } finally {
    clearTimeout(t);
  }
}

async function httpGetJson(url, { timeoutMs }) {
  if (typeof fetch !== 'function') {
    throw new Error('Global fetch() is not available. Please run with Node 18+.');
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: ctrl.signal });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // ignore
    }
    return { ok: res.ok, status: res.status, text, json };
  } finally {
    clearTimeout(t);
  }
}

async function main() {
  const baseUrl = (getArg('--base-url', process.env.CHATBOT_BASE_URL) || 'http://10.88.0.69:3000').replace(/\/+$/, '');
  const folder = getArg('--folder', 'Adeline New Feedback');
  const timeoutMs = Number(getArg('--timeout-ms', String(process.env.RETEST_TIMEOUT_MS || '60000')));
  const only = getArg('--only', null); // substring filter on test id
  const jsonOut = getArg('--json-out', null);
  const noHealth = hasFlag('--no-health');

  const absFolder = path.isAbsolute(folder) ? folder : path.join(process.cwd(), folder);
  if (!fs.existsSync(absFolder)) {
    console.error(`Folder not found: ${absFolder}`);
    process.exit(2);
  }

  if (!noHealth) {
    const healthUrl = `${baseUrl}/api/health`;
    const health = await httpGetJson(healthUrl, { timeoutMs: Math.min(timeoutMs, 15000) });
    if (!health.ok) {
      console.error(`Health check failed: ${healthUrl} (HTTP ${health.status})`);
      if (health.text) console.error(health.text.slice(0, 500));
      process.exit(2);
    }
    if (health.json?.status && health.json.status !== 'healthy') {
      console.error(`Health status is not healthy: ${health.json.status}`);
      process.exit(2);
    }
  }

  const files = fs
    .readdirSync(absFolder)
    .filter(f => f.toLowerCase().endsWith('.md'))
    .sort();

  const allTests = [];
  for (const f of files) {
    const p = path.join(absFolder, f);
    const md = fs.readFileSync(p, 'utf8');
    const parsed = parseMarkdownRetest(md, f);
    for (const q of parsed.questions) {
      if (only && !q.id.toLowerCase().includes(only.toLowerCase())) continue;
      allTests.push({ ...q, sourceFile: f });
    }
  }

  if (allTests.length === 0) {
    console.error('No tests found (no Q headings matched, or filtered out).');
    process.exit(2);
  }

  const chatUrl = `${baseUrl}/api/chat`;
  const results = [];
  let passed = 0;
  let failed = 0;

  for (const t of allTests) {
    const resp = await httpPostJson(chatUrl, { query: t.query }, { timeoutMs });
    const message = resp.json?.message ?? '';

    const checks = deriveChecks({ vehicleReg: t.vehicleReg, expectedText: t.expectedText });
    const hasChecks = checks.length > 0;
    const checkResults = applyChecks(message, checks);
    const checksOk = hasChecks ? checkResults.every(r => r.ok) : true;
    const statusFail = statusSuggestsFailure(t.statusText);

    // If we have explicit checks, trust them even if the status text is stale.
    // If we have no checks (e.g., missing Expected), fall back to the status text.
    const ok =
      resp.ok &&
      typeof message === 'string' &&
      message.length > 0 &&
      (hasChecks ? checksOk : !statusFail);

    const statusConflict = hasChecks && statusFail && checksOk;
    if (ok) passed += 1;
    else failed += 1;

    results.push({
      id: t.id,
      sourceFile: t.sourceFile,
      vehicleReg: t.vehicleReg,
      query: t.query,
      expectedText: t.expectedText,
      status: { text: t.statusText ?? null, fail: statusFail, conflict: statusConflict },
      http: { ok: resp.ok, status: resp.status },
      message,
      checks: checkResults,
      ok
    });

    const tag = ok ? 'PASS' : 'FAIL';
    console.log(`[${tag}] ${t.id}`);
    if (statusConflict) {
      console.log('  Note: Status marked as needs-fix, but checks passed (treating as PASS).');
    }
    if (!ok) {
      console.log(`  Query: ${t.query}`);
      if (t.expectedText) console.log(`  Expected: ${t.expectedText}`);
      console.log(`  HTTP: ${resp.status}`);
      console.log(`  Message: ${String(message).slice(0, 220).replace(/\s+/g, ' ')}${String(message).length > 220 ? '…' : ''}`);
      if (!hasChecks && statusFail && t.statusText) {
        console.log(`  Status marked as needs-fix: ${t.statusText} (no Expected provided)`);
      } else if (hasChecks && statusFail && !checksOk && t.statusText) {
        console.log(`  Status marked as needs-fix: ${t.statusText}`);
      }
      const badChecks = checkResults.filter(r => !r.ok);
      if (badChecks.length) {
        console.log('  Failed checks:');
        for (const bc of badChecks.slice(0, 10)) {
          console.log(`   - ${bc.description}`);
        }
      }
    }
  }

  const summary = {
    baseUrl,
    folder: absFolder,
    total: results.length,
    passed,
    failed,
    generatedAt: new Date().toISOString()
  };

  console.log('\n=== Summary ===');
  console.log(`Base URL: ${summary.baseUrl}`);
  console.log(`Folder:   ${summary.folder}`);
  console.log(`Total:    ${summary.total}`);
  console.log(`Passed:   ${summary.passed}`);
  console.log(`Failed:   ${summary.failed}`);

  if (jsonOut) {
    const outPath = path.isAbsolute(jsonOut) ? jsonOut : path.join(process.cwd(), jsonOut);
    fs.writeFileSync(outPath, JSON.stringify({ summary, results }, null, 2));
    console.log(`\nWrote JSON report: ${outPath}`);
  }

  process.exit(failed === 0 ? 0 : 1);
}

main().catch(err => {
  console.error(err?.stack || String(err));
  process.exit(2);
});

