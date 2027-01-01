# Plugins by others, and the SDK

## Why
JDownloader lives from its many site plugins, and a few built-in ones cannot replace them. Other people must be able to write a plugin for the site they use, and use it without waiting for a release of bDownloader. A plugin sees links, so this must not weaken the privacy promise.

## What changes
- Authors write plugins in Blood with our SDK, test them without a network, and build one WebAssembly file that works on every platform
- Users add a plugin from a file, see which hosts it may contact, and agree first
- The app runs an installed plugin in a sandbox with the same limits as a built-in one
- A guide, a tutorial and a complete reference, all checked by tests

## Capabilities
### New capabilities
- `installed-plugins`: adding, limiting, updating and removing plugins from files
- `plugin-sdk`: writing, testing, building and documenting plugins

## Out of scope
- A plugin shop, a search for plugins, or downloading and updating plugins automatically
- Running JDownloader's plugins, which are Java code
- Official support for languages other than Blood
- Signed plugins. The app shows the author's name as the author's own claim.

## Impact
Adds a small WebAssembly engine in C as a native dependency, built from pinned source like libcurl. Built-in plugins stay compiled Blood packages. Depends on phase 4, and on phase 6 for the window and the command line. The release waits for this phase.
