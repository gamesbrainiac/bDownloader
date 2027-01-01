# Blood's `ui` with a title bar for Wayland

Blood 0.0.30 asks a Wayland desktop to draw the title bar and ignores the answer. GNOME and Weston draw none, so the window cannot be moved or closed. `titlebar.patch` makes the host report that, and adds the requests that a bar drawn by the app needs. It also marks the two Keychain services as `shareable`, because several of our tasks use them. Their C code keeps no state. Why it is done this way: [docs/findings/ui/titlebar.md](../../docs/findings/ui/titlebar.md).

| File | |
|---|---|
| `titlebar.patch` | Our change to Blood, which is MIT licensed. Ours is offered under the same licence. |
| `apply` | Fetches the official source at a pinned commit, checks its SHA-256, applies the patch and writes `src/` |
| `src/` | The result, with Blood's licence and notices. It is committed, so that a fresh clone builds without this step. Never edit it: `apply --check` in pre-push makes it again and compares. |

`apply` takes a few seconds and needs the network, and does nothing when `src/` is current. `tools/access.mjs` does not look here, and our format and lint checks leave `src/` out, because it is not our code. Blood still checks it with the workspace.

## A new release of Blood
1. Set `commit` in `apply` to the commit of the release's tag.
2. Run `./apply --print-hash` and set `sha256` to what it prints.
3. Run `./apply`. If the patch does not fit, it says so and leaves `src/` alone. When it fits, commit `src/` with it. First look whether Blood has a title bar of its own now (anomalyco/blood#13425 and #1901): then delete this folder.
4. Otherwise make the change again in a clone of the new release, and write the patch with
   `git diff --full-index -- pkg/ui > titlebar.patch`.
5. Run [the trial](../../docs/findings/ui/titlebar/trial), which uses the window on three desktops.
