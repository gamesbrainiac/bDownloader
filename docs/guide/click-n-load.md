# Links from web pages and from a folder

## Web pages: Click'n'Load

Some pages have a Click'n'Load button. With it, the links go straight to your link grabber. Pages made for JDownloader work without changes.

This is off at first. To turn it on, open **Settings**, **Links**, and use **Take links from web pages (Click'n'Load)**. The app asks once more before it listens: press **Allow**. The same switch turns it off again.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/settings-click-n-load-dark.png">
  <img alt="The question: may web pages send links? With the buttons Cancel and Allow" src="../findings/ui/views/settings-click-n-load-light.png" width="720">
</picture>

- Only programs on your own computer can reach it, such as your browser. Other devices cannot.
- Links from a page never start by themselves, whatever you have set.
- **It does not work while JDownloader runs.** Both need the same port, 9666. Close JDownloader and start bDownloader again.
- Some pages use a button that does more than it should. bDownloader refuses those, and says that the page is not supported.

## The watch folder

bDownloader can look into a folder for small text files with links. Other programs can put such files there. It understands JDownloader's `.crawljob` files.

1. Open **Settings**, **Links**.
2. Type the **Watch folder**, with its full path. It must not be in your download folder, nor the other way round. If you leave it empty, it is the folder `watch` in [the app's own folder](privacy.md#what-is-saved-and-where).
3. Turn on **Watch a folder for link files**.

To try it, make a file `test.crawljob` in that folder with this text:

```text
text=https://example.org/holiday.zip
packageName=Holiday
```

After a few seconds the link grabber has a package `Holiday`, and the file is in the folder `added`.

| Line | What it does |
|---|---|
| `text` | The links |
| `packageName` | The name of the package |
| `downloadFolder` | Where to save the files. If it is outside your download folder, the package says **asks for a folder**, and nothing starts before you have seen the whole folder and chosen. |
| `extractPasswords` | Passwords for unpacking |
| `filename` | The name of the file |
| `autoStart=TRUE` | Starts the download after the check. Other links wait for you. |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/grabber-folder-dark.png">
  <img alt="The question before files are saved outside the download folder, with the whole folder" src="../findings/ui/views/grabber-folder-light.png" width="720">
</picture>

**Allow and start** saves the files there. Do that only if you know the folder: files that other programs start or read could land there. **Use download folder** starts the package too, but saves it in your own download folder.

If a file has other lines, its links are still added, and the app names the lines that it does not know. A file that cannot be read stays where it is, with a message.

Next: [the command line](command-line.md)
