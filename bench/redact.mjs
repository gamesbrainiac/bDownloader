// The log of a run on GitHub is public. What a program printed goes there only through `redact`, which takes out what
// could name the machine or one installation.
const RULES = [
  [/[\x00-\x08\x0b-\x1f\x7f]|\x1b\[[0-9;]*m/g, ''],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>'],
  // What a web address asks with.
  [/(https?:\/\/[^\s?#]+)[?#]\S*/g, '$1?<removed>'],
  [/\b(?!127\.|0\.0\.0\.0)(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>'],
  [/(?:[0-9a-f]{1,4}:){4,}[0-9a-f]{0,4}|(?:[0-9a-f]{1,4}:)+:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?/gi, '<ip>'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>'],
  [/\b((?:[\w-]*(?:token|secret|session|passw\w*|serial|guid|uuid|key|uid|install\w*[ _-]?id|device[ _-]?id))["']?\s*[:=]\s*)[^\s,;)}\]]+/gi, '$1<removed>'],
  [/\b[0-9a-f]{12,}\b/gi, '<id>'],
  // A long word of letters and digits, such as a token. Names of classes have dots or no digits.
  [/(?<![\w+=-])(?=[\w+=-]*\d)(?=[\w+=-]*[A-Za-z])[\w+=-]{20,}/g, '<id>'],
  [/\b\d{7,}\b/g, '<n>'],
];

export function redact(text, names = []) {
  let out = String(text);
  for (const name of names.filter((n) => n.length > 2)) out = out.replaceAll(name, '<host>');
  for (const [what, by] of RULES) out = out.replace(what, by);
  return out.slice(0, 220);
}
