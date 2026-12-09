<!--
SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
SPDX-License-Identifier: CC-BY-4.0
-->

# Tabs under Wayland

Koinographa 0.1.0 kept its tabs within one window under Wayland on Ubuntu, and its manual and its record of decisions said that Wayland made this necessary. It did not: a trial on Ubuntu under native Wayland had already shown a tab leaving its window and joining another, by a method the build then left out. This document records what that trial found, how the result was lost on the way to the release, and the method Koinographa uses under Wayland since 2026-12-08. The decisions themselves are in [`decisions.md`](decisions.md), section "Tabs and windows".

## What Wayland withholds

A Wayland session tells an application neither where the pointer is on the screen nor where the application's own windows are, and an application may not place its windows; the system places them. A tab drag that decides by positions (is the pointer over this window's tab bar, or outside every window?) therefore has nothing true to decide with. Koinographa detects Wayland as before: a Linux session whose `XDG_SESSION_TYPE` is `wayland`, or which has a `WAYLAND_DISPLAY`, unless the app was started with `--ozone-platform=x11` or `--ozone-platform-hint=x11`.

## The trial, 2026-11-22 to 2026-11-24

Before Koinographa was built, a trial app with a tab bar of its own tried two ways of dragging a tab between windows. The system's drag is the browser's own drag and drop, which the operating system carries between windows. The pointer drag follows the pointer's place on the screen, with a small picture of the tab's page in a window of its own. Both were tried by hand on macOS, where the pointer drag was preferred because it has no fly-back animation, and then on an Ubuntu machine (GNOME, native Wayland, Electron 43.8.0).

The first runs on Ubuntu failed, and their logs show why. The trial's system drag still compared positions:

- The main process read the pointer as (0, 0) at the end of every drag.
- Every window was reported at nearly the same place, (22, 19) for windows with a title bar and (16, 10) for a frameless one, so the windows could not be told apart.
- The place the page gave for the end of a drag lay at the window's edge, wherever the pointer had really gone.

So a tab let go well below its window was taken to be over it and did not move, and a tab let go on a second window was taken to be over its own and did not join. The pointer drag failed outright: its picture opened in the centre of the screen and did not follow the pointer, and every drag ended as a tear-out.

The trial was then corrected so that the system's drag consults no position. Each window's tab bar and each tab's page accepts a dragged tab and reports which tab arrived; a drop on a tab bar joins that window at the place under the drop, a drop on another window's page joins that window, a drop on the tab's own page moves nothing, and a drag that no surface of the app took is a tear-out. The dragged tab carries only a data type of the app's own, since an earlier test on macOS had found a terminal taking a tab carried as plain text and receiving the text.

Tried by hand on the same machine under native Wayland on 2026-11-24, the corrected trial worked:

- a tab let go where no window of the app took it tore out into a new window;
- a tab let go on another window's tab bar, a frameless window's included, joined that window.

One shortcoming remained: the new window opened in the centre of the screen, not where the tab was let go. That is the limit Wayland sets, since the system places a new window and the app is told no true position to ask for. Wayland has a protocol for moving a window during a drag, made for tearing tabs out (`xdg-toplevel-drag`), and Chromium uses it for its own tabs, but Electron offers no call that reaches it; a search of Electron's source for the protocol's names and Chromium's entry points to it found nothing, and an open feature request asks for it ([electron/electron#54650](https://github.com/electron/electron/issues/54650)). X11 compatibility mode was ruled out as a remedy.

## How the result was lost

Three steps took the trial's result off course between the trial and the release.

1. On 2026-12-04, when the first release's requirements were settled, the tabs requirement was recorded with a "known limit": under Wayland the tabs stay within one window, since Electron cannot tell the app's windows apart in a drag. That ground came from the trial's runs before its correction, not from the corrected trial.
2. On 2026-12-06, when tabs were built, the system's drag was left out altogether, so that no other app could take a dragged tab, and only the pointer drag was kept. The pointer drag needs positions, so under Wayland it could only reorder tabs within their bar.
3. The manual and `decisions.md` then described that as a limit of Wayland, where it was a limit of how Koinographa 0.1.0 was built.

The second step's concern was already answered by the trial: a drag that offers no text, file or link, only a data type of the app's own, gives no other app anything it can use. The statement of a platform's limit is now checked against the record of the trial it rests on before it is written into a document or a decision.

## The method since 2026-12-08

Under Wayland, Koinographa uses the corrected trial's method; on macOS and in Ubuntu's X11 session the pointer drag is unchanged.

