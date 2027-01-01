// Writes the made-up JDownloader folders beside this file: jd/ and damaged/.
//   node pkg/importer/fixtures/make.mjs
// Written from docs/protocols/jdownloader-files.md. No file of JDownloader is copied: every value
// here is invented, and the fields are only those that the document lists.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, crc32 } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const T = 1700000000000; // an invented time in milliseconds

/** A zip file with deflated entries, each the JSON of one value. */
function zip(entries) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const [name, value] of entries) {
    const text = Buffer.from(JSON.stringify(value));
    const data = deflateRawSync(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc32(text), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(text.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc32(text), 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(text.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    directory.push(central, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, list, end]);
}

const extraInfo = ['extraInfo', { rootPath: '/home/someone/jd', timeStamp: T }];

const pack = (uid, name, folder, properties = {}) =>
  ({ uid, name, downloadFolder: folder, created: T, modified: T, sorterId: '', properties, links: [] });

// A link whose address gave 404 when it was added: no size, no properties, and a final state.
const offline = (uid, name) => ({
  ...link(uid, name, { current: 0, finished: false }),
  size: -1, availablestatus: 'FALSE', finalLinkState: 'OFFLINE', properties: null,
});

function link(uid, name, { size = 4096, current = size, finished = true, enabled = true, chunks = null, properties = {} } = {}) {
  return {
    uid, name, url: `http://files.test/${name}`, host: 'files.test', size, current, enabled, created: T,
    finalLinkState: finished ? 'FINISHED' : null, availablestatus: 'TRUE', linkStatus: null,
    chunkProgress: chunks, propertiesString: null, urlProtection: 'UNSET',
    properties: {
      FINAL_FILENAME: name, fixName: name, VERIFIEDFILESIZE: size, ServerComaptibleForByteRangeRequest: true,
      PROPERTY_RESUMEABLE: false, requestType: 'HEAD', optionSet: [], DOWNLOADTIME: 2000,
      ...(finished ? { FINISHTIME: T } : {}), ...properties,
    },
  };
}

// Two packages and five links: finished, half-finished, offline, with a priority, a comment and a
// download password, and disabled before it started. The second package has a comment and a priority.
const downloads = zip([
  ['00', pack(1, 'Made Up One', '/data/dl/Made Up One')],
  ['00_00', link(11, 'ok.zip')],
  ['00_01', link(12, 'slow.zip', { size: 3000000, current: 1500000, finished: false, chunks: [499999, 1499999, 2499999] })],
  ['00_02', offline(13, 'gone.zip')],
  ['01', pack(2, 'Made Up Two', '/data/other/Made Up Two', { COMMENT: 'a made-up comment', PRIORITY: 'HIGHEST' })],
  ['01_00', link(21, 'later.zip', { properties: { PRIORITY2: 'HIGH', COMMENT: 'a made-up comment', pass: 'made-up-pass-3' } })],
  ['01_01', link(22, 'off.zip', { enabled: false, current: 0, finished: false })],
  extraInfo,
]);

const grabbed = zip([
  ['00', {
    uid: 3, name: 'Made Up Grabber', downloadFolder: '<jd:packagename>', comment: null, priority: 'DEFAULT',
    type: 'NORMAL', packageID: '', sorterId: '', expanded: false, created: T, modified: T, links: [],
  }],
  ['00_00', {
    uid: 31, id: null, name: null, enabled: true, created: T, archiveInfo: null,
    originDetails: { id: 'ADD_LINKS_DIALOG', details: null }, sourceUrls: ['http://files.test/grab.zip'],
    downloadLink: link(32, 'grab.zip', { current: 0, finished: false }),
  }],
  extraInfo,
]);

const settings = {
  'org.jdownloader.settings.GeneralSettings': {
    defaultdownloadfolder: '/data/dl', maxsimultanedownloads: 5, maxsimultanedownloadsperhost: 2,
    maxdownloadsperhostenabled: true, maxchunksperfile: 3, maxpluginretries: 7, downloadspeedlimit: 2048000,
    downloadspeedlimitenabled: true, iffileexistsaction: 'SKIP_FILE',
  },
  'org.jdownloader.gui.views.linkgrabber.addlinksdialog.LinkgrabberSettings': { linkgrabberautoconfirmenabled: true },
  'org.jdownloader.settings.GraphicalUserInterfaceSettings': { clipboardmonitored: false },
  'org.jdownloader.api.RemoteAPIConfig': { externinterfaceenabled: true },
  'org.jdownloader.settings.InternetConnectionSettings.customproxylist': [
    { enabled: true, filter: null, proxy: { type: 'NONE', address: null, port: 80, username: null, password: null } },
  ],
};

function folder(name, files) {
  const cfg = join(here, name, 'cfg');
  rmSync(join(here, name), { recursive: true, force: true });
  mkdirSync(cfg, { recursive: true });
  for (const [file, bytes] of Object.entries(files)) writeFileSync(join(cfg, file), bytes);
}

const json = Object.fromEntries(Object.entries(settings).map(([n, v]) => [`${n}.json`, JSON.stringify(v)]));

folder('jd', {
  ...json,
  'downloadList.zip': zip([extraInfo]),
  'downloadList2.zip': downloads,
  'linkcollector3.zip': grabbed,
  // Sixteen made-up bytes: the importer never reads an account file.
  'org.jdownloader.settings.AccountSettings.accounts.ejs': Buffer.alloc(16, 0xa5),
});

// The newest list is cut short, as after a crash; the one before it is whole.
folder('damaged', {
  ...json,
  'downloadList2.zip': downloads,
  'downloadList3.zip': downloads.subarray(0, Math.floor(downloads.length / 2)),
});
