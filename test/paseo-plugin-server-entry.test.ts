/** Runtime pins for the plugin server entry `paseo-plugin/index.server.ts`: the one plugin
 * module no test executes — the text pins in test/paseo-plugin.test.ts read its source, while
 * this file runs `contribute()` against a fake SDK context and a fake `tumwater` on PATH. It
 * pins what the Question card's Answer button reads: the answer contract's handler — the
 * control argv it runs (the wire contract src/cli's parser reads), the `--expect-title` guard
 * it appends and the one rerun without the flag when an install predates it, and the guards
 * over the CLI's answer (a failed call's message, a non-object answer, an object with no
 * message). It
 * also pins the start handshake's documented failure behavior: one console.error line naming
 * the reason and the update URL, the provider still registered, and no usage source — the
 * handshake is forced to fail (the shim's `paseo status` exits 1), which is also what keeps
 * the real checkout registry from starting. The registry reads the checkouts document when
 * `contribute()` builds it and saves it when the entry is disposed, so the test points HOME at
 * its own tmpdir (os.homedir() reads it): the user's real ~/.config/tumwater-paseo/
 * checkouts.json is neither read nor written.
 *
 * The module imports zod and the SDK, which the root package holds neither of (Budgets): load
 * it through test/helpers/plugin-schema-source.ts like the schema tests, and skip where the
 * plugin's deps are absent or node cannot strip types. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadPluginSource, pluginSchemaSkip } from "./helpers/plugin-schema-source.js";
import { tmpdir } from "./fixtures/repo-fixtures.js";
import { waitFor } from "./helpers/wait.js";

/** The entry module's default export and the answer contract, typed as the tests use them. */
interface EntryModule {
  default: (server: FakeServer) => () => void;
}
interface CardsModule {
  tumwaterAnswerContract: object;
}

/** The SDK context surface `contribute()` touches: the provider registration, hook
 * registration (each returning its unregistrant), the four RPC handler registrations, the
 * usage source registration, and the notification channel. */
interface FakeServer {
  registerProvider(provider: unknown): void;
  addHook(name: string, handler: unknown): () => void;
  handle(contract: object, handler: unknown): void;
  registerUsageSource(source: unknown): void;
  readonly notifications: { send(input: unknown): Promise<void> };
}

/** The answer handler's call shape: the RPC input and the context whose `paseo` the entry
 * captures for appendCard. */
interface AnswerInput {
  cwd: string;
  question: number;
  decision: string;
  title: string;
}
type AnswerHandler = (input: AnswerInput, context: { paseo: object }) => Promise<unknown>;

const entryModule = await loadPluginSource<EntryModule>("index.server.ts");
const cardsModule = await loadPluginSource<CardsModule>("shared/cards.ts");
const contribute = entryModule?.default as (server: FakeServer) => () => void;
const answerContract = cardsModule?.tumwaterAnswerContract as object;

/** A started entry: the fake server what `contribute()` registered against, the answer
 * handler pulled out of it, the console.error lines the handshake logged, and the shim
 * directory whose `answer.txt` and `fail` marker each test sets before calling the handler. */
interface StartedEntry {
  server: FakeServer;
  providers: unknown[];
  usageSources: unknown[];
  handlers: Map<object, unknown>;
  logged: string[];
  dir: string;
  answer: AnswerHandler;
  /** Dispose the entry and restore PATH, HOME and console.error — after the last handler call. */
  stop(): void;
}

/** Start the entry against a fake SDK context and a fake `tumwater` on PATH, and wait for the
 * handshake's failure log — the entry is then registered and inert, exactly as the handshake's
 * own failure contract leaves it. `answer` and the `fail` marker are written per test. */
