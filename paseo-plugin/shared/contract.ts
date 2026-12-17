/** The version of the `tumwater paseo` contract this plugin speaks (plans/paseo-plugin.md P3).
 * Every command the plugin runs names it with `--contract`, and every answer carries it back;
 * test/paseo-plugin.test.ts pins this number to `PASEO_CONTRACT` in src/paseo/paseo-contract.ts
 * so a contract bump on either side fails a check instead of shipping a silent mismatch. */
export const TUMWATER_CONTRACT = 1;

/** The first tumwater release that answers `TUMWATER_CONTRACT`: 0.16.0 shipped `tumwater paseo`
 * and contract 1 together. OVERVIEW.md and README.md state it as the setup floor, and
 * test/paseo-plugin-overview.test.ts pins both to this constant. A contract bump raises it to the
 * tumwater release that ships the new contract. */
export const TUMWATER_FLOOR = "0.16.0";
