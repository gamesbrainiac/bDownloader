#!/usr/bin/env node
// On Windows only the program for plugin files may hold their engine. It is started without any rights, and the app is not, so the app
// must not be able to open such a file itself (docs/findings/windows-plugins.md).
//
//   node engine.mjs bdownloader.exe bdownloader-plugins.exe
//
// Exit: 0 passed, 1 the engine is missing or in the wrong place.
import { readFileSync } from 'node:fs';

// Words of WAMR's interpreter for broken files. The trial's hostile files show that the engine in the program works.
const ENGINE = ['unsupported opcode', 'section size mismatch: function body END opcode expected'];

const has = (program) => ENGINE.map((words) => program.includes(words));

/** What is wrong, or nothing. */
export function misplaced(app, worker) {
  if (has(app).some(Boolean)) return 'the app holds the engine for plugin files, and would run them with all its rights';
  return has(worker).every(Boolean) ? '' : 'the program for plugin files has no engine';
}

if (process.argv[1]?.endsWith('engine.mjs')) {
  const wrong = misplaced(readFileSync(process.argv[2]), readFileSync(process.argv[3]));
  if (wrong) {
    console.error(`engine: ${wrong}`);
    process.exitCode = 1;
  }
}
