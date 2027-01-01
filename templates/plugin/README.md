# videos

A bDownloader plugin. `lib.blood` is the plugin, and `lib_tests.blood` its tests with written answers of the site.
The name `videos` stands for your plugin's name throughout, so that the template builds as it is.

Run these in this folder:

```sh
blood pkg lock    # once, and after a change of package.blood
blood test        # no network needed
blood check
blood lint
BLOOD_CPU=-mno-simd128 blood build videos --target wasm32-unknown-unknown --emit cdylib --opt s -o videos.wasm
```

The build needs `clang` and `wasm-ld`. `videos.wasm` is the file that users install.

Read more:
[tutorial](https://github.com/gamesbrainiac/bdownloader/blob/main/docs/plugins/tutorial.md),
[guide](https://github.com/gamesbrainiac/bdownloader/blob/main/docs/plugins/guide.md),
[reference](https://github.com/gamesbrainiac/bdownloader/blob/main/docs/plugins/reference.md).
