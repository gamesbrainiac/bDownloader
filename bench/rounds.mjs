// What makes a number count, without containers: waiting until the links are given, a case that failed and is tried
// once more, and whether enough rounds are left to say anything.
import { now, sleep } from './tools.mjs';

/**
 * Waits until the server has been quiet for `still` ms: no open connection, no new request and no data sent. `look`
 * gives { open, requests }, and `sent` the bytes that the server has sent, which is read around the wait alone: what
 * `look` itself makes the server send does not count. A connection that is still open after `hangUpAfter` ms, such as one that a check of a
 * link has left, is ended by `hangUp`, so that it sends nothing later. Fails if it is not quiet within `limit` ms.
 */
export async function untilQuiet({ look, sent, hangUp, still = 1000, hangUpAfter = 10_000, limit = 30_000, clock = now, wait = sleep }) {
  const began = clock();
  let last = await look();
  let since = clock();
  let hungUp = false;
  let more = 0;
  for (;;) {
    const mark = sent();
    await wait(100);
    // A few bytes are only what a connection says about itself.
    const sending = sent() - mark > 2000;
    const seen = await look();
    const moved = sending || seen.requests !== last.requests;
    more += seen.requests - last.requests;
    last = seen;
    if (seen.open || moved) since = clock();
    if (clock() - since >= still) return { hungUp, waited_ms: clock() - began };
    if (clock() - began >= limit) {
      throw new Error(`the server was not quiet within ${limit / 1000} s after the links were given: ${seen.open} connections open, ${more} new requests while waiting`);
    }
    if (!hungUp && seen.open && clock() - began >= hangUpAfter) {
      hungUp = true;
      await hangUp();
    }
  }
}

/**
 * Does `work`, and once more if it fails, unless the program did not come up: that would cost minutes again. `failed` is
 * told each time. Gives `measured`, `repeated` or `missing`.
 */
export async function twice(work, failed) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await work();
      return attempt === 1 ? 'measured' : 'repeated';
    } catch (error) {
      await failed(error, attempt);
      if (attempt === 2 || error.notUp) return 'missing';
    }
  }
}

/** Fewer good runs than this say nothing, unless fewer rounds were asked for. */
export const NEEDED = 3;

/** The cases of `rows` with too few good rounds, from the rows of kind `case`: one for each round that was to have it. */
export function tooFew(rows) {
  const cases = new Map();
  for (const { kind, round: _round, outcome, why: _why, ...where } of rows) {
    if (kind !== 'case') continue;
    const key = JSON.stringify(where);
    const found = cases.get(key) ?? cases.set(key, { ...where, good: 0, planned: 0 }).get(key);
    found.planned += 1;
    if (outcome !== 'missing') found.good += 1;
  }
  return [...cases.values()].map((c) => ({ ...c, needed: Math.min(NEEDED, c.planned) })).filter((c) => c.good < c.needed);
}

/** What the front logged from `since` on, a line for each request, with what was done in between at `marks`. */
export function requestLines(answers, since, marks = {}) {
  const seconds = (ms) => (ms / 1000).toFixed(3);
  return [
    ...answers.filter((a) => a.begin >= since).map((a) => [a.begin,
      `${a.method} ${a.path} ${a.range ?? '{}'} ${a.status}, ${a.bytes} bytes in ${seconds(a.end - a.begin)} s, ${a.how}`]),
    ...Object.entries(marks).map(([what, at]) => [at, what]),
  ].sort((a, b) => a[0] - b[0]).map(([at, what]) => `+${seconds(at - since)} s ${what}`);
}
