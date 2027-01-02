# Tasks

## 1. Base

- [x] 1.1 [model:opus] [after:phase-4-accounts-plugins#2.2] Try installed plugins: build a `bd.plugin` plugin as WebAssembly, compare engines by licence, upkeep, known problems, limits and platforms, and run the plugin in the best one from Blood. Record it in `docs/findings/wasm.md`; verify: a module that loops, one that fills memory and one that imports file access are each stopped, and start, call and size are measured
- [x] 1.2 [model:opus] [after:1.1,phase-4-accounts-plugins#3.3] Settle the SDK: what belongs to it and what stays private, its version, the exports of a plugin file, and how authors get it. Add doc comments to every public item; verify: the sample plugin builds as a file outside this repository, and a unit test refuses an unknown version

## 2. Running installed plugins

- [x] 2.1 [model:opus] [after:1.2] Write `pkg/wasm` with the engine from pinned source, and run plugin files in the worker. Cover "Same limits as built-in plugins", apart from the changed file; verify: those scenarios pass, and a container test runs hostile files
- [x] 2.2 [model:sonnet] [after:1.2] Write `pkg/pluginstore`, which checks, keeps, updates and removes plugin files. Cover "Adding a plugin", "Plugin file was changed" and "Managing plugins", apart from the two about choosing and requests; verify: those scenarios pass
- [x] 2.3 [model:sonnet] [after:2.1,2.2] Choose between built-in and installed plugins. Cover "Same host as a built-in plugin" and "No plugin is fetched"; verify: those scenarios pass
- [x] 2.4 [model:opus] [after:2.1] Take from the worker what it does not need before it loads a plugin file, after a trial of what Linux, macOS and Windows allow; verify: a worker that tries to open a file, connect or start a process is stopped, on each platform where that is possible, and `docs/findings/wasm.md` says where it is not

## 3. For authors

- [x] 3.1 [model:sonnet] [after:1.2] Write the template and the test kit. Cover "Test with written answers"; verify: that scenario passes, and the template builds and passes its test outside this repository
- [x] 3.2 [model:sonnet] [after:2.2,3.1,phase-6-desktop-app#3.2] Add `bdownloader plugin new` and `plugin check`. Cover the rest of "Writing a plugin"; verify: those scenarios pass
- [x] 3.3 [model:sonnet] [after:phase-4-accounts-plugins#1.3] Make the reference from the doc comments, and check that it is complete. Cover "Every public item is described" and "Undescribed item"; verify: those scenarios pass
- [x] 3.4 [model:opus] [after:3.1,2.3] Write the tutorial and the guide in `docs/plugins/`, with code from tested packages. Cover "Examples work"; verify: that scenario passes, and an agent that sees only the SDK and these pages writes a working plugin for a made-up host
- [x] 3.5 [model:sonnet] [after:3.2,3.3,3.4] Run the tutorial in a container, and put the pages on the website. Cover "Tutorial from start to end"; verify: that scenario passes, and the website's own scenarios still do
- [x] 3.6 [model:haiku] [after:3.1,2.3] Keep a built plugin of the first SDK as a test file. Cover "Plugin of an earlier SDK"; verify: that scenario passes, and a check fails if the file changes

## 4. In the app

- [x] 4.1 [model:sonnet] [after:2.3,phase-6-desktop-app#1.2] Write the plugins view: add, agree, update, turn off, remove; verify: tests go through each with `ui.FakeShell`, and every part has a name for a screen reader

## 5. Gate

- [x] 5.1 [model:opus] [after:1.2,2.4,3.5,3.6,4.1,phase-6-desktop-app#4.2] Attack the sandbox and the checks of plugin files, fix what is found, and run a plugin file on macOS and Windows on a runner, and try plugin files and the worker without rights on a macOS runner; verify: `scripts/verify --docker` exits 0 with trace strict for this change
- [ ] 5.2 [model:opus] [after:5.1,phase-7-release#1.13] Run plugin files on Windows in an AppContainer without capabilities, in a job that allows no child process. First a hostile probe on a runner; if it gets out, they stay off there. Add them to the installer and the guide; verify: the hostile modules and the tutorial's plugin run in the Windows trial
