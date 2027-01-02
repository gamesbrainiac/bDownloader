# The command line

You do not need this page to use bDownloader. It is for people who like to type commands, and for scripts.

**On Windows**, the installer puts the folder of bDownloader into the `PATH` of your user, so that a terminal finds the command. Open a new
terminal after installing. Removing bDownloader takes the folder out again.

The commands talk to the app that is running, and only to your own: another user of the computer gets nothing from it.

Put a link into the link grabber. If bDownloader is not running, this starts it.

```sh
bdownloader add https://example.org/holiday.zip
```
```text
Added 1 link to the link grabber.
```

You can name several links, with a space between them. Put a link with `&` or `?` in it in single quotes.

```sh
bdownloader add 'https://example.org/get?file=1&part=a' https://example.org/notes.pdf
```

Start everything that waits in the link grabber. You do not have to wait until the links are checked.

```sh
bdownloader start
```

The answer says how many downloads it started.

If a package asks to be saved outside your download folder, it stays in the link grabber. The command says so and names it. Open the window and press **Start package** to decide: no command answers that for you.

See what is going on.

```sh
bdownloader status
```

List the downloads. The number at the start of each line is the download's ID.

```sh
bdownloader list
```

Pause all downloads, and start them again. `start` also starts what waits in the link grabber.

```sh
bdownloader pause
bdownloader start
```

Or only some, by their IDs.

```sh
bdownloader pause 1 2
bdownloader start 1 2
```

Show all commands.

```sh
bdownloader --help
```

## For scripts

With `--json`, each command prints one JSON document.

```sh
bdownloader list --json
bdownloader status --json
bdownloader start --json
```

In the list, `state` is one word, and `reason` says why if there is a reason. So a download that waits for your [passphrase](accounts.md#a-passphrase-on-linux) has the state `waiting` and the reason `accounts are locked`.

`bdownloader start --json` says how many downloads it started in `changed`, and names the packages that wait for your answer in `asking`.

| Exit code | Meaning |
|---|---|
| 0 | Done |
| 1 | Refused or failed |
| 2 | The command was wrong. It shows all commands. |
| 3 | bDownloader is not running |

Next: [privacy](privacy.md)
