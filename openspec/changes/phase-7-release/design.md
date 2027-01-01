# Design

## Building
Linux archives are built in Docker, on both architectures. macOS is built by the release job, which runs only for a tag. Archives have the program, licences and a desktop entry for Linux. libcurl is linked in from a pinned, checksummed source, built with only HTTP, HTTPS and proxy support. That keeps the part that needs security updates small.

## macOS signing
Without a Developer ID, macOS blocks the app until the user allows it in the system settings. The release script signs and notarises if credentials are there, and otherwise marks the archive as unsigned. The owner decides.

## Update check
A consent, off by default. It asks GitHub for the newest version once a day and sends nothing but a normal request. GitHub sees the user's IP address, and the consent says so.

## Releasing
`scripts/prepare-release` checks everything and prints the commands. The owner runs them. Nothing publishes by itself.

## Benchmark against JDownloader
The question is whether bDownloader is as fast as JDownloader and how much it needs for that.

| Measured | Cases |
|---|---|
| Time and speed | One 5 GB file, 1,000 files of 100 KB, and a mix. Each with a fast network, a slow one (50 ms delay, 100 Mbit/s), and one that loses 1% of packets |
| Load | Processor time and peak memory during each case, and when idle with 0 and 10,000 links |
| Start | Time until the first download can begin |
| Resume | Bytes downloaded twice after the app is killed half way |

**To keep it fair:** the same machine, server, container limits and number of connections for both, each app's newest release, runs in alternating order, at least 10 runs for each case, and the median with its spread. JDownloader runs without a window, and so does bDownloader, and the window is measured apart. Each app first does one run that does not count, because Java gets faster as it runs. We also report each app with its own first settings, as most people use it.

The report says where JDownloader is better. The numbers hold for Linux in a container, and only for direct links. JDownloader is only run, and its code is not read.

It needs JDownloader's own servers to install, so the environment has to allow them.

## Test layers
`distribution` is tested with container tests that install the archive in an empty system.
