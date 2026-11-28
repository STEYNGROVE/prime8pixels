import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const suites = readdirSync(new URL('../tests/',import.meta.url))
 .filter(name => name.endsWith('.mjs')).sort();
let failed = 0;

for (const name of suites) {
 console.log(`\n=== ${name} ===`);
 const result = spawnSync(process.execPath,['--disable-warning=ExperimentalWarning',`tests/${name}`],{
  cwd:new URL('../',import.meta.url),
  stdio:'inherit',
  timeout:120_000
 });
 if (result.status !== 0) {
  failed++;
  console.error(`Failed suite: ${name}`,result.error ?? result.signal ?? result.status);
 }
}
console.log(`Standalone suites: ${suites.length-failed} passed, ${failed} failed, 0 skipped`);
if (failed || !suites.length) process.exitCode = 1;
