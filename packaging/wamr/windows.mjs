#!/usr/bin/env node
// Lets a COPY of pkg/wasm, which ./add has given the engine's source, compile it on Windows too. ../windows/build.ps1 does this after it has built
// the app, and then builds the program for plugin files. So the engine is only in the program that is started without any rights.
//
//   node windows.mjs PKG_COPY
//
// Exit: 0 changed, 1 the package is not as it was.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OFF = 'windows: Link { c_sources: ["absent.c"] }';
const PLATFORM = 'wamr/core/shared/platform';

/** The same files as on Linux, with WAMR's own for Windows in the place of those for Linux. */
export function withEngine(text) {
  const from = text.indexOf('linux: Link {');
  const to = text.indexOf('macos: Link {');
  if (from < 0 || to < from || text.split(OFF).length !== 2) throw new Error('pkg/wasm compiles the engine in another way now');
  const linux = [...text.slice(from, to).matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const list = (names) => names.map((name) => `                "${name}"\n`).join('');
  const sources = linux.filter((name) => name.endsWith('.c') && !name.startsWith(`${PLATFORM}/`))
    .concat(['platform_init', 'win_malloc', 'win_memmap', 'win_thread', 'win_time'].map((name) => `${PLATFORM}/windows/${name}.c`), `${PLATFORM}/common/memory/mremap.c`);
  const folders = linux.filter((name) => name.startsWith('wamr/') && !name.endsWith('.c')).map((name) => name.replace(/platform\/linux$/, 'platform/windows'));
  return text.replace(OFF, `windows: Link {\n            c_sources: [\n${list(sources)}            ]\n            include_dirs: [\n${list(folders)}            ]\n`
    + '            c_flags: ["-DBH_PLATFORM_WINDOWS", "-DHAVE_STRUCT_TIMESPEC"]\n            libs: ["advapi32"]\n        }');
}

if (process.argv[1]?.endsWith('windows.mjs')) {
  const file = join(process.argv[2], 'package.blood');
  try {
    if (!existsSync(join(process.argv[2], 'wamr'))) throw new Error('run packaging/wamr/add first');
    writeFileSync(file, withEngine(readFileSync(file, 'utf8')));
  } catch (e) {
    console.error(`wamr: ${e.message}`);
    process.exitCode = 1;
  }
}