async function startEntry(): Promise<StartedEntry> {
  const dir = tmpdir("tumwater-entry-");
  const shim = path.join(dir, "tumwater");
  fs.writeFileSync(
    shim,
    [
      "#!/bin/sh",
      'if [ "$2" = "status" ]; then',
      '  echo "shim: status refused" >&2',
      "  exit 1",
      "fi",
      'if [ "$2" = "control" ]; then',
      `  printf '%s\\n' "$@" > "${path.join(dir, "argv.txt")}"`,
      `  echo call >> "${path.join(dir, "calls.txt")}"`,
      '  if [ -f "' + path.join(dir, "preflag") + '" ]; then',
      '    case " $* " in',
      '      *" --expect-title "*)',
      `        printf '%s\\n' '{"contract":1,"error":"usage","message":"unknown argument: --expect-title"}'`,
      "        exit 2",
      "        ;;",
      "    esac",
      "  fi",
      "fi",
      `cat "${path.join(dir, "answer.txt")}"`,
      'if [ -f "' + path.join(dir, "fail") + '" ]; then',
      "  exit 1",
      "fi",
      "exit 0",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  fs.chmodSync(shim, 0o755);
  fs.writeFileSync(path.join(dir, "answer.txt"), "{}");

  const providers: unknown[] = [];
  const usageSources: unknown[] = [];
  const hooks = new Map<string, unknown>();
  const handlers = new Map<object, unknown>();
  const server: FakeServer = {
    registerProvider: (provider) => void providers.push(provider),
    addHook: (name, handler) => {
      hooks.set(name, handler);
      return () => void hooks.delete(name);
    },
    handle: (contract, handler) => void handlers.set(contract, handler),
    registerUsageSource: (source) => void usageSources.push(source),
    notifications: { send: async () => {} },
  };

  const realPath = process.env.PATH;
  const realHome = process.env.HOME;
  const realError = console.error;
  const logged: string[] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
  process.env.PATH = `${dir}:${realPath}`;
  // The registry reads the checkouts document at construction and saves it on stop(), through
  // defaultCheckoutsFile()'s os.homedir() — point HOME at the tmpdir so neither touches the
  // user's real ~/.config/tumwater-paseo/checkouts.json.
  process.env.HOME = path.join(dir, "home");
  let dispose: () => void = () => {};
  try {
    dispose = contribute(server);
    await waitFor(() => logged.length > 0, "the start handshake's failure log", 15_000);
  } catch (error) {
    process.env.PATH = realPath;
    process.env.HOME = realHome;
    console.error = realError;
    throw error;
  }
  const answer = handlers.get(answerContract) as AnswerHandler;
  return {
    server,
    providers,
    usageSources,
    handlers,
    logged,
    dir,
    answer,
    stop: () => {
      dispose();
      process.env.PATH = realPath;
      process.env.HOME = realHome;
      console.error = realError;
    },
  };
}

/** The argv the shim recorded for the control call, one argument per line. */
function recordedArgv(dir: string): string[] {
  return fs.readFileSync(path.join(dir, "argv.txt"), "utf8").trimEnd().split("\n");
}

/** How many control calls the shim recorded — a rerun counts as its own call. */
function controlCalls(dir: string): number {
  const file = path.join(dir, "calls.txt");
  if (!fs.existsSync(file)) return 0;
  return fs.readFileSync(file, "utf8").trim().split("\n").length;
}

test(
  "the failed handshake logs one line naming the reason and the update URL, and stays inert",
  { skip: pluginSchemaSkip },
  async () => {
    const entry = await startEntry();
    try {
      // The documented failure contract: one console.error line naming the reason (the CLI's
      // failure sentence, which carries the shim's stderr) and what to update; the provider
      // stays registered, and — the handshake never passed — no usage source registers.
      assert.equal(entry.logged.length, 1);
      const line = entry.logged[0] ?? "";
      assert.ok(line.startsWith("[tumwater] "), line);
      assert.ok(line.includes("shim: status refused"), line);
      assert.ok(
        line.endsWith("— update tumwater from https://github.com/znation/tumwater#install"),
        line,
      );
      assert.equal(entry.providers.length, 1);
      // The registration the entry hands the SDK: the ACP provider named `tumwater` — the
      // rest of its shape is the SDK's and server/provider.ts's own contract.
      assert.equal((entry.providers[0] as { id?: unknown }).id, "tumwater");
      assert.equal(entry.usageSources.length, 0);
      assert.equal(entry.handlers.size, 4);
      assert.ok(entry.handlers.has(answerContract));
    } finally {
      entry.stop();
    }
  },
);

test(
  "the answer handler runs the control argv the CLI parser reads",
  { skip: pluginSchemaSkip },
  async () => {
    const entry = await startEntry();
    try {
      fs.writeFileSync(path.join(entry.dir, "answer.txt"), '{"ok":true,"message":"answered"}');
      await entry.answer(
        { cwd: "/repo/checkout", question: 7, decision: "accept", title: "Ship the merge?" },
        { paseo: {} },
      );
      assert.deepEqual(recordedArgv(entry.dir), [
        "paseo",
        "control",
        "--cwd",
        "/repo/checkout",
        "--action",
        "answer",
        "--question",
        "7",
        "--decision",
        "accept",
        "--expect-title",
        "Ship the merge?",
        "--contract",
        "1",
      ]);
    } finally {
      entry.stop();
    }
  },
);

test(
  "a failed CLI call passes its own message through as the answer's failure",
  { skip: pluginSchemaSkip },
  async () => {
    const entry = await startEntry();
    try {
      fs.writeFileSync(path.join(entry.dir, "answer.txt"), '{"message":"the team is paused"}');
      fs.writeFileSync(path.join(entry.dir, "fail"), "");
      const answer = await entry.answer(
        { cwd: "/repo/checkout", question: 7, decision: "accept", title: "Ship the merge?" },
        { paseo: {} },
      );
      assert.deepEqual(answer, { ok: false, message: "the team is paused" });
      assert.equal(controlCalls(entry.dir), 1, "a failure that is not the usage refusal is not rerun");
    } finally {
      entry.stop();
    }
  },
);

test(
  "an answer that is not an object reads as the unexpected shape",
  { skip: pluginSchemaSkip },
  async () => {
    const entry = await startEntry();
    try {
      fs.writeFileSync(path.join(entry.dir, "answer.txt"), "42");
      const answer = await entry.answer(
        { cwd: "/repo/checkout", question: 7, decision: "accept", title: "Ship the merge?" },
        { paseo: {} },
      );
      assert.deepEqual(answer, { ok: false, message: "the answer call returned an unexpected shape" });
    } finally {
      entry.stop();
    }
  },
);

test(
  "an object answer with no message reads as carrying no message",
  { skip: pluginSchemaSkip },
  async () => {
    const entry = await startEntry();
    try {
      fs.writeFileSync(path.join(entry.dir, "answer.txt"), '{"ok":true}');
      const answer = await entry.answer(
        { cwd: "/repo/checkout", question: 7, decision: "accept", title: "Ship the merge?" },
        { paseo: {} },
      );
      assert.deepEqual(answer, { ok: false, message: "the answer call carried no message" });
    } finally {
      entry.stop();
    }
  },
);

test(
  "an install that predates the flag reruns the control call once without --expect-title",
  { skip: pluginSchemaSkip },
  async () => {
    const entry = await startEntry();
    try {
      // The pre-flag install's usage document on stdout with exit 2: the failure mapping hands
      // the handler exactly `unknown argument: --expect-title`, which is the rerun's trigger.
      fs.writeFileSync(
        path.join(entry.dir, "answer.txt"),
        '{"ok":true,"message":"answered without the guard"}',
      );
      fs.writeFileSync(path.join(entry.dir, "preflag"), "");
      const reply = await entry.answer(
        { cwd: "/repo/checkout", question: 7, decision: "accept", title: "Ship the merge?" },
        { paseo: {} },
      );
      assert.deepEqual(reply, { ok: true, message: "answered without the guard" });
      assert.equal(controlCalls(entry.dir), 2, "the handler makes a second control call");
      const argv = recordedArgv(entry.dir);
      assert.ok(!argv.includes("--expect-title"), "the rerun carries no --expect-title");
      assert.ok(argv.includes("accept"), "the rerun still carries the decision");
    } finally {
      entry.stop();
    }
  },
);

test(
  "an ok answer with a message resolves ok with that message",
  { skip: pluginSchemaSkip },
  async () => {
    const entry = await startEntry();
    try {
      fs.writeFileSync(path.join(entry.dir, "answer.txt"), '{"ok":true,"message":"answered question 7"}');
      const answer = await entry.answer(
        { cwd: "/repo/checkout", question: 7, decision: "accept", title: "Ship the merge?" },
        { paseo: {} },
      );
      assert.deepEqual(answer, { ok: true, message: "answered question 7" });
    } finally {
      entry.stop();
    }
  },
);

test(
  "a not-ok answer with a message resolves failed with that message",
  { skip: pluginSchemaSkip },
  async () => {
    const entry = await startEntry();
    try {
      fs.writeFileSync(
        path.join(entry.dir, "answer.txt"),
        '{"ok":false,"message":"question 7 is already answered"}',
      );
      const answer = await entry.answer(
        { cwd: "/repo/checkout", question: 7, decision: "accept", title: "Ship the merge?" },
        { paseo: {} },
      );
      assert.deepEqual(answer, { ok: false, message: "question 7 is already answered" });
    } finally {
      entry.stop();
    }
  },
);
