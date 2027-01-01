# JDownloader 2's settings and list files

For the import. Learned from what an unmodified JDownloader writes, never from its code. Made-up
examples of every field are in `pkg/importer/fixtures/` (`make.mjs` writes them).

## The run
GitHub runner (ubuntu-24.04), 1 January 2027, workflow `jdownloader formats`: installed, then driven
through its local API without a network. JDownloader revision 48637 (`update/versioninfo/JD/rev`
19308, `JDU` 19349). Install: 31 s, 91 MiB (`docker/jdownloader/install.sh`). The public log holds
names, types and our made-up values only.

- **Run**: the run showed it.
- **Inferred**: follows from what it showed, but was not shown directly.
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
  there after a restart. `JD2.lock` stays. A kill in the middle of a write was not tried. (Run)
- **Zip**: deflate, not encrypted. Every entry is one JSON object. (Run)
- **Entries**: `00`, `01`: packages. `00_00`, `00_01`: links of package `00`. `extraInfo`:
  `rootPath` (string path) and `timeStamp` (integer). A package's own `links` is `[]`. (Run) That the
  numbers give the order is inferred. Names beyond 99 are open.

### Package, download list
| Field | Type | Meaning |
|---|---|---|
| `name` | string | Run |
| `downloadFolder` | string | full path, with the package's own folder: `/data/dl/custom/Made Up Two` (Run) |
| `uid` | integer | inferred: identity |
| `created`, `modified` | integer | inferred: milliseconds since 1970 |
| `sorterId` | string | open |
| `properties` | object, empty in the run | open |
| `links` | empty array | Run |

No package comment or priority was set on a download list package: how they are stored is open.

### Link, download list
| Field | Type | Meaning |
|---|---|---|
| `name` | string | file name (Run) |
| `url` | string | the link, as given (Run, plain HTTP links). `urlProtection` was `"UNSET"`; other values are open |
| `host` | string | Run: present |
| `size` | integer | bytes; equals the API's total (Run) |
| `current` | integer | bytes downloaded; equals the API's loaded bytes (Run) |
| `enabled` | boolean | `false` is disabled (Run: both values; that `false` was the disabled link is inferred) |
| `finalLinkState` | string or null | `"FINISHED"` when finished, null while not (Run). Failed, offline and other values are open |
| `availablestatus` | string | `"TRUE"` for a link that was online (Run). Others open |
| `chunkProgress` | null or integers | one per connection; for a half-finished link, the last byte each has (values: run; meaning: inferred) |
| `uid`, `created` | integer | as for packages |
| `linkStatus`, `propertiesString` | null | open |
| `properties` | object | below |

`properties` (Run, unless noted): `FINAL_FILENAME`, `fixName` (strings, the file name),
`VERIFIEDFILESIZE` (integer), `COMMENT` (string), `PRIORITY2` (string, `"HIGH"` seen; absent is
inferred to mean the default), `DOWNLOADTIME`, `FINISHTIME` (integers),
`ServerComaptibleForByteRangeRequest` (boolean, spelled so), `PROPERTY_RESUMEABLE` (boolean),
`requestType` (string), `optionSet` (empty array).

- **State**: finished when `finalLinkState` is `FINISHED`; disabled when `enabled` is false (both can
  be true). A half-finished link has `current` between 0 and `size` and no state. Paused and running
  are not stored apart: a link paused, and one running at exit, had no state. (Inferred from the run.)
- **Folder**: only the package has one. (Run)
- **Archive password**: a password given when the link was added showed in no field. Open.
- **Download password**: not tried.

### Link grabber
A package has `name`, `downloadFolder`, `priority` (`"DEFAULT"`), `comment` (null), `type`
(`"NORMAL"`), `packageID`, `sorterId`, `expanded`, `uid`, `created`, `modified`, `links`. A link is a
wrapper: `downloadLink` (a link as above), `enabled`, `sourceUrls` (strings), `originDetails`
(`id` string, `details` null), `uid`, `created`, `archiveInfo` (null), `id`, `name` (null). (Run)
`downloadFolder` of a package added without a folder was a string that is not a full path; what it
says is open.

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
| `G.downloadspeedlimit` | `speed_limit` | integer, 51200 | Run. Bytes per second is inferred. Applies only with the next; else ours is 0 |
| `G.downloadspeedlimitenabled` | (switch) | boolean, false | Run |
| `G.iffileexistsaction` | `name_taken` | string, `ASK_FOR_EACH_FILE` | `SKIP_FILE` = Skip (run). Other values are open |
| `L.linkgrabberautoconfirmenabled` | `start_automatically` | boolean, false | name and default: run. Meaning inferred |
| `C.clipboardmonitored` | `clipboard_watching` | boolean, true | name and default: run |
| `R.externinterfaceenabled` | `click_n_load` | boolean, true | name and default: run. That it is Click'n'Load is inferred |

`G` = `org.jdownloader.settings.GeneralSettings`, `C` = `org.jdownloader.settings.GraphicalUserInterfaceSettings`,
`L` = `org.jdownloader.gui.views.linkgrabber.addlinksdialog.LinkgrabberSettings`,
`R` = `org.jdownloader.api.RemoteAPIConfig`.

- **Open**: the archive password list, deleting archives, unpacking, the unpack folder, the watch
  folder. The fresh install showed no settings of the Extraction or Folder Watch extensions.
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
(Run). The usual places on each system, and how to tell that JDownloader is running, are open:
`JD2.lock` stays after a kill, so the file alone does not say it.
