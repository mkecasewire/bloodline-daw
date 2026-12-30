# Blood UI browser host

`abi.js`, `editor.js`, `host.js`, `render.js`, `trap.js` and `window.js` are copies of `pkg/ui/web/js` from Blood 0.0.24,
and `ui.wgsl` is its `pkg/ui/linux/shaders.wgsl.inc`. They are under Blood's MIT license, in `LICENSE`.

Every change is marked with a `Bloodline:` comment. To update, copy the new files and apply these again:

| File | Change | Why |
|---|---|---|
| `window.js` | `openWindow` also returns `exports` and `handle` | the page calls the `app_*` functions |
| `host.js` | `start({ wasmUrl, onFrame })` returns `{ exports, handle, wake }` and does not run by itself | same |
| `host.js` | pointer events carry Shift, Ctrl, Alt and Cmd | they change what a click or drag does |
| `host.js` | a list of app shortcuts (`shortcutCode`) is sent to the app and kept from the browser; all other keys stay with the browser | the stock host drops keys with Ctrl or Alt, Home, Delete and the arrows |
| `host.js` | Enter in a text field reaches the app | it finishes a rename |
| `host.js` | after every step the surface gets the mouse cursor that `app_cursor` names | it tells what a drag will do |
| `host.js` | field and focus colors, square corners | they were made for dark themes |
| `render.js` | text sits on the baseline CSS would give it | canvas's 'middle' is 1 to 2 pixels higher in system-ui |
| `render.js` | the tabular mono face is semibold | the position display |
| `render.js` | plain rectangles take a short path on Canvas 2D | a waveform is thousands of them |

The page needs `<div id="surface">` holding `<canvas id="back">`, `<canvas id="labels">` and `<div id="access">`.

The stock wheel handler only scrolls. The page adds its own, which must run first (capture phase, not passive), call
`app_wheel`, and on true call `preventDefault()` and `wake()`.
