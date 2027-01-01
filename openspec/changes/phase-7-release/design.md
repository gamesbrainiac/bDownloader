# Design

## Building
Linux archives are built in Docker, on both architectures. macOS is built by the release job, which runs only for a tag. Archives have the program, licences and a desktop entry for Linux. libcurl is linked in from a pinned, checksummed source, built with only HTTP, HTTPS and proxy support. That keeps the part that needs security updates small.

## macOS signing
Without a Developer ID, macOS blocks the app until the user allows it in the system settings. The release script signs and notarises if credentials are there, and otherwise marks the archive as unsigned. The owner decides.

## Update check
A consent, off by default. It asks GitHub for the newest version once a day and sends nothing but a normal request. GitHub sees the user's IP address, and the consent says so.

## Releasing
`scripts/prepare-release` checks everything and prints the commands. The owner runs them. Nothing publishes by itself.

## Test layers
`distribution` is tested with container tests that install the archive in an empty system.
