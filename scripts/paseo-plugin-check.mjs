#!/usr/bin/env node
// `npm run paseo-plugin:check` (plans/paseo-plugin.md "Building it in this repository"):
// install the plugin's dev dependencies when its node_modules is missing or older than the
// lock, run the plugin's own typecheck, then run the cross-platform client audit. Needs the
// network on first use, so it is not part of `npm test` — but the CI test job runs it on every
// push and pull request. The audit patterns must stay in step
// with test/paseo-plugin.test.ts, which runs the same check inside the normal suite.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PLUGIN = path.join(ROOT, "paseo-plugin");
const CLIENT_DIRS = [path.join(PLUGIN, "client")];
const CLIENT_ENTRIES = ["index.client.ts", "index.client.tsx"];
const WEB_EXCEPTION = path.join(PLUGIN, "client", "web.ts");

// The audit patterns, kept in step with test/paseo-plugin.test.ts's DOM_AUDITS: React Native
// has no DOM — client code reads theme, never `document`/`window`/storage, and draws components,
// never HTML tags.
const DOM_AUDITS = [
  { name: "`document.`", re: /document\./u },
  { name: "`window.`", re: /window\./u },
  { name: "`localStorage`", re: /\blocalStorage\b/u },
  { name: "`navigator.`", re: /navigator\./u },
  { name: "an HTML tag", re: /<\/?[a-z][a-z0-9]*(?=[\s/>])/u },
  { name: "`className=`", re: /className=/u },
  { name: "`onClick=`", re: /onClick=/u },
];

function fail(message) {
  console.error(`paseo-plugin:check: ${message}`);
  process.exit(1);
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.error !== undefined) fail(`${command} ${args.join(" ")} could not start: ${result.error.message}`);
  if (result.status !== 0) fail(`${command} ${args.join(" ")} exited with code ${result.status}`);
}

// 1. Install the dev dependencies when needed: `npm ci` when node_modules is missing or older
// than the lock (the lock is the newer of the two timestamps).
const lock = path.join(PLUGIN, "package-lock.json");
const modules = path.join(PLUGIN, "node_modules");
if (!fs.existsSync(lock)) fail("paseo-plugin/package-lock.json is missing — regenerate it with `npm install --ignore-scripts --prefix paseo-plugin`");
if (!fs.existsSync(modules) || fs.statSync(modules).mtimeMs < fs.statSync(lock).mtimeMs) {
  run("npm", ["ci", "--ignore-scripts", "--prefix", "paseo-plugin"], ROOT);
}

// 2. The plugin's own typecheck (its tsconfig, its dev dependencies).
run("npm", ["run", "typecheck"], PLUGIN);

// 3. The cross-platform audit of the client code.
const files = [];
for (const dir of CLIENT_DIRS) {
  if (!fs.existsSync(dir)) continue;
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && /\.(ts|tsx)$/u.test(entry.name)) files.push(path.join(entry.parentPath ?? dir, entry.name));
  }
}
for (const name of CLIENT_ENTRIES) {
  const file = path.join(PLUGIN, name);
  if (fs.existsSync(file)) files.push(file);
}
const violations = [];
for (const file of files) {
  if (file === WEB_EXCEPTION) continue;
  const lines = fs.readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    for (const audit of DOM_AUDITS) {
      if (audit.re.test(line)) violations.push(`${path.relative(ROOT, file)}:${index + 1}: ${audit.name}`);
    }
  });
}
if (violations.length > 0) {
  fail(`client code must be React Native (no DOM):\n  ${violations.join("\n  ")}`);
}

console.log("paseo-plugin:check: dependencies, typecheck and client audit all pass");
