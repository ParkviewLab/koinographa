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

- A drop may be reported just after the drag's source reports its end, so the main process waits 150 ms (`DROP_WAIT_MS`) before taking an unclaimed drag as a tear-out, as the trial did. Each drag of a tab has a token of its own, so that a wait which ends after the same tab has been dragged again leaves the new drag alone; a drop is accepted only once, and only for a tab whose drag is open (`createDropTracker`).
- The drag's start is accepted only from the tab bar of the tab's window, and its end only from the bar it began in; drops that a page made up rather than the system (`isTrusted` false) are ignored. The board page's capture listeners are installed only under Wayland, told by an argument the main process passes to the page (`--koinographa-system-drag`).
- A press in a tab bar clears a system drag of that bar whose end was never reported, and draws the tabs as they are, without moving anything.

What remains a limit under Wayland: a torn-out window opens where the system puts it, and a window cannot be moved by dragging its only tab. Both would need Electron to offer the window-drag protocol.

## Still to be tried by hand

The method was proved by the trial on a plain page; the following are checked only by hand on Ubuntu under Wayland, and have not yet been:

- that a drop on a board page is taken, and that the capture keeps it from Excalidraw, whilst an image file dropped on a board is still inserted;
- that the tab's id reaches the window that takes the drop;
- the order and timing of the drop against the drag's end;
- that a window emptied by a drop closes without leaving a drag in progress;
- a drag given up with Escape, which cannot be told apart from one that no surface took and is therefore expected to tear the tab out;
- where new windows are placed, and how the drag's picture looks;
- that the bar's outline and gap stay steady whilst a tab is held still over it;
- that, should a drag's end ever go unreported, a press in its tab bar draws the tabs again and the next drag works.

---
<sub>© 2026 Gary Frattarola · Licensed under [CC-BY-4.0](../LICENSES/CC-BY-4.0.txt)</sub>
