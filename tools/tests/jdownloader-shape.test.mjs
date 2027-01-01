// The filter of the JDownloader run: its log is public.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { json, safeKey, safeName, scrub, shape, unzip } from '../../docs/findings/jdownloader/shape.mjs';

// Made up: nothing here comes from a real installation.
const ID = '3f2a9c1d77b04e5a8c6d1e2f3a4b5c6d';
const UUID = '123e4567-e89b-12d3-a456-426614174000';
const madeUp = {
  uid: 1798812794485,
  devicename: 'runner-host-7',
  userID: 4242,
  token: 'SECRETTOKEN',
  apikey: ID,
  email: 'someone@example.org',
  homepath: '/home/runner/jd',
  name: 'Made Up One',
  url: 'http://files.test:8000/ok.zip',
  other: 'http://private.example.org/x',
  priority: 'HIGH',
  enabled: false,
  size: 2048,
  created: 1798812794485,
  maxsimultanedownloads: 5,
  packagecount: 7,
  nested: [{ [ID]: 'x', [UUID]: 1, state: 'FINISHED', sessionId: 99, note: 'runner-host-7' }],
};
const FORBIDDEN = [ID, UUID, 'runner-host-7', '4242', 'SECRETTOKEN', 'someone@', '/home/runner', 'private.example', '1798812794485'];

test('no identifier, key, host name or unknown string is printed', () => {
  for (const policy of ['settings', 'list']) {
    const text = shape(madeUp, policy).join('\n');
    for (const bad of FORBIDDEN) assert.ok(!text.includes(bad), `${policy}: ${bad}\n${text}`);
  }
});

test('the format and our own values are printed', () => {
  const list = shape(madeUp, 'list').join('\n');
  assert.match(list, /\$\.name: string \{"Made Up One"\}/);
  assert.match(list, /\$\.url: string \{"http:\/\/files\.test:8000\/ok\.zip"\}/);
  assert.match(list, /\$\.priority: string \{"HIGH"\}/);
  assert.match(list, /\$\.enabled: boolean \{false\}/);
  assert.match(list, /\$\.size: integer \{2048\}/);
  assert.match(list, /\$\.created: integer$/m);
  assert.match(list, /\$\.nested\[\]\.state: string \{"FINISHED"\}/);
  assert.match(list, /\$\.nested\[\]\.<key>: /);
  assert.match(list, /\$\.email: string$/m);
});

test('of settings, only those that the import takes over show their value', () => {
  const settings = shape(madeUp, 'settings').join('\n');
  assert.match(settings, /\$\.maxsimultanedownloads: integer \{5\}/);
  assert.match(settings, /\$\.packagecount: integer$/m);
  assert.deepEqual(shape(7, 'settings', 'maxchunksperfile'), ['$: integer {7}']);
  assert.deepEqual(shape(7, 'settings', 'somecounter'), ['$: integer']);
  assert.deepEqual(shape(7, 'settings', 'accountID'), ['$: integer']);
});

test('names and lines lose their identifiers', () => {
  assert.equal(safeName('downloadList12.zip'), 'downloadList12.zip');
  assert.equal(safeName(`cfg-${ID}.json`), 'cfg-HEX.json');
  assert.equal(safeName(`a ${UUID}`), '<name>');
  assert.equal(safeKey('downloadPassword'), 'downloadPassword');
  assert.equal(safeKey(ID), '<key>');
  const line = scrub(`::set-output ${ID} ${UUID} 1798812794485 on runner-host-7`, ['runner-host-7']);
  assert.equal(line, ': :set-output <hex> <uuid> <number> on <hidden>');
});

/** A zip file with deflated entries, made here. */
function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    directory.push(central, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

test('a list file is read entry by entry, and a cut one is refused', () => {
  const file = zip([['0', '{"name":"Made Up One"}'], ['0_0', '{"url":"x"}']]);
  assert.deepEqual(unzip(file).map((e) => [e.name, json(e.data)]), [['0', { name: 'Made Up One' }], ['0_0', { url: 'x' }]]);
  assert.throws(() => unzip(file.subarray(0, file.length - 30)), /cut short/);
  assert.equal(json(Buffer.from('no')), undefined);
});
