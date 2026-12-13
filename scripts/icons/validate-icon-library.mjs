/**
 * Independent inventory check for the bundled brand icon library.
 *
 * It walks the registry and the files on disk (not the generated TS module) and
 * writes docs/engineering/icon-inventory-verified.json.
 *
 * Run: node scripts/icons/validate-icon-library.mjs
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');

const registryDocument = JSON.parse(
  await readFile(path.join(root, 'client/public/icons/registry.json'), 'utf8'),
);
const registry = registryDocument.entries;

const seenIds = new Set();
const seenHashes = new Map();
const missingFiles = [];
const brokenSvg = [];
const duplicates = [];

for (const entry of registry) {
  if (seenIds.has(entry.id)) duplicates.push(`duplicate id: ${entry.id}`);
  seenIds.add(entry.id);

  const absolute = path.join(root, 'client/public', entry.file);
  let svg;
  try {
    svg = await readFile(absolute, 'utf8');
  } catch {
    missingFiles.push(entry.file);
    continue;
  }
  if (!/^<svg\b/.test(svg.trim()) || !svg.includes('</svg>') || !svg.includes('<path')) {
    brokenSvg.push(entry.file);
    continue;
  }
  const hash = createHash('sha256').update(svg).digest('hex');
  if (seenHashes.has(hash)) duplicates.push(`${entry.file} duplicates ${seenHashes.get(hash)}`);
  else seenHashes.set(hash, entry.file);
}

const domainOwners = new Map();
for (const entry of registry) {
  for (const domain of entry.domains) {
    if (!/^[a-z0-9.-]+$/.test(domain) || !domain.includes('.')) {
      duplicates.push(`malformed domain: ${domain} on ${entry.id}`);
      continue;
    }
    if (domainOwners.has(domain) && domainOwners.get(domain) !== entry.id) {
      duplicates.push(`domain ${domain} mapped by ${domainOwners.get(domain)} and ${entry.id}`);
    }
    domainOwners.set(domain, entry.id);
  }
}

const report = {
  checkedAt: new Date().toISOString(),
  registryEntries: registry.length,
  uniqueIds: seenIds.size,
  uniqueAssetFiles: seenHashes.size,
  categories: [...new Set(registry.map((entry) => entry.category))].length,
  brandsWithDomainMappings: registry.filter((entry) => entry.domains.length > 0).length,
  domainMappings: domainOwners.size,
  missingFiles,
  brokenSvg,
  duplicates,
  pass:
    registry.length >= 500 &&
    seenIds.size === registry.length &&
    seenHashes.size === registry.length &&
    missingFiles.length === 0 &&
    brokenSvg.length === 0 &&
    duplicates.length === 0,
};

await mkdir(path.join(root, 'docs/engineering'), { recursive: true });
await writeFile(
  path.join(root, 'docs/engineering/icon-inventory-verified.json'),
  `${JSON.stringify(report, null, 2)}\n`,
  'utf8',
);

console.log(JSON.stringify(report, null, 2));
if (!report.pass) process.exitCode = 1;
