# Link grabber

## Why
JDownloader users rarely type a link. They paste text, click a button on a web page, or drop a file into a folder. Those ways in have to work without changes to be a real replacement.

## What changes
- Find links in any text, check them, and group them into packages
- Click'n'Load on port 9666, compatible with pages made for JDownloader
- A watch folder that reads `.crawljob` files
- Optional clipboard watching

## Capabilities
### New capabilities
- `link-grabber`: finding, checking and grouping links
- `click-n-load`: receiving links from web pages
- `watch-folder`: receiving links from files

## Out of scope
- DLC, CCF and RSDF containers. DLC needs a key service run by JDownloader.
- Running JavaScript from web pages
- Following links through whole websites

## Impact
Adds `bd.grabber`. Depends on phase 2.
