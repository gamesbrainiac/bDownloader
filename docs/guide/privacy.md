# Privacy

bDownloader collects nothing about you. There are no statistics, no crash reports and no account with us.

## What is contacted, and when

After a fresh start, with nothing to do, the app contacts nobody. It sends a request only for one of these reasons:

| Reason | Who is contacted |
|---|---|
| A link that you added | The server of that link. Links are looked up as soon as they are in the link grabber. |
| An account that you added | The service of that account |
| Something that you allowed | Whoever its text names |

Each of these servers sees the address of your internet connection, as with your browser. If you do not want that, set a proxy in **Settings**, under **Connection**. Downloads that are running change to it at once.

To see it for yourself, open **Privacy**, then **Activity**. It lists each host that was contacted, and why. The list has the newest 5,000 requests, and says so when older ones are left out. It is gone when you close the app.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/privacy-activity-dark.png">
  <img alt="The list of contacted hosts, each with the link or account that it was for" src="../findings/ui/views/privacy-activity-light.png" width="720">
</picture>

## Looking for a new version

This is off until you allow it under **Privacy**, **Consents**. Then bDownloader asks GitHub once a day for the number of the newest version. It does not say who you are, what you use or which version you have. If there is a newer one, you see its number and a link. Nothing is installed.

**Check now** does this once, and does not turn it on.

You can take back what you allowed at any time. If a new version of bDownloader wants to send something else, it asks you again.

## What is saved, and where

Everything is on your computer, in the app's own folder:

- **Linux:** `.local/share/bdownloader` in your home folder, unless your system sets another place with `XDG_DATA_HOME`
- **macOS:** `Library/Application Support/bdownloader` in your home folder

Both are in folders that the system hides at first.

| What | Good to know |
|---|---|
| Settings | The list of archive passwords is among them, and is **not encrypted**. |
| The download list and the link grabber | With the links. Of a web page that sent links, the download list keeps only the site. |
| What you signed in to accounts with | See [accounts](accounts.md#where-your-sign-in-is-kept). |
| Which sites your services support | Only with an account of such a service. It is the service's public list. |
| Plugin files that you added | |
| What you allowed | |
| Your downloads | Not in the app's folder, but in [the one that you chose](first-download.md#where-the-files-are) |

If you turn on **Watch the clipboard**, bDownloader reads every text that you copy, also a password from a password manager. Some password managers mark it as secret, but bDownloader cannot see that mark. It keeps only links, and forgets everything else at once.

There is no log file. Only if the app crashes, it leaves a file `crash.txt` in its own folder. The file says where in the program it happened, and has no links and no names. It is never sent, and **Delete all app data** removes it.

**On Windows**, the system itself can write a report when a program crashes, with parts of the program's memory. That can hold links and passwords, and Windows may send it to Microsoft if your settings allow it. bDownloader ends before Windows does this, which we tried on Windows Server 2025. It cannot rule it out if Windows itself ends the app, for example because its memory is damaged. **Delete all app data** does not remove such a report.

## Delete everything

1. Open **Privacy**, then **Your data**.
2. Press **Delete all app data**.
3. Read the question, and press **Delete the data**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/privacy-delete-dark.png">
  <img alt="The question before all app data is deleted, with the buttons Keep my data and Delete the data" src="../findings/ui/views/privacy-delete-light.png" width="720">
</picture>

This deletes everything in the table above except your finished files. **Downloads that are not finished are deleted too.** It cannot be undone.

Afterwards the app does nothing any more until you close it and start it again. Then it is as new.

If your download folder is on a disk that is not connected, nothing is deleted, so that no file of yours is lost by mistake. Connect the disk and try again.

Do this before you remove bDownloader from your computer, if you want nothing of it to stay.

Next: [moving from JDownloader](from-jdownloader.md)
