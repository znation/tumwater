/** The run command's synopsis — one string so the sites cannot drift apart when the command's
 * shape changes: cli.ts's dispatcher gate and cmdRunDetail's arity and unknown-role guards fail
 * with it, and cli-help-text.ts interpolates it into `help history`'s usage line. It lives in
 * its own import-free module because cli-help-text.ts sits on the dispatcher's static import
 * path (pinned by test/cli-startup-imports.test.ts) and run-detail.ts's closure is far too
 * large to follow. */
export const RUN_DETAIL_USAGE = "tumwater history <role> (<n> | --last [--result <class>[,...]] [--model <selector>[,...]]) [-f/--follow] [--stat] [--patch] [--transcript [--prompt] [--grep <text>]] [--json]";
