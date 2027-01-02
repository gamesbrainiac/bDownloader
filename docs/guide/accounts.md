# Accounts and captchas

You need an account only for sites that ask for one. Most direct links work without.

## Which accounts

| Service | How you sign in |
|---|---|
| **Real-Debrid** | With a code: the app shows a page and a code, and you enter the code there in your browser. |
| **TorBox** | With a code, in the same way, or with an API key from your TorBox settings |
| **Premiumize** | With the API key of your account page |

These services download from many file hosts for you. You need a paid account with them; bDownloader sells nothing and is not connected with them.

TorBox first gets the file itself. Until it has it, the download waits and shows how far TorBox is.

A [plugin file](plugins.md) can add other sites.

## Add an account

1. Open **Accounts** and press **Add account**.
2. Choose the service.
3. Read what the service will see, and press **Agree and continue** or **Cancel**.
4. Sign in as the window says. If the service has another way, a button below offers it, such as **Use an API key**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/accounts-notice-dark.png">
  <img alt="What the app says before you add an account: the service will see the links that it supports" src="../findings/ui/views/accounts-notice-light.png" width="720">
</picture>

The service sees the links that are sent to it. Links to hosts that it does not support are not sent. Neither are links to sites that bDownloader can download from itself, such as GitHub or archive.org, even if the service offers them.

## With more than one account

bDownloader tries the accounts from the top of the list. Change the order with **Move up** and **Move down**. If one has no traffic left or has expired, the next one is used.

If signing in fails twice in a row, the app pauses the account, so that the service does not lock it. Press **Enable** to use it again.

## Where your sign-in is kept

It stays on your computer. How well it is protected there depends on the system:

- **macOS:** in the Keychain, under the name bDownloader. We have not tried this on a Mac yet.
- **Linux:** in a file that only your user can open. **The file is not encrypted unless you set a passphrase.** Without one, programs that you run, administrators, and anyone with your disk or a backup can read it.
- **Windows:** in files that Windows encrypts for your user. Programs that you run can still read them. We tried this storage on Windows, but not yet with an account of a real service.

### A passphrase on Linux

Open **Accounts** and press **Set a passphrase**. Your saved logins are then encrypted with it.

- bDownloader asks for the passphrase each time it starts. You can press **Later**: downloads that need an account wait, and the others go on. **Unlock accounts** at the top asks again.
- To change or remove it, you enter the present one.
- **Nobody can recover a passphrase.** If you forget it, press **I forgot it**. Your saved logins are then lost, and you add your accounts again.
- Whoever gets the file can try passphrases, so take a long one. A few words are better than one.
- While the accounts are unlocked, a program that you run could still get at them. An older copy of the file, from before you set the passphrase, can stay in a backup or on the disk.

If your proxy needs a password, that is locked too, so all downloads wait until you enter the passphrase.

**Remove** deletes what you signed in with from this computer. It does not close your account with the service.

## Captchas

A captcha is a small puzzle with which a site checks that you are a person. bDownloader shows it to you, and never sends it to anyone to be solved.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../findings/ui/views/question-captcha-dark.png">
  <img alt="A captcha in the window, with its picture, a field for the answer, and how many more wait" src="../findings/ui/views/question-captcha-light.png" width="720">
</picture>

- Type what the picture shows and press **Send answer**. If you have to click in the picture, you can also move the cross with the arrow keys and press Enter.
- After a wrong answer there is a new captcha, up to 3 times.
- Some captchas are valid for a short time only. Then the picture goes away, and **New picture** gets another one. Until you press it, the site is asked for nothing.
- **Skip captcha** passes over this download until you start it again.
- Other downloads go on while a captcha waits.

Some captchas only work on the site itself, such as reCAPTCHA and hCaptcha. Those downloads fail with **captcha not supported**. You can download such a file in your browser.

Next: [unpacking and passwords](unpacking.md)
