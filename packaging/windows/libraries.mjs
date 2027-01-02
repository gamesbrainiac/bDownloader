#!/usr/bin/env node
// Checks the program that runs plugin files on Windows. It is started without the window system, and a program that
// loads a library of it at its start then ends at once (docs/findings/windows-plugins.md). So it may only need these.
//
//   node libraries.mjs bdownloader-plugins.exe
//
// Libraries that these load themselves are not seen here. The Windows trial asks the running program.
// Exit: 0 passed, 1 it needs another library, or is no program for Windows.
import { readFileSync } from 'node:fs';

const WELCOME = /^(kernel32|ntdll|advapi32|ws2_32|bcrypt|bcryptprimitives|ucrtbase|api-ms-win-(core|crt)-[a-z0-9-]+)\.dll$/;

/** What it loads at its start, and then what it loads later. Microsoft's "PE Format" names the places. */
export function librariesOf(file) {
  const head = file.length >= 64 && file.toString('latin1', 0, 2) === 'MZ' ? file.readUInt32LE(0x3c) : file.length;
  if (head + 24 + 240 > file.length || file.toString('latin1', head, head + 4) !== 'PE\0\0') throw new Error('not a program for Windows');
  const optional = head + 24;
  if (file.readUInt16LE(optional) !== 0x20b) throw new Error('not for 64 bits');
  const sections = optional + file.readUInt16LE(head + 20);
  const placeOf = (address) => {
    for (let at = sections, n = file.readUInt16LE(head + 6); n; n--, at += 40) {
      const start = file.readUInt32LE(at + 12);
      if (address >= start && address < start + file.readUInt32LE(at + 16)) return address - start + file.readUInt32LE(at + 20);
    }
    throw new Error('its list of libraries cannot be read');
  };
  const found = [];
  // The list for the start, and the one for later: each with the size of an entry, and where the name is in it.
  for (const [entry, size, name] of [[1, 20, 12], [13, 32, 4]]) {
    const address = file.readUInt32LE(optional + 112 + 8 * entry);
    if (!address) continue;
    for (let at = placeOf(address); file.readUInt32LE(at + name); at += size) {
      const text = placeOf(file.readUInt32LE(at + name));
      found.push(file.toString('latin1', text, file.indexOf(0, text)).toLowerCase());
    }
  }
  // Each program needs at least kernel32.dll.
  if (!found.length) throw new Error('its list of libraries is empty');
  return found;
}

export const unwelcome = (libraries) => libraries.filter((name) => !WELCOME.test(name));

if (process.argv[1]?.endsWith('libraries.mjs')) {
  try {
    const others = unwelcome(librariesOf(readFileSync(process.argv[2])));
    if (others.length) throw new Error(`it needs ${others.join(', ')}`);
  } catch (e) {
    console.error(`libraries: ${process.argv[2]}: ${e.message}`);
    process.exitCode = 1;
  }
}
