/** Time fixtures shared by tests that need a fixed clock.
 *
 * `NOW` is the suite's one fixed test instant: 1_800_000_000_000 ms (late January 2027),
 * far enough ahead that deadlines computed from it (`NOW + minutes`, `NOW - days`) read as
 * future or past against any plausible real `Date.now()` during the test, and far enough
 * back from nothing in particular that it never collides with a recorded real timestamp.
 * Tests that pin `Date` (mock timers) or compute ages and countdowns import it instead of
 * hand-declaring the literal, so one edit moves every clock-bearing expectation. */
export const NOW = 1_800_000_000_000;
