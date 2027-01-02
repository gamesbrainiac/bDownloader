# Packaging

`installers.yml` runs these for a release tag or by hand. Nothing here publishes anything.

| Step | Command |
|---|---|
| Build the app for release | `packaging/app/build OUT` |
| Linux packages | `BD_LICENSES=OUT/licenses packaging/linux.sh OUT/bdownloader VERSION DIST` |
| Try them in empty containers | `packaging/test-app.sh DIST SCRATCH` |
| All of the above for Linux, Ubuntu only, before a push | `scripts/package-test` (`scripts/side-test` runs it) |
| Check a commit and print how to publish it | `scripts/prepare-release VERSION` |
| macOS `.dmg` | `BD_LICENSES=OUT/licenses packaging/macos.sh OUT/bdownloader VERSION DIST` |
| Windows `.msi`, in Git Bash | `BD_LICENSES=OUT/licenses packaging/windows.sh OUT/bdownloader.exe VERSION DIST` |
| Install it, download a file and remove it | `packaging/app/build-fakehost HOST`, then `packaging/test-windows.sh DIST HOST/fakehost.exe` |

Every file is made with a `.sha256` beside it. The build stops if a part of the app has no known licence, and the
packaging scripts refuse a file that lacks a licence or holds the fake host or its plugin (`check.sh`). On Windows OUT also gets
`bdownloader-plugins.exe`, which has to be beside `bdownloader.exe`.

## Linux requirements
- glibc 2.35 or newer: Ubuntu 22.04 and later, Debian 12 and later, current Fedora
- x86-64-v2 (SSE4.2 and POPCNT, about 2009 and later; AVX is not needed), or arm64
- a desktop session: Wayland or X11
- a Vulkan driver and loader (`libvulkan.so.1`). Mesa's software driver is enough
- `libwayland-client`, `libxcb`, `libxcb-randr`, `libxkbcommon`, `libfreetype`, `libharfbuzz`, `libfontconfig`,
  `libgcc_s`, one font, and the system's CA certificates

The `.deb` and `.rpm` bring the libraries. Unpacking 7z and RAR needs 7-Zip, which the packages recommend.
