# JDownloader 2's settings and list files

For the import. Learned from what an unmodified JDownloader writes, never from its code. Made-up
examples of every field are in `pkg/importer/fixtures/` (`make.mjs` writes them).

## The runs
GitHub runner (ubuntu-24.04), 1 January 2027, workflow `jdownloader formats`: installed, then driven
through its local API. JDownloader revision 48637 (`update/versioninfo/JD/rev` 19308, `JDU` 19349).
Install: 31 and 35 s, 91 MiB (`docker/jdownloader/install.sh`). The public log holds names, types and
our made-up values only.

- **Run 1**, **Run 2**: that run showed it. **Run**: run 1.
- **Inferred**: follows from what a run showed, but was not shown directly.
- **Open**: not known. The import must not rely on it.

## Lists
`cfg/downloadList<N>.zip` is the download list, `cfg/linkcollector<N>.zip` the link grabber. (Run)

- **Numbers**: the first file has none (`downloadList.zip`), then 1, 2, 3 and on. A save that
  changes a list writes a new file; older ones stay (six were seen). Old ones are removed: after the
  last session `linkcollector.zip` was gone. (Run)
- **Which to read**: the highest number; no number counts as the lowest. Compare numbers, not
  names or times. If that file does not open as a zip, or an entry is not JSON, take the next lower
  one and say so. (Order: run. The fallback is our rule.)
- **Saved when**: the grabber list was rewritten while the program ran. The download list was not
  written during 8 s of downloading before a kill, so progress since its last save is lost. (Run)
- **After a kill** (`SIGKILL`): the same files, none damaged, and a link added seconds before was
  there after a restart. The file `JD2.lock` stays. A kill in the middle of a write was not tried. (Run 1)
- **Zip**: deflate, not encrypted. Every entry is one JSON object. (Run)
- **Entries**: `00`, `01`: packages. `00_00`, `00_01`: links of package `00`. `extraInfo`:
  `rootPath` (string path) and `timeStamp` (integer). A package's own `links` is `[]`. (Run) That the
  numbers give the order shown is inferred: it was not the order of adding. Links were numbered by
  name, which fits the automatic sorting being on (`autosortchildrenenabled`). Names beyond 99 are open.

### Package, download list
| Field | Type | Meaning |
|---|---|---|
| `name` | string | Run |
| `downloadFolder` | string | full path, with the package's own folder: `/data/dl/custom/Made Up Two` (Run) |
| `uid` | integer | inferred: identity |
| `created`, `modified` | integer | inferred: milliseconds since 1970 |
| `sorterId` | string | open |
| `properties` | object | `COMMENT` (string) and `PRIORITY` (`"HIGHEST"` seen); `{}` with neither (Run 2) |
| `links` | empty array | Run |

A download list package has no `comment` or `priority` key of its own. (Run 2)

### Link, download list
| Field | Type | Meaning |
|---|---|---|
| `name` | string | file name (Run) |
| `url` | string | the link, as given (Run, plain HTTP links). `urlProtection` was `"UNSET"`; other values are open |
| `host` | string | Run: present |
| `size` | integer | bytes; equals the API's total (Run). `-1` for an offline link (Run 2) |
| `current` | integer | bytes downloaded; equals the API's loaded bytes (Run) |
| `enabled` | boolean | `false` is disabled (Run 2) |
| `finalLinkState` | string or null | `"FINISHED"` (Run 1), `"OFFLINE"` (Run 2), null otherwise. Failed and other values are open |
| `availablestatus` | string | `"TRUE"` online (Run 1), `"FALSE"` offline (Run 2). Others open |
| `chunkProgress` | null or integers | one per connection; for a half-finished link, the last byte each has (values: run 1; with one connection it was `current` - 1, run 2) |
| `uid`, `created` | integer | as for packages |
| `linkStatus`, `propertiesString` | null | open |
| `properties` | object or null | below. null for an offline link (Run 2) |

`properties` (Run, unless noted): `FINAL_FILENAME`, `fixName` (strings, the file name),
`VERIFIEDFILESIZE` (integer), `COMMENT` (string), `pass` (string, the download password, Run 2), `PRIORITY2` (string, `"HIGH"` seen; absent is
inferred to mean the default), `DOWNLOADTIME`, `FINISHTIME` (integers),
`ServerComaptibleForByteRangeRequest` (boolean, spelled so), `PROPERTY_RESUMEABLE` (boolean),
`requestType` (string), `optionSet` (empty array).

- **State**: finished when `finalLinkState` is `FINISHED`, offline when it is `OFFLINE`; disabled when
  `enabled` is false (a finished link can be disabled, run 1). A half-finished link has `current`
  between 0 and `size` and no state. A queued link, and a disabled one that never started, have
  `current` 0 and no state. (Run 2) Paused and running are not stored apart. (Inferred)
- **Failed**: a link whose address answered `HEAD` with 200 and `GET` with 404 was stored like a
  queued one. Whether it had been tried is not shown. Open.
