# Hostile plugin files, built

They are `../hostile.c` as `../build` compiles it, for the macOS trial (`docs/findings/macos/trial`): Apple's Clang has no
WebAssembly. `../run` does not use them, and compiles its own.

`tools/tests/plugin-file.test.mjs` fails if one of the two sources has changed since. Then build them again:

```sh
mkdir DIR && docker/pluginfiles/workspace DIR && cd DIR && blood pkg fetch && check/build files
```

Copy the files here, except `sample`, `cut`, `text` and `empty`, and put the new sum into the next line.

`cat hostile.c build | sha256sum`: 47a19c84b9e2090522814cbc3bdeaa14427624d93e4c02548fdc91e7d3c349d0
