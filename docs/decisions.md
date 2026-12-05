# Decisions

A record of decisions made for Koinographa, each with its date and its ground.

## No Windows installer

Decided 2026-12-05: Koinographa builds installers for macOS (`.dmg`) and Ubuntu (`.AppImage` and `.deb`) and none for Windows. The ground is the handbook's rule for Electron apps ([`electron-tooling.md`](https://github.com/ParkviewLab/handbook/blob/main/docs/electron-tooling.md#packaging-electron-builderyml)): no machine of the lab runs Windows and none is expected, so an app used on the lab's machines builds no Windows installer. The decision is due for another look when a Windows workstation joins the lab or the app is offered to people beyond it.
