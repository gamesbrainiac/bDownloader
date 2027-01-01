# Plugin files of earlier SDKs

Each file is the SDK's sample plugin (`pkg/plugin/sample_tests.blood`), built with that version of the SDK.
`tools/tests/plugin-file.test.mjs` uses each for a link in the engine that the app ships, and fails if a file changes.

`sdk-1.0.wasm` may be built again until the first release, if the SDK changes. After that it never changes.

To add one, when the SDK gets a new version:

```sh
mkdir DIR && docker/pluginfiles/workspace DIR && cd DIR && blood pkg fetch
BLOOD_CPU=-mno-simd128 blood build sample_file --target wasm32-unknown-unknown --emit cdylib --opt s -o sdk-1.1.wasm
```

Put it here, and its SHA-256 into the test.
