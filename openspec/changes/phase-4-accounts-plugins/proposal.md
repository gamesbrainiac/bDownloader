# Site plugins, accounts and captchas

## Why
Most links that JDownloader users have point to file hosts that need a plugin, and often an account or a captcha. This phase adds all three, and the first real services.

## What changes
- A plugin interface for compiled Blood packages with no access of their own
- Accounts, with credentials in the system keychain or a protected file
- Captchas, shown to the user to solve
- Plugins for the fake host, Real-Debrid, TorBox and Premiumize

## Capabilities
### New capabilities
- `site-plugins`: how plugins work and what they may do
- `accounts`: adding, checking, using and removing accounts
- `captchas`: asking the user
- `premium-services`: Real-Debrid, TorBox and Premiumize

## Out of scope
- Solving captchas automatically, or through paid services
- reCAPTCHA, hCaptcha and others that must run on the site's own page
- Getting around DRM, paywalls or a host's limits
- Importing passwords from JDownloader
- Torrent and Usenet features of the premium services
- Plugins that load at run time

## Impact
Adds `bd.accounts`, `bd.secrets` and `plugins/*`. Depends on phase 3.
