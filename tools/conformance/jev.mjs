// The client for Jev's HTTP API (https://docs.typesafe.ai/api). A failed call throws: it is never
// an answer. No error message holds the key, a response body or the text of a fetch error.
import { CONTEXT, MODEL, questionFor } from './questions.mjs';

const OFFICIAL = 'https://api.typesafe.ai';

// Jev takes 64k tokens per request and 32k per question. A byte is at most about one token, so
// these limits stay inside both. A larger single pair is sent alone, and the API judges its size.
const MAX_BYTES = 48_000;
const MAX_QUESTIONS = 20;

const RETRY = new Set([429, 503, 529]);
const RETRIES = 4;
const MAX_WAIT_SECONDS = 60;
const TIMEOUT_MS = 60_000;

export class ServiceError extends Error {}

function baseUrl(value) {
  if (!value) return OFFICIAL;
  let url;
  try { url = new URL(value); } catch { url = undefined; }
  const local = url?.protocol === 'http:' && url.hostname === '127.0.0.1';
  if (!url || !(local || url.origin === OFFICIAL) || url.username || url.password
    || url.pathname !== '/' || url.search || url.hash) {
    throw new ServiceError(`TYPESAFE_BASE_URL may only be ${OFFICIAL} or http://127.0.0.1:<port>`);
  }
  return url.origin;
}

export function batches(pairs) {
  const out = [];
  let size = 0;
  for (const pair of pairs) {
    const bytes = Buffer.byteLength(JSON.stringify(questionFor(pair)));
    if (!out.length || out.at(-1).length >= MAX_QUESTIONS || size + bytes > MAX_BYTES) {
      out.push([]);
      size = Buffer.byteLength(JSON.stringify(CONTEXT));
    }
    out.at(-1).push(pair);
    size += bytes;
  }
  return out;
}

// Seconds from a retry-after header, which holds seconds or a date.
function retryAfter(header) {
  if (header === null) return undefined;
  const seconds = /^\s*\d+(\.\d+)?\s*$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000;
  return Number.isFinite(seconds) ? Math.max(0, seconds) : undefined;
}

async function post(url, key, body) {
  for (let attempt = 0; ; attempt++) {
    let response;
    let answer;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      answer = await response.text();
    } catch (error) {
      const why = error.cause?.code ?? error.name;
      throw new ServiceError(`cannot reach the Jev API (${why})`);
    }
    if (response.ok) {
      try { return JSON.parse(answer); } catch { throw new ServiceError('the Jev API answered with something that is not JSON'); }
    }
    const { status } = response;
    if (status === 401 || status === 403) throw new ServiceError(`the API key in TYPESAFE_API_KEY was rejected (HTTP ${status})`);
    if (!RETRY.has(status)) throw new ServiceError(`the Jev API answered HTTP ${status}`);
    const wait = retryAfter(response.headers.get('retry-after')) ?? 0.5 * 2 ** attempt;
    if (attempt >= RETRIES || wait > MAX_WAIT_SECONDS) {
      throw new ServiceError(`the Jev API keeps answering HTTP ${status}; gave up after ${attempt + 1} tries`);
    }
    await new Promise((done) => setTimeout(done, wait * 1000));
  }
}

// [{ score, model }] for `pairs`, in their order.
export async function judge(pairs, env = process.env) {
  const key = env.TYPESAFE_API_KEY?.trim();
  if (!key) throw new ServiceError(`${pairs.length} pair(s) need judging, but TYPESAFE_API_KEY is not set`);
  if (/[^\x21-\x7e]/.test(key)) throw new ServiceError('TYPESAFE_API_KEY holds characters that no key has');
  const url = `${baseUrl(env.TYPESAFE_BASE_URL)}/v1/systemone`;

  const out = [];
  for (const batch of batches(pairs)) {
    const questions = Object.fromEntries(batch.map((pair, i) => [`pair_${i}`, questionFor(pair)]));
    const reply = await post(url, key, JSON.stringify({ model: MODEL, state: CONTEXT, questions }));
    for (let i = 0; i < batch.length; i++) {
      const score = reply?.answers?.[`pair_${i}`]?.noul;
      if (typeof score !== 'number' || !(score >= 0 && score <= 1) || typeof reply.model !== 'string') {
        throw new ServiceError('the Jev API did not answer every question with a probability and a model');
      }
      out.push({ score, model: reply.model });
    }
  }
  return out;
}
