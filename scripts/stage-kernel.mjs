#!/usr/bin/env node
// Stages the published ccusage kernel into resources/binaries/.
//
// The kernel is consumed as a normal npm dependency (see "ccusage" in
// devDependencies). This script resolves the native binary exactly the same way
// the published launcher does, copies it next to the app, and records the
// version so the packaged shell can report what it ships.
import { createHash } from 'node:crypto';
import {
	chmodSync,
	copyFileSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(fileURLToPath(import.meta.url), '../..');

const wrapper = require('ccusage/package.json');
const manifest = require(path.join(root, 'package.json'));

if (wrapper.version !== manifest.ccusageVersion) {
	throw new Error(
		`ccusage dependency is ${wrapper.version} but package.json pins ` +
			`ccusageVersion=${manifest.ccusageVersion}. Bump both together.`,
	);
}

const { resolveCliRuntime } = await import('ccusage/src/cli.js');
const runtime = resolveCliRuntime({ argv: [] });
if ('errorMessage' in runtime) {
	throw new Error(runtime.errorMessage.trim());
}

const target = `${process.platform}-${process.arch}`;
const binaryName = process.platform === 'win32' ? 'ccusage.exe' : 'ccusage';
const outDir = path.join(root, 'resources', 'binaries', `ccusage-${target}`, 'bin');
const outBinary = path.join(outDir, binaryName);

rmSync(path.join(root, 'resources', 'binaries'), { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
copyFileSync(runtime.command, outBinary);
if (process.platform !== 'win32') {
	chmodSync(outBinary, 0o755);
}

const sha256 = createHash('sha256').update(readFileSync(outBinary)).digest('hex');
const info = {
	version: wrapper.version,
	target,
	binary: path.posix.join(`binaries/ccusage-${target}/bin`, binaryName),
	sha256,
};
writeFileSync(
	path.join(root, 'resources', 'binaries', 'kernel.json'),
	`${JSON.stringify(info, null, '\t')}\n`,
);

console.log(
	`staged ccusage ${info.version} (${target}) -> resources/${info.binary} ${sha256.slice(0, 12)}`,
);
