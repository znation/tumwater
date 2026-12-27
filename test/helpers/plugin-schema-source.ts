/** The single home for executing the plugin's source in tests: the modules under paseo-plugin/
 * — the shared/ schemas and the server/ shells — import zod and the SDK, and the root package
 * holds neither (Budgets) —
 * only paseo-plugin/node_modules has them, and the check's checkouts do not install them
 * there — so a static import would drag the plugin's source into the root tsc program, where
 * neither module resolves (TS2307). Instead the modules load through computed specifiers tsc
 * cannot follow, run directly by node's native type stripping, and the resolve hook registered
 * here re-resolves `zod` and `@getpaseo/*` as if the importer sat inside paseo-plugin/, where
 * the plugin package's own node_modules and ESM export conditions apply. The plugin's source
 * imports its siblings with the `.js` specifiers TypeScript emits, and node's type stripping
 * does not map those to the `.ts` files on disk — a `server/` shell's runtime import chain
 * (server/usage.ts -> ./status.js -> ./tumwater-cli.js) needs it — so the hook also points a
 * relative `.js` specifier at its `.ts` sibling when that is the file that exists. The hook is
 * inert for every other test in the suite: nothing else imports those specifiers, and a
 * specifier whose `.js` exists resolves as node would.
 *
 * Where the plugin's deps are absent — the check's checkouts — or only part-installed (an
 * interrupted `npm ci --prefix paseo-plugin` leaves a half-populated node_modules), or node
 * cannot strip types, `pluginSchemaSkip` reads as the skip reason and `loadPluginSource` as
 * undefined, so the checks skip instead of failing.
 * Readers: test/plugin-schema-source-deps.test.ts, test/helpers/plugin-client-source.ts,
 * test/paseo-plugin-agent-tools.test.ts, test/paseo-plugin-card-schemas.test.ts,
 * test/paseo-plugin-card-transformer.test.ts, test/paseo-plugin-client-badges.test.ts,
 * test/paseo-plugin-client-cards.test.ts, test/paseo-plugin-client-team-panel.test.ts,
 * test/paseo-plugin-control-schema.test.ts, test/paseo-plugin-model-picker-shell.test.ts,
 * test/paseo-plugin-provider.test.ts,
 * test/paseo-plugin-server-entry.test.ts, test/paseo-plugin-status-schema.test.ts,
 * test/paseo-plugin-status-shell.test.ts, test/paseo-plugin-tumwater-cli.test.ts,
 * test/paseo-plugin-usage-source.test.ts, test/paseo-plugin-watchers.test.ts,
 * test/paseo-plugin-worktree-shell.test.ts. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";
import { repoRoot } from "./repo-root.js";

const ROOT = repoRoot(fileURLToPath(import.meta.url));
/** An importer inside the plugin package: node reads its package.json (type module) and finds
 * the plugin package's node_modules walking up from there. */
const PLUGIN_PARENT = pathToFileURL(path.join(ROOT, "paseo-plugin", "index.server.ts")).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "zod" || specifier.startsWith("@getpaseo/"))
      return nextResolve(specifier, { ...context, parentURL: PLUGIN_PARENT });
    const parent = context.parentURL;
    if (
      specifier.endsWith(".js") &&
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      typeof parent === "string" &&
      parent.startsWith("file:")
    ) {
      const tsSpecifier = `${specifier.slice(0, -".js".length)}.ts`;
      const sibling = path.resolve(path.dirname(fileURLToPath(parent)), tsSpecifier);
      if (fs.existsSync(sibling)) return nextResolve(tsSpecifier, context);
    }
    return nextResolve(specifier, context);
  },
});

/** The packages the plugin's source chain imports as values from the plugin package's own
 * node_modules — the chain's runtime imports are exactly `zod` and `@getpaseo/plugin`, the two
 * the resolve hook above re-resolves. Type-only `import type` lines (server/cards.ts also
 * imports `@getpaseo/protocol/agent-types` that way) are stripped by node's type stripping
 * and never resolve, so they are not gate inputs; a value import of any other package is.
 * The gate must find every one: a tree holding only some of
 * them would otherwise read as installed and the load would crash with ERR_MODULE_NOT_FOUND
 * instead of the checks skipping. */
const PLUGIN_SOURCE_DEPS = [path.join("zod"), path.join("@getpaseo", "plugin")];

/** Whether every package the plugin's source chain imports is installed under the given repo
 * root's plugin package — the "deps installed" half of `pluginSchemaSkip`, split out so a
 * test can pin it against a half-populated tree. */
export function pluginDepsInstalled(root: string): boolean {
  const modules = path.join(root, "paseo-plugin", "node_modules");
  return PLUGIN_SOURCE_DEPS.every((dep) => fs.existsSync(path.join(modules, dep)));
}

const depsInstalled = pluginDepsInstalled(ROOT);
const typeStripping = process.features.typescript !== false;

/** The reason the plugin's schema source cannot run here, or false when it can: the skip
 * value the schema-source tests pass to node:test. */
export const pluginSchemaSkip =
  depsInstalled && typeStripping
    ? false
    : `needs paseo-plugin/node_modules installed and a node that strips types (running node ${process.version})`;

/** The shape a loaded schema module's exports are typed as by the tests that execute them:
 * the import's specifier is computed, so tsc types the module `any` — the shape is pinned by
 * hand here instead. */
export interface Schema {
  safeParse(value: unknown): { success: true; data: unknown } | { success: false; error: { issues: unknown[] } };
}
/** The shape the tests type by hand the RPC contract objects the shared/ modules export — the
 * ones `defineRpc` builds: a name plus an input and an output schema (each a `Schema`). Typed
 * by hand for the same reason `Schema` is: the import's specifier is computed, so tsc types the
 * module `any`. */
export interface Contract {
  name: string;
  input: Schema;
  output: Schema;
}

/** Loads a module under paseo-plugin/ — `relPath` relative to that directory, e.g.
 * "shared/cards.ts" — through a computed specifier, or undefined when the plugin's deps are
 * absent or node cannot strip types (the same condition `pluginSchemaSkip` names). */
export async function loadPluginSource<T>(relPath: string): Promise<T | undefined> {
  if (!depsInstalled || !typeStripping) return undefined;
  return (await import(pathToFileURL(path.join(ROOT, "paseo-plugin", relPath)).href)) as T;
}

/** Registers a resolve hook that short-circuits the SDK's server entry to a fake module built
 * from `source`, and returns the fake's data URL so the test can import the fake itself. Call
 * it after importing this module: node runs the last-registered hook first, so this hook wins
 * over the module's own `@getpaseo/*` re-resolution for that one specifier and defers every
 * other specifier — the bare `@getpaseo/plugin` and `zod` the plugin source imports included —
 * to the module's hook. Readers: the six server-shell tests (agent-tools, model-picker-shell,
 * status-shell, tumwater-cli, watchers, worktree-shell). */
export function installFakeSdk(source: string): string {
  const url = `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "@getpaseo/plugin/server")
        return { url, format: "module", shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
  return url;
}