- **Folder**: only the package has one. (Run)
- **Archive password**: a password given when the link was added is in no field of the link or the
  package (Run 2, without the Extraction extension). Open.

### Link grabber
A package has `name`, `downloadFolder`, `priority` (`"DEFAULT"`), `comment` (null), `type`
(`"NORMAL"`), `packageID`, `sorterId`, `expanded`, `uid`, `created`, `modified`, `links`. A link is a
wrapper: `downloadLink` (a link as above), `enabled`, `sourceUrls` (strings), `originDetails`
(`id` string, `details` null), `uid`, `created`, `archiveInfo` (null), `id`, `name` (null). (Run)
`downloadFolder` of a package added without a folder can be the literal `<jd:packagename>`, not a
full path (Run 2).

## Settings
`cfg/<name>.json`, one flat object with lower-case keys. A list or map setting has its own file,
`cfg/<name>.<key>.json`. **A file holds only some keys**: a missing key means the default. (Run)

| JDownloader | Ours (`pkg/model/settings.blood`) | Type, default | Notes |
|---|---|---|---|
| `G.defaultdownloadfolder` | `download_folder` | string path | Run |
| `G.maxsimultanedownloads` | `downloads_at_once` | integer, 3 | Run. Ours allows 1 to 20 |
| `G.maxsimultanedownloadsperhost` | `downloads_per_host` | integer, 1 | Run. Applies only with the next; else ours is 0 |
| `G.maxdownloadsperhostenabled` | (switch) | boolean, false | name and `false`: run. Never set to true |
| `G.maxchunksperfile` | `connections_per_file` | integer, 1 | Run |
| `G.maxpluginretries` | `retries` | integer, 3 | Run |
| `G.downloadspeedlimit` | `speed_limit` | integer, 51200 | Run 1. Bytes per second: 200000 gave 200000 (Run 2). Applies only with the next; else ours is 0 |
| `G.downloadspeedlimitenabled` | (switch) | boolean, false | Run |
| `G.iffileexistsaction` | `name_taken` | string, `ASK_FOR_EACH_FILE` | `SKIP_FILE` = Skip, `OVERWRITE_FILE` = Replace, `AUTO_RENAME` = Number; `ASK_FOR_EACH_FILE` has none of ours (values: run 2; the pairing is ours) |
| `L.linkgrabberautoconfirmenabled` | `start_automatically` | boolean, false | name and default: run. Meaning inferred |
| `C.clipboardmonitored` | `clipboard_watching` | boolean, true | name and default: run |
| `R.externinterfaceenabled` | `click_n_load` | boolean, true | name and default: run. That it is Click'n'Load is inferred |

`G` = `org.jdownloader.settings.GeneralSettings`, `C` = `org.jdownloader.settings.GraphicalUserInterfaceSettings`,
`L` = `org.jdownloader.gui.views.linkgrabber.addlinksdialog.LinkgrabberSettings`,
`R` = `org.jdownloader.api.RemoteAPIConfig`.

- **Not settings of ours**: `G.cleanupafterdownloadaction` (`CLEANUP_IMMEDIATELY`,
  `CLEANUP_ONCE_AT_STARTUP`, `CLEANUP_AFTER_PACKAGE_HAS_FINISHED`, `NEVER`, the default) is about
  finished downloads, not, by its name, archives (inferred). `G.onskipduetoalreadyexistsaction`:
  `SKIP_FILE` (default), `SET_FILE_TO_SUCCESSFUL`, `SET_FILE_TO_SUCCESSFUL_MIRROR`. (Run 2)
- **Open**: the archive password list, deleting archives, unpacking, the unpack folder, the watch
  folder. The extension list of a fresh install was empty, and none of its 2021 settings belonged to
  an Extraction or Folder Watch extension (Run 2).
- **Proxy**: `org.jdownloader.settings.InternetConnectionSettings.customproxylist.json` is a list of
  `{enabled, filter, proxy: {type, address, port, username, password, ...}}` (Run). Only type
  `"NONE"` was seen, so other types are open. The password there is in the clear; never import it.

## Accounts and other secrets
`cfg/org.jdownloader.settings.AccountSettings.accounts.ejs` exists with no account at all, 16 bytes
(Run). That it is encrypted is inferred from the name and from its size being one cipher block; it was
not read. **We do not import passwords and never open `*.ejs` files** (also
`jd.controlling.authentication...list.ejs`, `subconf_*.ejs`). So the import cannot say how many
accounts there are, or whether there are any.

## Finding the folder
A used folder has `cfg/org.jdownloader.settings.GeneralSettings.json` and `cfg/downloadList*.zip`
(Run). The usual places on each system are open.

## Is it running?
On Linux (Run 2): while it runs, `JD2.lock` (7 bytes) in the install folder is there and **locked**,
and `JDownloader.pid` (2 bytes) is there, not locked. After a clean exit both are gone. After a kill
`JD2.lock` stays (Run 1); that it is then unlocked is inferred, since the process is gone. So the
file alone does not say it: running means the file is there and cannot be locked. Which kind of lock,
and how macOS and Windows behave, are open.
