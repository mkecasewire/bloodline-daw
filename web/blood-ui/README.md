# Blood UI browser host

`abi.js`, `editor.js`, `host.js`, `render.js`, `trap.js` and `window.js` are copies of `pkg/ui/web/js` from Blood 0.0.30,
and `ui.wgsl` is its `pkg/ui/linux/shaders.wgsl.inc`. They are under Blood's MIT license, in `LICENSE`.

`changes.js`, `from-here.js`, `icons.js`, `pictures.js`, `settle.js`, `settle.js`, `settle.js` and `triangles.js` are Bloodline's own. `tools/icons.mjs` makes `icon-shapes.js`.

Every change is marked with a `Bloodline:` comment. To update, copy the new files and apply these again:

| File | Change | Why |
|---|---|---|
| `window.js` | `openWindow` also returns `exports` and `handle` | the page calls the `app_*` functions |
| `window.js`, `host.js` | `openWindow` also takes a compiled module, and `start` a promise of one as `wasmModule` | `web/app-module.js` compiles it while the scripts load |
| `window.js`, `host.js` | `openWindow` also takes the functions of an app that runs already, and `start` as `app` | the window of an instrument (`web/face.js`) draws a second surface of the page that opened it |
| `render.js`, `host.js` | a text that starts with U+0003 is a picture of `web/art/` (`pictures.js`) | Blood 0.0.28 has 64 pictures at most in the browser, and none in the Canvas 2D drawing |
| `render.js` | a text that starts with U+0004 is an icon of `icon-shapes.js`, in the colour of the text (`icons.js`) | icons are the same on every computer and sharp at every size |
| `host.js` | `start({ wasmUrl, onFrame })` returns `{ exports, handle, wake }` and does not run by itself | same |
| `host.js` | `start` calls `beforeFirst({ exports, handle })` before the first frame | what the bar shows depends on the computer, and its buttons moved under the pointer after the first picture |
| `host.js` | an empty text field shows no label as a placeholder | the app draws its own hint in the same place |
| `host.js` | while a view scrolls the elements of all controls follow after it (`settle.js`) | moving two hundred of them made the browser work out the page again for each picture |
| `host.js` | pointer events carry Shift, Ctrl, Alt, Cmd and the right button (1 in bits 16–17). Suppress the native context menu outside text fields | let the app show its own menus |
| `host.js` | sends the shortcuts that `app_shortcuts` lists (`listenFor`, `shortcutCode`), except in text fields; the browser keeps all others. A letter of another layout counts as the one printed on that key, and held keys repeat only for a few | the app's table of commands decides, and a person can change it; the stock host drops keys with Ctrl or Alt, Home, Delete and the arrows |
| `host.js` | in text fields, only shortcuts with a 1 or 2 in that list reach the app, and in those of a menu also Up, Down and the page keys (`worksWhileTyping`). Down also does if the field has a list below it (`fieldHasList`) | the search opens from anywhere, and its list is chosen from while typing |
| `host.js` | keys without a target do not reach the app while a panel of the page is open (`isRootTarget`) | a button that is switched off loses the focus, and the keys then changed the song behind the panel |
| `host.js` | a value that starts with U+0001 makes a control a slider with its value, or a clip (`controlRole`) | Blood 0.0.28 has no such roles for the browser |
| `host.js` | `start` also returns `announce`, which speaks a text in the live region | a screen reader hears what changed |
| `host.js` | a control without a name that is not a text field has no element (`forKeys`) | Blood lists every area that takes the pointer, and Tab stopped at each |
| `host.js` | a control that can be selected and has only a value is named after it (`forKeys`) | PoraUI 0.4.0 names its tabs and the choices of a list this way |
| `host.js` | after a press on a place without a control, Tab goes on from the closest one (`tabFromHere`, `from-here.js`) | the surface had the focus, and Tab began at the first button of the page |
| `host.js` | what lies over the page is a group named after the panel's title (`panelTitle`), which is announced when it opens | nothing told a screen reader that a panel had opened |
| `host.js` | a pointer move waits for the next animation frame and takes the place of its step | a step draws the whole page; stock, every move draws once more |
| `host.js` | after every step the surface gets the mouse cursor that `app_cursor` names | it tells what a drag will do |
| `host.js` | field and focus colors from the variables of `web/style.css`, square corners | they follow the theme |
| `host.js` | a list row without a name is named by its value | PoraUI names its rows so, and screen readers would not find them |
| `host.js` | the canvases have a pixel for each of the screen's when CSS scales the surface | the size of the interface can be chosen |
| `render.js` | text sits on the baseline CSS would give it | canvas's 'middle' is 1 to 2 pixels higher in system-ui |
| `render.js` | a system font wider than the usual ones is drawn narrower | Blood guesses the width of a text, and DejaVu Sans lost its last letters |
| `render.js` | a text in a hug box as wide as Blood's guess is drawn narrower | PoraUI sizes a label to that guess, and system-ui lost its last letters |
| `render.js` | of a text with U+0002 only what stands before it is drawn, in its place in the whole (`paintPart`) | the words that were sung have another colour, and Blood cannot know where they end |
| `render.js` | what stands between two U+0005 in a text is drawn bold | the matching letters in the search are marked so |
| `render.js` | triangles are painted on Canvas 2D too, between the rectangles and the strokes of their band (`triangles.js`) | Blood paints them only with WebGPU, and the areas of a chart are made of them |
| `render.js` | the tabular mono face is semibold | the position display |
| `render.js` | plain rectangles take a short path on Canvas 2D | a waveform is thousands of them |
| `render.js` | dots that lie wholly in their clip take a short path on Canvas 2D | the sphere of Voices is up to 384 of them in each picture |
| `render.js` | Canvas 2D, and WebGPU only with `?gpu=1` in the address | text lies between the shapes, so WebGPU copies the whole page up to eight times a frame |
| `render.js` | Canvas 2D paints only the rectangles that changed since the frame before, which `changes.js` finds, apart for the page and for what floats above it | the playhead and meters move all the time, the waveforms do not, and a menu leaves the page below it alone. The window of an instrument joins places close together (`close`) |
| `render.js`, `changes.js` | Canvas 2D draws the triangles of a canvas, and a change of those triangles paints their places again | Blood 0.0.28 leaves triangles to WebGPU, and the String section draws each player as one |

The page needs `<div id="surface">` holding `<canvas id="back">`, `<canvas id="labels">` and `<div id="access">`.

The stock wheel handler only scrolls. The page adds its own, which must run first (capture phase, not passive), call
`app_wheel`, and on true call `preventDefault()` and `wake()`.
