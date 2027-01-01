# .crawljob files

Written from public descriptions. No JDownloader source was used. jdownloader.org, flexget.com and
the AppWork forum could not be opened; facts marked (summary) come from search result summaries
of those pages and should be rechecked.

## Sources
- [F] [FlexGet cookbook, field list](https://flexget.com/Cookbook/Jdownloader2) (summary)
- [W] [AppWork forum, JSON form](https://cdn1.appwork.org/showthread.php?p=482811) (summary)
- [B] [blog on Folder Watch](https://obel.hatenablog.jp/entry/20190923/1569212994) (summary)
- [G] [public sample template](https://gist.github.com/itolosa/f9f69d81a48003b35263)
- [E] [example jobs and setup](https://github.com/cooolinho/jdownloader-folderwatch)
- [X] [FlexGet crawljob plugin](https://github.com/flatgreen/flexget-plugins/blob/master/crawljob.py) (no licence seen; facts only)

## Where files go
JDownloader's Folder Watch extension scans a folder, by default `folderwatch` inside its install
folder [E], every 10 s in the example settings [E]. It picks up `*.crawljob` [E]. A file that was
read is moved to an `added` subfolder [B]
([also a forum report](https://cdn1.appwork.org/showthread.php?p=480607), summary).

**Not confirmed.** On a fresh install without a window (revision 48637, two runs of 1 January 2027) a
job written to `folderwatch` in the install folder was not taken (the second run waited 45 s). The list
of extensions was empty and there was no Folder Watch setting, so it was not installed, and installing
it through the local API was not possible. See [jdownloader-files.md](jdownloader-files.md).

## Properties form
Text file, one `name=value` per line; [X] writes UTF-8. Only `text` is needed [F]. The sample [G]
has a `#` comment line and starts with `->NEW ENTRY<-`, which appears to separate jobs in one file
(one source; open).

    # made-up example
    text=https://files.test/a.zip
    packageName=Work
    extractPasswords=["secret one","secret two"]
    autoStart=TRUE

[X] writes `text` in double quotes and booleans in lower case. Accept both.

## JSON form
A list of objects with the same names; values such as `"TRUE"` are strings [W].

    [{"text": "https://files.test/a.zip", "packageName": "Work", "autoStart": "TRUE"},
     {"text": "https://files.test/b.zip", "downloadFolder": "sub"}]

Open: whether a single object without a list is accepted, and whether real JSON booleans are.

## Fields
"Three-state" means `TRUE`, `FALSE` or `UNSET` (use the app's setting). Types and defaults are
from [F]; [G] shows sample values.

| Name | Type, default | Meaning |
|---|---|---|
| `text` | string | link or text containing links [F][X] |
| `packageName` | string, null | package name [F][G] |
| `downloadFolder` | string, null | target folder [F] |
| `filename` | string, null | file name; only when `text` has one link [G] |
| `comment` | string, null | comment [F] |
| `downloadPassword` | string, null | password of a protected link [F] |
| `extractPasswords` | list in JSON syntax, null | archive passwords [F][G] |
| `enabled` | three-state, null | link enabled [F]; type disputed [W] |
| `autoStart` | three-state, UNSET | start downloading [F][B] |
| `autoConfirm` | three-state, UNSET | move from link grabber to download list [F] |
| `forcedStart` | three-state, UNSET | start even past the queue limits [F] |
| `extractAfterDownload` | three-state, UNSET | unpack afterwards [F] |
| `priority` | name, null | `DEFAULT` seen [G]; other names not confirmed |
| `chunks` | integer, 0 | connections; 0 = app setting [F] |
| `deepAnalyseEnabled` | boolean, false | search pages more deeply [F] |
| `addOfflineLink` | boolean, true | keep links found offline [F] |
| `overwritePackagizerEnabled` | boolean, true | job wins over Packagizer rules [F]; [G] sets false |

The sources give names and types; the meanings of `enabled`, `autoConfirm`, `forcedStart`,
`chunks`, `deepAnalyseEnabled`, `addOfflineLink` and `overwritePackagizerEnabled` are inferred
from the names. The forum says the published type list has gaps [W], so report unknown names.
Treat `null` and an empty value as "not set".

## Folders
No source says what a relative `downloadFolder` is relative to, whether placeholders are expanded,
or what happens when the folder is missing. The rule that a folder outside the download folder
waits for the user is bDownloader's own.

## Spec scenarios
"Our rule" marks behaviour bDownloader chooses.

| Scenario | Status | Basis, or what to capture |
|---|---|---|
| Properties job | confirmed | `text`, `packageName` [F][G][X] |
| JSON job | likely | [W] only. Give JDownloader the JSON example above; screenshot the link grabber |
| Automatic start in a job | likely | [E][F][G][B]. Give it jobs with only `autoStart=TRUE`, and only `autoConfirm=TRUE`; note which start |
| Job is read once | confirmed | `added` [B]. Also capture the name used when `added` already has that file |
| File is still being written | open | our rule. Write half a job, wait 30 s, finish it; note what JDownloader read |
| Unreadable job | open | Give it a broken and a good file; note whether the broken one stays, moves or is logged |
| Unsupported field | likely | our rule; unknown names exist [W]. Add `foo=1` and check the log |
| Target outside the allowed folders | open | our rule. Give jobs a relative, an absolute and a `~` folder; note where files land |

## Where the design differs from the sources
- Nothing is contradicted. Gaps: `autoStart` and `autoConfirm` are separate [F], but the spec
  covers only `autoStart`. Values may be lower case or quoted [X].
- An `autoStart` job lets anyone who can write to the watch folder start downloads. The design
  does not say whether that is intended.
