#!/usr/bin/env node
// Makes the program for terminals out of the app's: the same file, but marked as one that Windows gives a console.
// `bdownloader` in a terminal starts the .com before the .exe, as with Visual Studio's devenv.com.
//
//   node console.mjs bdownloader.exe bdownloader.com
//
// Exit: 0 written, 1 it is no program with a window.
import { readFileSync, writeFileSync } from 'node:fs';

const WINDOW = 2;
const CONSOLE = 3;

/** The same program with a console. Microsoft's "PE Format" names the places. */
export function withConsole(program) {
  const out = Buffer.from(program);
  const head = out.length >= 64 && out.toString('latin1', 0, 2) === 'MZ' ? out.readUInt32LE(0x3c) : out.length;
  if (head + 24 + 70 > out.length || out.toString('latin1', head, head + 4) !== 'PE\0\0') throw new Error('not a program for Windows');
  const optional = head + 24;
  if (out.readUInt16LE(optional + 68) !== WINDOW) throw new Error('not a program with a window');
  // A signature would be wrong afterwards: sign both files, and only then.
  if (out.readUInt16LE(optional) !== 0x20b || out.readUInt32LE(optional + 112 + 4 * 8)) throw new Error('not for 64 bits, or signed already');
  out.writeUInt16LE(CONSOLE, optional + 68);
  out.writeUInt32LE(0, optional + 64); // the checksum, which only drivers need
  return out;
}

if (process.argv[1]?.endsWith('console.mjs')) {
  const [from, to] = process.argv.slice(2);
  try {
    writeFileSync(to, withConsole(readFileSync(from)));
  } catch (error) {
    console.error(`console: ${from}: ${error.message}`);
    process.exitCode = 1;
  }
}
