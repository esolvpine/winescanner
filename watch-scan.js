const fs = require('fs');
const path = 'last-scan-result.json';
let lastMtime = fs.existsSync(path) ? fs.statSync(path).mtimeMs : 0;
const start = Date.now();
process.stdout.write('Watching for scan...\n');
const interval = setInterval(() => {
  try {
    const stat = fs.statSync(path);
    if (stat.mtimeMs !== lastMtime) {
      lastMtime = stat.mtimeMs;
      const data = JSON.parse(fs.readFileSync(path, 'utf8'));
      console.log('\n=== SCAN CAPTURED ===');
      console.log(JSON.stringify(data, null, 2));
      clearInterval(interval);
      process.exit(0);
    }
  } catch {}
  if (Date.now() - start > 90000) {
    console.log('TIMEOUT — no scan in 90s');
    clearInterval(interval);
    process.exit(0);
  }
}, 300);
