# Your first download

## Download a file

1. Copy a link in your browser.
2. Click into the bDownloader window and paste it: **Ctrl+V**, or **Cmd+V** on a Mac.
3. The **Link grabber** opens. It looks up the file's name and size, and whether it is there.
4. Press **Start package**. The file moves to **Downloads** and starts.

You can paste a whole text with many links. bDownloader finds the links in it.

If you would rather type, or choose a folder and a name first, press **Add links**. The field there has room for many links, each on its own line. Under it you see how many links were found, and what is no link. Press **Add**, or **Ctrl+Enter** in that field (**Cmd+Enter** on a Mac).

The link must lead to the file itself. If the link grabber says **a page, not a file**, open the link in your browser and copy the address of the download button there.

## The download list

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/downloads-dark.png">
  <img alt="The list of downloads, with the progress, speed, time left and state of each file" src="../findings/ui/views/downloads-light.png" width="720">
</picture>

Click a file or a package to pick it. Then the buttons for it appear above the list. The arrow before a package, or a double-click, closes and opens it.

| Button | What it does |
|---|---|
| **Pause**, **Start** | Stops, and goes on where it stopped. Some servers cannot do that. Then the app first says how much would be thrown away, and asks. |
| **Disable**, **Enable** | The file stays in the list, but is passed over. |
| **Start over** | Throws away what is there of an unfinished file, and begins again. It asks first. |
| **Move to top** | The next one to start. |
| **Try again** | For a download that failed. |
| **Remove** | Takes it off the list. A finished file stays on your disk. An unfinished one is deleted, and the app asks first. |
| **Open folder** | Shows the folder with the files. |

The line under the list says which site a picked file is from. In a wide window, every row says it.

### Several files at once

- Hold **Ctrl** (**Cmd** on a Mac) and click, to add a row to what you picked or to take it out again.
- Hold **Shift** and click, to pick all rows up to that one. **Shift** with the arrow keys does the same.
- **Ctrl+A**, or **Cmd+A** on a Mac, picks the whole list.

The buttons then say for how many files they are, such as **Remove 4**. If there is something to ask, the app asks once for all of them.

A click with the right mouse button opens a menu with the same actions, and with **Move to bottom**. **Shift+F10** opens it too.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/downloads-menu-dark.png">
  <img alt="Two picked files in the download list, with the menu of what can be done to both" src="../findings/ui/views/downloads-menu-light.png" width="720">
</picture>

### When something goes wrong

If a download has failed, pick it: the line under the list says what happened and what you can do.

If the file on the server has changed since you started, the download cannot go on. The app then asks: **Start over** throws away what is there and gets the new file, and **Leave it** keeps the download as it is.

**Clear finished** takes all finished downloads off the list. Their files stay.

## Where the files are

In your own downloads folder, until you choose another one in **Settings**, under **Folders**. A file that is not complete ends in `.part`. Leave it there, and bDownloader goes on with it.

If a file with the same name is there already, the new one gets a number in its name. You can change that in the same place.

## Speed and limits

At first bDownloader downloads 3 files at once, with up to 4 connections for each, and as fast as it can. You can change the numbers in **Settings**, under **Limits**. To leave some speed for other programs, click the speed at the bottom right of the window and type a limit in KiB/s: 2048 are 2 MiB/s. The limit then stands beside the speed. **No limit** in the same place takes it away.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/downloads-limit-dark.png">
  <img alt="The small dialog for the speed limit, with one field and the buttons Cancel, No limit and Use this limit" src="../findings/ui/views/downloads-limit-light.png" width="720">
</picture>

## Light or dark

The window is dark at first. You can choose light in **Settings**, under **Colours**.

## Closing the window

When you close the window, the app ends. If downloads are running, the app asks before it closes, and names those that would have to start from the beginning. When you open it again, the others go on by themselves.

Next: [packages and the link grabber](link-grabber.md)
