#!/usr/bin/env node
// Bumps the pinned kernel version in both places that must agree:
// "ccusageVersion" and the "ccusage" devDependency.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const next = process.argv[2];
if (!next || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(next)) {
	console.error('usage: node scripts/bump-kernel.mjs <version>');
	process.exit(1);
}

const pkgPath = path.resolve(fileURLToPath(import.meta.url), '../../package.json');
const before = readFileSync(pkgPath, 'utf8');
const after = before
	.replace(/(\"ccusageVersion\":\s*\")[^\"]+(\")/, `$1${next}$2`)
	.replace(/(\"ccusage\":\s*\")[^\"]+(\")/, `$1${next}$2`);

if (after === before) {
	console.error('no ccusageVersion / ccusage entries changed');
	process.exit(1);
}

writeFileSync(pkgPath, after);
console.log(`pinned ccusage ${next}. Next: pnpm install && pnpm stage:kernel`);
