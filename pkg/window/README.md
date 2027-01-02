# The app's window

`bd.window` says what the window shows and what the user can do in it. It has no access to files, the network or the screen. `apps/bdownloader` opens the real window and joins it to the engine.

```
engine ──Snapshot, at most 10 a second──▶ State.arrive ─▶ draw ─▶ the window
   ▲                                                                 │ Msg
   └────────────── State.take_requests ◀──── on ◀────────────────────┘
```

| File | |
|---|---|
| `state.blood` | The whole window: its state, `draw` and `on`. It hands each message to its view. |
| `snapshot.blood` | What the engine sends, and what it is asked |
| `<view>/` | One view: `view.blood`, `stand_in.blood`, tests, `pictures` |
| `parts/` | Colours, numbers in words, controls, lists, pages and dialogs, for all views |
| `stand_in.blood` | An engine for tests: the real queue, grabber and gate, with made-up files and time |
| `test_window.blood` | The window without a screen, used through its words |

## Write a view
Every view has a folder, and is already in the tabs, the state, the snapshot and the stand-in. So you **edit only files in your folder**. `downloads/` is an example.

`view.blood` has, in the namespace `bd.window.<view>`:

| | |
|---|---|
| `Shown` | What the engine sends. Plain data, with a default for every field. Make it with a pure function from what the engine has (`Shown.of`), so that the app and the stand-in do it alike. |
| `State` | What only the window knows, such as what is typed or how far a list is scrolled. Every field has a default. |
| `Msg` | What the user does here |
| `Request` | What this view wants from the engine |
| `draw(shown, state, look, mut v)` | Draws it. `look` has the colours, and the size of the view in `look.room`. |
| `on(mut state, msg, shown, mut out)` | Changes the state. `out` takes requests, commands for the window, and where to go next. |

`stand_in.blood` has `show`, which makes `Shown` from the stand-in engine; `serve`, which does a request; and `sample`, which adds something to see for pictures. What the real packages cannot do yet goes into `Made`, which `StandIn` has as `for_<view>`.

`questions` has no tab: a question has its place under every view, and [`arrived`](questions/view.blood) can ask the desktop for a picture. `bd.window.Msg.Pasted` goes to the link grabber, and `CloseAsked` to the questions.

## Parts
`bd.window.parts` has `button`, `button_if`, `field`, `password_field`, `switch`, `choice`, `progress`, `progress_unknown`, `mark`, `heading`, `soft`, `notice`, `long_list`, `page` and `dialog`. Each takes `look`.

A field's text is in the view's `State`, as a `ui.TextField`:
```blood
pub struct State { pub name: ui.TextField = ui.TextField {} }
pub enum Msg { Named { change: ui.FieldChange }, Save }
// in draw
parts.field(mut v, "name", "Name", s.name, .None, look, .Some(.Save)) { move change => .Named { change } }
// in on
.Named { change } => { let _ = s.name.apply_change(change) },
```
`.Some(.Save)` is sent by Enter in that field; `.None` sends nothing. The text is `s.name.value`, and `s.name.set("")` replaces it.

- The window is never smaller than `bd.window.SMALLEST`. **Every control of a view fits into that**, because `ui` leaves out of the Tab order what is scrolled out. Divide a long form into parts that the user opens, such as the groups of the settings.
- `page` scrolls with the wheel when there is less room, such as while a question is open.
- `pick_list` is a long list with one picked row. The arrow keys move it, and the controls for the picked row are beside the list and not in every row.
- `dialog` covers the window if `draw_over` draws it. The link grabber, the accounts and the questions have that function. To add it to a view, call it in `dialogs` in `state.blood`. `passphrase` has no tab: its line is under the accounts, and its dialog can open over any view.

## Rules
- **A focus ring needs room.** A control's style names it in `focus_for`, and the control is 4 points or
  more from the edge of the window. `keyboard_tests.blood` checks Tab, the ring and the names in every tab;
  add the parts and dialogs of a view to `places` and `every_dialog` there.
- **Draw only what is seen.** Use `parts.long_list` for a list that can be long.
- **`draw` does no work.** Sums and sorting belong in `Shown.of`.
- **Every control has words**, and a state has a word or a symbol, not only a colour. Two buttons of one view do not have the same words: `Start photos`, not `Start` in every row.
- Colours come from `look`, never from a number in a view.
- Shortcuts with `v.key` work only while your view is open. A text field takes its keys first.

## Test a view
```blood
test "the user pauses everything" {
    let engine = bd.window.StandIn.new()
    let _ = engine.put("big", ["https://files.test/big.bin"])
    let w = bd.window.TestWindow.open(engine)
    w.press("Pause all, button")?
    assert w.around("big.bin").contains("paused, text")
}
```

`press` takes the words that a screen reader says, which are the name and the role. `dbg(w.words())` shows all of them. `fill` types into a field, `pass` lets time go by, and `refresh` shows a change that you made to `w.engine`.

Run `blood test pkg/window`, and `haemo test --suite desktop_app` or `settings` for the scenarios. In `steps/`, each view has its own file, and the shared `World` has the window.

## See it
`docker/window/run` checks that the real window opens and works. `docker/window/run --pictures DIR [NAME]...` takes pictures in light and dark. The newest ones are in [docs/findings/window.md](../../docs/findings/window.md): take them again when a view changes its look. Each line of a view's `pictures` file is one picture: its name, and the controls to use first.

```
add-links: Link grabber, button | Add links, button
```

## A new view
Make its folder as above. Then add it once to `Tab` in `lib.blood`, to `Snapshot` and `Request` in `snapshot.blood`, to `state.blood` and to `stand_in.blood`. The compiler names every place that is missing.
