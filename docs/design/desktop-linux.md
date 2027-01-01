# The installed program on Linux

The same program as on [Windows](desktop.md), from the same files in `desktop/`, with the companion inside. All that is said there holds here too, except for what follows.
Where the code turns out to need something else, change this page in the same pull request.

## Two packages, for 64-bit PCs

| | For | Why |
|---|---|---|
| **`.deb`**, the first choice | Ubuntu, Mint, Debian, Pop!_OS | A double click installs it, with its entry in the menu and its kinds of files. It can bring what the sandbox of Electron needs |
| **`.AppImage`** | Fedora, Arch, openSUSE and all others | One file for every system, nothing to install, and it can replace itself with a new version |

**Not Flatpak or Snap:** both shut a program off from the rest of the system, and then it finds none of the person's plugins and cannot start them. **Not `.rpm` yet:** the AppImage serves those systems, and a third
package is a third thing to test. Both packages need Ubuntu 22.04 or anything as new, like the companion.

electron-builder makes both on Linux: `desktop/builder.linux.json`, beside the one for Windows and not in it.

## The sandbox

Electron shuts its pages in with *user namespaces*. Ubuntu from 24.04 on forbids these to programs that it does not know.

- The `.deb` brings an AppArmor profile that allows them for our program alone, and removes it again.
- The AppImage cannot. electron-builder's start file `1.0.3` (`toolsets.appimage`) then starts the program without the sandbox. A page of ours is shown and nobody else's, but a song is a stranger's file,
  so the program says once in one sentence that the `.deb` is safer on this system.
- We never tell anybody to change the settings of their system for this, and never pass `--no-sandbox` ourselves outside a check.

## Where things lie

| | |
|---|---|
| Songs and settings | `$XDG_DATA_HOME/Bloodline`, usually `~/.local/share/Bloodline`. Not `~/.config`, where Electron would put them: songs are large |
| Copies as files | `Bloodline` in the person's documents folder, whatever it is called in their language |
| The program | `/opt/Bloodline` from the `.deb`. The AppImage stays where the person put it |

This is fixed with the first release: moving it later would lose songs. Removing the package never touches songs or copies. With `apt`, a program cannot ask about them, so the guide says which folder to delete.

## The window

Plugins on Linux draw into windows of X11. Bloodline's own window therefore runs through X11 too, also on a Wayland desktop, where the system has XWayland for it: only then can a plugin's window stay in
front of it, as on Windows. If that turns out to be blurred on screens with a scale of 125 or 150 percent, the part "like a Linux program" weighs it anew and writes down what it found.

Electron 45 chooses between X11 and Wayland before it reads any of our code. A switch added by `main.cjs` comes too late: the window then belongs to Wayland, the process that draws it speaks X11, and nothing
appears. So on Wayland the program starts itself once more with `--ozone-platform=x11`. A desktop without X11 shows it through Wayland, and there the windows of plugins do not open.

## Kinds of files

Songs and backups are ours. The package also gives a name to `.als`, `.rpp`, `.dawproject` and `.flp`, because a Linux desktop has none and takes an Ableton set for an archive. Bloodline then opens them with a
double click where no other program claims them. It writes no default for any of them, nor for sound and MIDI.

## Updates

- **AppImage:** as on Windows. electron-updater replaces the file when the program closes. It deletes the old file before it moves the new one there, so `updates.cjs` looks right before that whether the folder has room
  for the new file and 32 MiB more. If not, the old one stays, and the page says how much to free.
- **`.deb`:** the program says that there is a new version and opens the page with the download. Installing needs the password of an administrator, and a program that asks for one by itself is not to be trusted.

`latest-linux.yml` lies in the same release as `latest.yml`.

## Not part of this

A sound driver like ASIO. On Linux the browser engine plays through PulseAudio or PipeWire. A way through JACK or PipeWire directly could come later, behind `companion/src/driver.h`.