- The tab bar makes its tabs draggable with the system's drag and drop, and a drag carries only `application/x-koinographa-tab` with the tab's number. It offers no text, file or link, so no other application is given anything it can use (Chromium may pass custom data types on to other Chromium applications; not verified). The drag's picture is the system's own picture of the tab.
- Each window's tab bar accepts such a drag and reports the drop with the place among its tabs under it. Each board page's preload (`src/preload/index.js`) takes such a drag on the page in the capture phase, before Excalidraw sees it, and reports the drop; every other drop, a file or an image dragged onto a board, is left to Excalidraw as before.
- The main process decides by the surface that took the drop (`dropOutcome` in `src/main/tabdrop.js`, tested in `tests/tabdrop.test.js`) and carries the decision out with the same moves as the pointer drag, so a board's page moves between windows without being reloaded:

| Let go on | What happens |
| --- | --- |
| A window's tab bar | The tab joins that window at the place under the drop; on its own bar it changes place. |
| Another window's board | The tab joins that window, at the end. |
| Its own window's board | Nothing moves. |
| Anything else (the desktop, another application) | The tab tears out into a new window, which the system places. |
| Anything else, when it is its window's only tab | Nothing moves; the window stays where it is, since the app cannot move it there. |

- A drop may be reported just after the drag's source reports its end, so the main process waits (`DROP_WAIT_MS`, 150 ms in the first build, 250 ms since 2026-12-09) before taking an unclaimed drag as a tear-out. Each drag of a tab has a token of its own, so that a wait which ends after the same tab has been dragged again leaves the new drag alone; a drop is accepted only once, and only for a tab whose drag is open (`createDropTracker`).
- The drag's start is accepted only from the tab bar of the tab's window, and its end only from the bar it began in; drops that a page made up rather than the system (`isTrusted` false) are ignored. The board page's capture listeners are installed only under Wayland, told by an argument the main process passes to the page (`--koinographa-system-drag`).
- A press in a tab bar clears a system drag of that bar whose end was never reported, and draws the tabs as they are, without moving anything.

What remains a limit under Wayland: a torn-out window opens where the system puts it, and a window cannot be moved by dragging its only tab. Both would need Electron to offer the window-drag protocol. A drag given up with Escape is told apart from one let go nowhere by the key itself; that is the next section.

## Escape, 2026-12-09

This section is written to be followed by another Electron application that drags its own items between its windows with the system's drag and drop under Wayland, and needs a drag given up with Escape not to be taken as a drop on nothing. Koinographa's terms are kept and glossed: the tab bar is a window's strip of draggable items, the board page is the content surface of one item, and a tear-out is what the app does with a drag that no surface of it took.

### The fault

Tried by hand on Koinographa 0.2.0, on Ubuntu (GNOME, native Wayland), Escape pressed during a tab's drag tore the tab out into a new window, as though it had been let go on the desktop. It was judged wrong: giving a drag up should leave the item where it was.

### Why the app cannot see it

Chromium's Wayland drag controller (`ui/ozone/platform/wayland/host/wayland_data_drag_controller.cc`, `HandleDragEnd`, read on Chromium's main branch on 2026-12-09, not at the revision Electron pins) reports both a drag cancelled and a drag that no surface took as `DragOperation::kNone`. Observed in the trial: the tab bar's `dragend` reported `dropEffect` `'none'` both for a drag given up with Escape and for one let go on the desktop (and `'move'` for one let go on a bar), and the positions it reported did not tell the two apart (Wayland withholds true positions in any case; see "What Wayland withholds"). From the drag's own events, the two are one.

### The trial

A copy of 0.2.0 was made to log, in two rounds of hand trials on Ubuntu under Wayland on 2026-12-09:

- `before-input-event` on the `webContents` of every window's tab bar and every board page, in the main process;
- the tab bar's own `keydown` and `keyup` listeners;
- the tab bar's `dragstart`, `drag` and `dragend`, with their positions and `dropEffect`;
- each window's focus.

Drags given up with Escape and drags let go on the desktop were tried, in a window with at least two tabs, since a window's only tab always stays.

What the logs showed:

- GNOME consumed the Escape key's press: no `keyDown` reached the app.
- The Escape key's release (`input.type` `'keyUp'`, `input.key` `'Escape'`) reached the app four times out of four, and only through the main process's `before-input-event` on the `webContents` that had the focus, a board page. The trial logged only the tab bar's own `keydown` and `keyup` listeners, which never saw it; the tab bar did not have the focus. The board page's own listeners were not logged, so whether they would have seen it is not known. `before-input-event` in the main process is the place where the trial confirmed the key.
- It arrived after the drag's end, 86, 95, 64 and 94 ms after `dragend` (at most 95 ms).
- A drop on the desktop gave no key event of any kind.
- The positions `dragend` reported did not distinguish the two.

