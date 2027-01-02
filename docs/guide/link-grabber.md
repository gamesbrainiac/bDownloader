# Packages and the link grabber

New links wait in the **Link grabber**. Nothing is downloaded before you start it there.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/grabber-dark.png">
  <img alt="The link grabber with six packages, and for each link its host, size and state" src="../findings/ui/views/grabber-light.png" width="720">
</picture>

## What the states mean

| State | Meaning |
|---|---|
| **online** | The file is there. |
| **offline** | The file is gone. |
| **unknown** | It could not be found out. Pick the link, and the line above the list says why if the app knows. You can still try. |
| **a page, not a file** | The link leads to a web page. See [your first download](first-download.md#download-a-file). |
| **already downloaded** | You have downloaded this link before. |
| **private address, checked once you start it** | The link leads to a device in your own network, such as your router, and you did not add it yourself. bDownloader does not contact it until you start it. |

## Packages

Files that belong together are in one package. The parts of an archive, such as `film.part1.rar` and `film.part2.rar`, get one package with the name `film`.

- **Start package** moves the picked package to the downloads. **Start all** moves all of them. The link grabber then says how many links went there, and **Go to downloads** shows them.
- **Hide links** and **Show links** close and open a package.
- **Move link** moves the picked link to another package. Pick that one in the list, and press **Move here**.
- **Remove package**, or **Remove link** for a single link, takes it out. Nothing was downloaded yet, so nothing is lost.

You can pick several links and packages, and open a menu with the right mouse button, [as in the download list](first-download.md#several-files-at-once).

To choose the name, the folder or the password of a package, use **Add links** and fill them in there. Changing them later is not possible yet.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/grabber-move-dark.png">
  <img alt="The question to which package a link goes, with a list of the other packages" src="../findings/ui/views/grabber-move-light.png" width="720">
</picture>

If a package says that a part **is missing**, or that several **parts are missing**, pick it: the line above the list names them. An archive cannot be unpacked without all its parts, so look for their links on the page where you found the others. The app can only notice a gap. It cannot know that there are more parts after the last one.

If a package **asks for a folder**, see [the watch folder](click-n-load.md#the-watch-folder).

The link grabber keeps its links when you close the app.

## Other ways in

All of these are off until you turn them on in **Settings**, under **Links**.

- **Watch the clipboard:** every link that you copy, in any program, goes to the link grabber, which asks its server at once whether the file is there. So do not turn it on if you copy links that work only once, such as one to reset a password. bDownloader keeps only the links, and forgets the rest.
- **Take links from web pages (Click'n'Load)** and **Watch a folder for link files:** see [links from web pages and from a folder](click-n-load.md).
- **Start downloads without asking:** a package starts by itself when all its links are online. Links from web pages always wait for you.

Next: [accounts and captchas](accounts.md)
