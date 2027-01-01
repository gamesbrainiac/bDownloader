// What may be printed about JDownloader's files. The log is public, so this prints their format:
// names, types, and only those values that we made up or that cannot identify anyone.
// Tested by tools/tests/jdownloader-shape.test.mjs.
import { inflateRawSync } from 'node:zlib';

/** Strings that we made up ourselves, and the beginnings of such strings. */
export const OWN = {
  exact: [
    'Made Up One', 'Made Up Two', 'Made Up Grabber', 'Made Up Job', 'made-up-pass-1', 'made-up-pass-2',
    'a made-up comment', 'ok.zip', 'slow.zip', 'fail.zip', 'off.zip', 'later.zip', 'grab.zip',
    'job.zip', 'fast.zip', 'queued.zip', 'disabled.zip', 'broken.zip', 'offline.zip', 'secret.zip',
    'plain.zip', 'Made Up Three', 'made-up-pass-3', '<jd:packagename>',
  ],
  prefixes: ['http://files.test:8000/', '/data/dl'],
};

// Numbers and booleans of settings are printed only for the settings that the import takes over.
const IMPORTED = /speed|simult|chunk|downloadfolder|fileexist|retr|extract|archive|password|unpack|autostart|autoconfirm|clipboard|folderwatch|externinterface|clicknload|proxy|enabled/i;
// A value under such a name is never printed, whatever it is.
const ID_NAME = /([a-z]ID|Id|^id)$/;
const PRIVATE_NAME = /uid|uuid|guid|token|secret|session|key$|hash|serial|email|user|account|device|^mac/i;
const sensitive = (key) => ID_NAME.test(key) || PRIVATE_NAME.test(key);
const ENUM = /^[A-Z]{2,}(_[A-Z]+)*$/;
const KEY = /^[A-Za-z_$][A-Za-z0-9_.$ -]{0,59}$/;

export function safeKey(key) {
  const digits = key.replace(/\D/g, '').length;
  return KEY.test(key) && digits <= 3 && !/[0-9a-f]{16}/i.test(key) ? key : '<key>';
}

export function safeName(name) {
  const short = name.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, 'UUID')
    .replace(/[0-9a-f]{16,}/gi, 'HEX')
    .replace(/\d{7,}/g, 'N');
  return /^[A-Za-z0-9_.()[\]-]{1,140}$/.test(short) ? short : '<name>';
}

/** Takes identifiers out of any line, whatever made it. */
export function scrub(line, secrets = []) {
  let out = String(line);
  for (const secret of secrets) {
    if (secret && secret.length >= 4) out = out.split(secret).join('<hidden>');
  }
  return out
    .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/[0-9a-f]{16,}/gi, '<hex>')
    .replace(/\d{10,}/g, '<number>')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '?')
    .replace(/^::/, ': :');
}

function ownString(value) {
  return OWN.exact.includes(value) ||
    (OWN.prefixes.some((p) => value.startsWith(p)) && /^[A-Za-z0-9 /:._?=&-]{1,120}$/.test(value));
}

function describeString(value, key) {
  if (ownString(value)) return ['string', JSON.stringify(value)];
  if (ENUM.test(value) && value.length <= 30 && !sensitive(key)) return ['string', JSON.stringify(value)];
  if (value === '') return ['string(empty)'];
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return ['string(url)'];
  if (/^([A-Za-z]:\\|\/)/.test(value)) return ['string(path)'];
  if (/^-?\d+$/.test(value)) return ['string(digits)'];
  if (/^\s*[[{]/.test(value)) return ['string(json?)'];
  return ['string'];
}

function describe(value, key, policy) {
  if (value === null) return ['null'];
  if (typeof value === 'string') return describeString(value, key);
  const imported = policy === 'list' || IMPORTED.test(key);
  if (typeof value === 'boolean') return imported ? ['boolean', String(value)] : ['boolean'];
  const plain = imported && !sensitive(key) && Number.isInteger(value) && Math.abs(value) < 1e8;
  const type = Number.isInteger(value) ? 'integer' : 'number';
  return plain ? [type, String(value)] : [type];
}

/**
 * One line for each path in the value: `path: types {values}`. Items of a list share one line.
 * `policy` is `settings` or `list`. `name` is the setting's name when the whole value is one.
 */
export function shape(value, policy = 'settings', name = '') {
  const found = new Map();
  const walk = (node, path, key) => {
    let entry = found.get(path);
    if (!entry) found.set(path, (entry = { types: new Set(), values: new Set() }));
    if (Array.isArray(node)) {
      entry.types.add(node.length ? 'array' : 'array(empty)');
      for (const item of node) walk(item, `${path}[]`, key);
    } else if (node !== null && typeof node === 'object') {
      entry.types.add(Object.keys(node).length ? 'object' : 'object(empty)');
      for (const [k, v] of Object.entries(node)) walk(v, `${path}.${safeKey(k)}`, k);
    } else {
      const [type, text] = describe(node, key, policy);
      entry.types.add(type);
      if (text !== undefined && entry.values.size < 12) entry.values.add(text);
    }
  };
  walk(value, '$', name);
  return [...found].map(([path, { types, values }]) =>
    `${path}: ${[...types].join('|')}${values.size ? ` {${[...values].join(', ')}}` : ''}`);
}

/** The entries of a zip file, in the order of its directory. */
export function unzip(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('not a zip file, or cut short');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('damaged zip directory');
    const flags = buffer.readUInt16LE(at + 8);
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const raw = buffer.subarray(start, start + size);
    const encrypted = (flags & 1) !== 0;
    const data = encrypted || ![0, 8].includes(method) ? null : method === 8 ? inflateRawSync(raw) : raw;
    entries.push({ name, method, encrypted, data });
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return entries;
}

/** JSON text as a value, or undefined when it is not JSON. */
export function json(data) {
  try {
    return JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
}
