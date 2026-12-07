/** The version of the `tumwater paseo` contract this plugin speaks (plans/paseo-plugin.md P3).
 * Every command the plugin runs names it with `--contract`, and every answer carries it back;
 * test/paseo-plugin.test.ts pins this number to `PASEO_CONTRACT` in src/paseo/paseo-contract.ts
 * so a contract bump on either side fails a check instead of shipping a silent mismatch. */

export const TUMWATER_CONTRACT = 1;