So the key is the only sign of the difference, and it arrives after the end of the drag, not before it.

### The fix

Register `webContents.on('before-input-event', (event, input) => ...)` on the `webContents` of every tab bar and every board page of Koinographa, as each is created, since the key reaches whichever has the focus. In another app, that means every window from which a drag can start and every window on which a drop can land (an inference: the key goes to the window with the focus, and the trial showed it to be a board page, though the drag began in a tab bar). In the handler, test `input.key === 'Escape'` and ignore `input.type`, so that a press (`keyDown`) or a release (`keyUp`) counts alike; the press was never seen in the trial, but another system may deliver it. Do not call `event.preventDefault()`: Escape keeps its other uses in the app (closing a rename, a question). Do this only under Wayland; the drag on macOS and under X11 is a different one, and is unchanged.

The main process must keep three things (`createDropTracker` in `src/main/tabdrop.js` for the first two, `systemDragEnd` in `src/main/index.js` for the third; `watchEscape` there delivers the key):

1. The drags that are open: one record for each item being dragged, from the drag's start until the wait after its end is over, with a token of its own, so that a wait which ends after the same item has been dragged again leaves the new drag alone.
2. Whether a surface of the app took each drag. A drop on a surface (a tab bar, a board page) is reported to the main process before `dragend` or just after it; it marks the drag as taken. A drag already taken stays taken whatever Escape follows: an Escape pressed after a successful drop moves nothing back.
3. The wait after `dragend`, before an untaken drag is carried out as a tear-out: 250 ms (`DROP_WAIT_MS`). It exists for a late drop and, since the key's release arrives after the end, for the Escape.

When an Escape key event arrives, the most recently begun open drag that no surface has taken is marked as given up (`cancelled()`); an earlier drag still in its wait is not. At the end of the wait, a drag that was given up leaves the item where it was; a drag that was taken is carried out as its drop says; a drag that was neither is torn out. An Escape with no drag open changes nothing, and a drag begun afterwards is not affected by it.

### The cost and the limit

The wait was 150 ms. The latest release arrived 95 ms after the drag's end, which the 150 ms wait would have covered, but 250 ms was chosen, for a margin of 155 ms over the latest figure. The cost: a tab let go on the desktop opens its new window about 0.25 s after the release (0.15 s before), since the wait runs in full from the moment the main process receives the drag's end. The limit: an Escape held down so that its release comes after the wait still tears the tab out, and so would a release delayed beyond 250 ms by a loaded machine. Neither was seen.

### Repeating the trial

To check the fault, or the behaviour on another machine or another version of Electron, in a build that logs:

1. Use a window with at least two tabs, and a second window if the drop on a bar is also to be checked.
2. Log, with the time, `before-input-event` of every `webContents` (`input.type`, `input.key`), the bar's `keydown` and `keyup`, and the bar's `dragstart`, `drag` and `dragend` with positions and `dropEffect`, and each window's focus.
3. Drag a tab out and give the drag up with Escape, several times; then drag a tab out and let it go on the desktop, as many times; then let one go on a bar, and press Escape just after.
4. Compare: the key events' delays after `dragend` (the wait must exceed the longest), whether any reached the app before it, and which `webContents` received them.

## Tried by hand, 2026-12-09

On Ubuntu under native Wayland, Koinographa 0.2.0 was tried by hand, and the Escape fix with it as a test copy built from this change:

- a tab let go on another window's drawing joins that window, and nothing is pasted onto the drawing; an image file dropped from the file manager onto a board is still inserted;
- a tab let go on another window's tab bar joins that window where it was let go;
- a tab let go on the desktop opens in a new window, which the system places, and a stroke not yet saved goes with it;
- a tab dragged within its own bar changes place, and the bar's outline stays steady whilst the tab is held still over it;
- in the trial's log, a drop on a bar was reported to the main process just before the drag's end;
- with the fix, a drag given up with Escape leaves the tab where it was, twice of two, and a tab let go on the desktop or on another window's tab bar still behaves as above.

## Still to be tried by hand

- that a window emptied by a drop closes without leaving a drag in progress;
- an Escape pressed just after a drop on a bar, which must still move the tab;
- that, should a drag's end ever go unreported, a press in its tab bar draws the tabs again and the next drag works.

---
<sub>© 2026 Gary Frattarola · Licensed under [CC-BY-4.0](../LICENSES/CC-BY-4.0.txt)</sub>
