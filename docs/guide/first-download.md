# Your first download

## The question at the first start

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/question-click-n-load-dark.png">
  <img alt="The question: may web pages send links? With the buttons Allow, Do not allow and Ask me later" src="../findings/ui/views/question-click-n-load-light.png" width="720">
</picture>

Some web pages have a button that hands their links to a download manager. This is called Click'n'Load. If you do not know it, choose **Do not allow**. You can change it later in **Settings**, under **Links**.

## Download a file

1. Copy a link in your browser.
2. Click into the bDownloader window and paste it: **Ctrl+V**, or **Cmd+V** on a Mac.
3. The **Link grabber** opens. It looks up the file's name and size, and whether it is there.
4. Press **Start package**. The file moves to **Downloads** and starts.

You can paste a whole text with many links. bDownloader finds the links in it.

If you would rather type, or choose a folder and a name first, press **Add links**.

The link must lead to the file itself. If the link grabber says **a page, not a file**, open the link in your browser and copy the address of the download button there.

## The download list

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/downloads-dark.png">
  <img alt="The list of downloads, with the progress, speed, time left and state of each file" src="../findings/ui/views/downloads-light.png" width="720">
</picture>

Click a file or a package to pick it. The buttons above the list are for what you picked.

| Button | What it does |
|---|---|
| **Pause**, **Start** | Stops, and goes on where it stopped. Some servers cannot do that. Then the app first says how much would be thrown away, and asks. |
| **Disable**, **Enable** | The file stays in the list, but is passed over. |
| **Start over** | Throws away what is there of an unfinished file, and begins again. It asks first. |
| **Move to top** | The next one to start. |
| **Try again** | For a download that failed. |
| **Remove** | Takes it off the list. A finished file stays on your disk. An unfinished one is deleted, and the app asks first. |
| **Open folder** | Shows the folder with the files. |

**Clear finished** takes all finished downloads off the list. Their files stay.

## Where the files are

In your own downloads folder, until you choose another one in **Settings**, under **Folders**. A file that is not complete ends in `.part`. Leave it there, and bDownloader goes on with it.

If a file with the same name is there already, the new one gets a number in its name. You can change that in the same place.

## Speed and limits

At first bDownloader downloads 3 files at once, with up to 4 connections for each, and as fast as it can. You can change the numbers in **Settings**, under **Limits**. Under **Connection** you can set a **Speed limit**, so that other programs get their share.

## Closing the window

When you close the window, the app ends. If downloads are running, the app asks before it closes, and names those that would have to start from the beginning. When you open it again, the others go on by themselves.

Next: [packages and the link grabber](link-grabber.md)
