# Packaging

`installers.yml` runs these for a release tag or by hand. Nothing here publishes anything.

| Step | Command |
|---|---|
| Build the app for release | `packaging/app/build OUT` |
| Linux packages | `BD_LICENSES=OUT/licenses packaging/linux.sh OUT/bdownloader VERSION DIST` |
| Try them in empty containers | `packaging/test-app.sh DIST SCRATCH` |
| macOS `.dmg` | `BD_LICENSES=OUT/licenses packaging/macos.sh OUT/bdownloader VERSION DIST` |

Every file is made with a `.sha256` beside it. The build stops if a part of the app has no known licence, and the
packaging scripts refuse a file that lacks a licence or holds the fake host or its plugin (`check.sh`).

## Linux requirements
- glibc 2.35 or newer: Ubuntu 22.04 and later, Debian 12 and later, current Fedora
- x86-64 with AVX2 (x86-64-v3, about 2013 and later), or arm64
- a desktop session: Wayland or X11
- a Vulkan driver and loader (`libvulkan.so.1`). Mesa's software driver is enough
- `libwayland-client`, `libxcb`, `libxcb-randr`, `libxkbcommon`, `libfreetype`, `libharfbuzz`, `libfontconfig`,
  `libgcc_s`, one font, and the system's CA certificates

The `.deb` and `.rpm` bring the libraries. Extracting archives needs 7-Zip, which is not a dependency.
