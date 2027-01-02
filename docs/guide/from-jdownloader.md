# Moving from JDownloader

bDownloader can take over your lists and settings from JDownloader 2. It only reads JDownloader's folder and changes nothing in it, so you can go back at any time.

bDownloader is a separate project and has no connection with JDownloader or its makers.

## Import your lists

1. Close JDownloader.
2. In bDownloader, open **Import**. After your first import it is no tab any more: open **Settings**, then **JDownloader**, and press **Import from JDownloader**. If JDownloader is in its usual place, its folder is filled in. If not, give the folder in which JDownloader is installed.
3. Press **Read folder**.
4. Look at what would change, and press **Import now**, or **Cancel**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/import-preview-dark.png">
  <img alt="What the import would change: packages, links and settings, and what is not imported" src="../findings/ui/views/import-preview-light.png" width="720">
</picture>

Nothing starts by itself afterwards. Start the downloads when you are ready.

| Comes along | Does not |
|---|---|
| Packages and links, with names, folders and order | Accounts: [add them again](accounts.md) |
| Which downloads are finished | What is there of half-finished files: those start from the beginning |
| The download folder | Passwords for archives and for single links |
| Limits for downloads, connections, retries and speed | Settings for unpacking and the watch folder |
| What happens when a file exists already | The proxy. **Until you set it again, bDownloader connects directly.** |
| Whether downloads start by themselves, and whether the clipboard is watched | Comments, and priorities that bDownloader does not have |

If you import again later, links that are there already are not added twice.

## What is missing

Look at these lists before you switch.

**The biggest difference is the number of sites.** JDownloader knows thousands. bDownloader knows links that lead straight to a file, and the hosts that **Real-Debrid** or **Premiumize** download from for you. Other sites need a [plugin file](plugins.md), and JDownloader's own plugins do not work.

bDownloader does not have these:

**Sites and links**
- TorBox, until TorBox gives its permission
- Searching a whole page or site for files. You can paste the text of a page with links in it.
- reCAPTCHA, hCaptcha and other captchas that only work on the site itself
- Services that solve captchas for you
- Links with a user name and password in them
- DLC, CCF and RSDF files
- FTP. Such links in your download list are imported, but cannot be downloaded yet.
- Torrents and streams

**In the app**
- Changing the name, folder or password of a package in the link grabber, or moving a link there to a new package
- Priorities, other than **Move to top** and **Move to bottom**
- Downloading at set times, and getting a new internet address by itself (reconnect)
- Control from a phone or a browser (MyJDownloader)
- A symbol in the system tray. When you close the window, the app ends.
- Other languages than English, and other looks than light and dark

**Your system**
- A version for Windows. It is being made, as an experiment and at first without plugin files.

## Using both for a while

You can keep both. Only one of them can take links from web pages at a time, because [both use the same port](click-n-load.md#web-pages-clicknload).

Next: [adding plugin files](plugins.md)
