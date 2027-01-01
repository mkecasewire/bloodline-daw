# The installed program on a Mac

The same program as on [Windows](desktop.md), from the same files in `desktop/`, with the companion inside. All that is said there holds here too, except for what follows.
Where the code turns out to need something else, change this page in the same pull request.

## One file for every Mac

`Bloodline-<version>-mac.dmg`: open it, drag Bloodline into **Applications**. It holds the program for Apple and for Intel processors (`universal`). That makes it about twice as large, but nobody has to know
which processor they have. electron-builder makes it from `desktop/builder.mac.json`, beside the one for Windows and not in it. A `.dmg` can only be made on a Mac, so GitHub's Mac makes it.

The oldest macOS it runs on is what Electron 45 needs. `LSMinimumSystemVersion` in Electron's own `Info.plist` says which: take it from there and never set it lower.

**Not the App Store:** its programs are shut in, and then they can neither load other makers' plugins nor start a companion.

## Without Apple's signature first

The program is signed for no maker (`identity: "-"`), as the companion is. Apple silicon starts nothing without at least that. What it means:

| | Signed for no maker, now | With Apple's developer account, 99 dollars a year |
|---|---|---|
| First start of each version | macOS blocks it. The person opens **System Settings**, **Privacy & Security**, and clicks **Open Anyway** within about an hour | It opens after one ordinary question |
| New versions | Bloodline says that there is one and opens the page with the download | They can install themselves, as on Windows |
| Leave for the microphone and folders | macOS takes each version for another program and may ask again | It stays |

- **Updates by themselves are not possible without it.** Electron's updater for the Mac refuses a program that is not signed by a known maker. Do not build a way around that: a program that replaces itself
  unchecked is what macOS protects people from.
- Never tell anybody to switch Gatekeeper off or to type `xattr` or `spctl` into Terminal. **Open Anyway** is Apple's own way.
- Whether to buy the account is the owner's decision. Nothing here waits for it. With it, `identity`, notarization, a `.zip` beside the `.dmg` and the updater of Windows come on. The address of the page,
  the `appId` and the data folder stay, so that no song is lost by the change.

The program runs with the hardened runtime and only these exceptions: `allow-jit` (the engine of the page), `disable-library-validation` (plugins are signed by their makers, and Electron's own
parts have no maker in common with ours) and `device.audio-input` (the microphone).

## Where things lie

| | |
|---|---|
| Songs and settings | `~/Library/Application Support/Bloodline` |
| Copies as files | `Documents/Bloodline`. macOS may ask whether Bloodline may write there (not seen on macOS 26.6). After a no, everything else goes on working |
| The program | wherever the person put it, best in **Applications** |

This is fixed with the first release: moving it later would lose songs. Dragging the program into the bin never touches songs or copies. The guide says which folder to delete for that.

## The companion inside

The whole `Bloodline Companion.app` lies inside the program, because its helpers need their own `Info.plist` to stay out of the Dock. This copy has an identifier of its own and **does not announce the address
`bloodline-companion:`**. Otherwise macOS could start it when the website asks for the separate companion.
It is signed again together with the program and with the same three exceptions, because joining the two processors rewrites every `Info.plist`.

## One window

Bloodline has one window, and the song plays in it. Closing it ends the program, as on Windows, after the same questions. Hiding it with **Cmd+H** does not: the song plays on.

`desktop/mac.cjs` has what only a Mac needs. The page gets every key first, and the menu bar what the page left alone. Cmd with Q, H, M, W and the comma, Option+Cmd+H and Ctrl+Cmd+F never reach the page.
An entry of the menu sends the page the name of a command that exists already (`menu` in `preload.cjs`).

The number of the program goes to the companion as `BLOODLINE_APP`. The window of a plugin then lies above Bloodline while one of them is used, and goes when Bloodline is hidden. Without it, as in the separate companion, nothing changes.

## Who can check what

| | |
|---|---|
| A cloud session on Linux | all that is JavaScript or Blood, with `process.platform` handed in; packing with `--dir`; the texts |
| GitHub's Mac | building, signing for no maker, the `.dmg`, starting, opening files, the menu, windows. It is slow and has no microphone, no plugins of other makers and no way to click **Open Anyway**: checks must not depend on speed |
| A MacBook | **Open Anyway** on a downloaded file, the questions of macOS, sound, microphone, MIDI, real plugins and their windows, sleep, signing out, updating by hand |

## Not part of this

A sound driver like ASIO. On a Mac the browser engine reaches Core Audio itself.
