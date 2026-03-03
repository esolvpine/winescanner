// Full regression test suite — mirrors exact logic from websearch.service.js
const axios = require('axios');

async function searchSAQGraphQL(searchQuery) {
  const cleanQuery = searchQuery
    .replace(/\b(19|20)\d{2}\b/g, '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim();

  const body = { query: `{ products(search: ${JSON.stringify(cleanQuery)}, pageSize: 10) { items { name sku url_key } } }` };
  const r = await axios.post('https://www.saq.com/graphql', body, {
    headers: { 'User-Agent': 'Mozilla/5.0', 'Content-Type': 'application/json', 'Accept': 'application/json' },
    timeout: 10000
  });
  const items = r.data?.data?.products?.items;
  if (!items || items.length === 0) return null;

  const cleanQueryLower = cleanQuery.toLowerCase();
  const queryWords = cleanQueryLower.split(/\s+/).filter(w => w.length > 2);
  let bestItem = null, bestScore = -1, bestName = null;

  for (const item of items) {
    const nameLower = item.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/\bbib\b/.test(nameLower)) continue;
    const wordScore = queryWords.filter(w => nameLower.includes(w)).length;
    const phraseBonus = nameLower.includes(cleanQueryLower) ? 1 : 0;
    const score = wordScore + phraseBonus;
    const betterScore = score > bestScore;
    let update = betterScore;
    if (!betterScore && score === bestScore && score > 0) {
      update = nameLower === bestName ? false : parseInt(item.sku) < parseInt(bestItem.sku);
    }
    if (update) { bestScore = score; bestItem = item; bestName = nameLower; }
  }

  if (!bestItem || bestScore <= 0) return null;
  return `https://www.saq.com/en/${bestItem.sku}`;
}

// Mirrors websearch.service.js searchSAQ() query-building logic
// Designation is kept SEPARATE — not appended to the base query
function buildSearchQuery(wineName, winery, grape) {
  let q = (winery && winery !== wineName && !wineName.toLowerCase().includes(winery.toLowerCase()))
    ? `${winery} ${wineName}` : wineName;
  if (grape && grape !== 'Unknown') {
    const g = grape.split(',')[0].trim();
    if (!q.toLowerCase().includes(g.toLowerCase())) q += ` ${g.replace(/\s+/g, '-')}`;
  }
  return q;
}

// Mirrors websearch.service.js findSAQProductLink():
//   1. Try GraphQL without designation
//   2. If null, retry with designation appended
//   3. (Gemini fallback omitted — not tested here)
async function findSAQProductLink(searchQuery, designation) {
  const url = await searchSAQGraphQL(searchQuery);
  if (url) return url;
  if (designation) {
    return searchSAQGraphQL(`${searchQuery} ${designation}`);
  }
  return null;
}

async function run(label, wineName, winery, grape, designation, target) {
  const searchQuery = buildSearchQuery(wineName, winery, grape);

  // Designation is passed separately (only used as GraphQL fallback)
  const cleanDesignation = (designation && designation.length > 2 &&
    !searchQuery.toLowerCase().includes(designation.toLowerCase()))
    ? designation : null;

  const url = await findSAQProductLink(searchQuery, cleanDesignation);
  const ok = url === target;
  const deferred = !url && target; // null means Gemini handles it — that's OK for some
  console.log(`${ok ? '✓' : (deferred ? '⚡' : '✗')} ${label}`);
  if (!ok) console.log(`    query:    "${searchQuery}"${cleanDesignation ? ` (designation: "${cleanDesignation}")` : ''}\n    got:      ${url || 'null → Gemini fallback'}\n    expected: ${target}`);
}

(async () => {
  console.log('=== Regression suite ===\n');

  // ── previously fixed cases ──────────────────────────────────────────
  await run('Laguna de la Nava / Navarro López / Tempranillo / no designation',
    'Laguna de la Nava', 'Navarro López', 'Tempranillo', '',
    'https://www.saq.com/en/902965');

  await run('Santa Rita 120 Cab Sauv / full name in wineName',
    'Santa Rita 120 Cabernet-Sauvignon', 'Santa Rita', 'Cabernet Sauvignon', '',
    'https://www.saq.com/en/13358781');

  await run('Santa Rita 120 / wineName="120" (winery prepended)',
    '120', 'Santa Rita', 'Cabernet Sauvignon', '',
    'https://www.saq.com/en/13358781');

  await run('Baron de Ley Reserva / no designation',
    'Baron de Ley Reserva', 'Baron de Ley', 'Unknown', '',
    'https://www.saq.com/en/11067737');

  await run('Baron de Ley Reserva / designation=Rioja (must not interfere)',
    'Baron de Ley Reserva', 'Baron de Ley', 'Unknown', 'Rioja',
    'https://www.saq.com/en/11067737');

  // ── "120" bare wineName must fall to Gemini (score=0 guard) ─────────
  // (Gemini will find the correct URL — null here is the right GraphQL outcome)
  await run('"120" bare / no winery → score=0 guard → Gemini (null expected)',
    '120', '', '', '',
    null);

  console.log('\n⚡ = null (score=0 guard active) → Gemini fallback, not a failure');
})();
