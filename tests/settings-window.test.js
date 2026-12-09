// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { createSoundSetting } from '../src/main/soundsetting.js'
import { appMenu, fileMenuEnd } from '../src/main/appmenu.js'

// A settings store in memory; `fail` makes the next write fail.
function store(initial = true) {
  const s = { sound: initial, fail: false, applied: [] }
  const setting = createSoundSetting({
    load: async () => ({ sound: s.sound }),
    update: async (fn) => {
      if (s.fail) throw new Error('disk full')
      s.sound = fn({ sound: s.sound }).sound
      return { sound: s.sound }
    },
    applied: (on) => s.applied.push(on),
  })
  return { s, setting }
}

describe('the sound setting asked of the main process', () => {
  it('answers the stored value, on at first, and applies it so that a hand edit is seen', async () => {
    expect(await store().setting.get()).toEqual({ sound: true })
    const { s, setting } = store(false)
    expect(await setting.get()).toEqual({ sound: false })
    expect(s.applied).toEqual([false])
  })

  it('writes a change and applies it at once', async () => {
    const { s, setting } = store()
    expect(await setting.set(false)).toEqual({ sound: false })
    expect(s.sound).toBe(false)
    expect(s.applied).toEqual([false])
    expect(await setting.set(true)).toEqual({ sound: true })
    expect(s.applied).toEqual([false, true])
  })

  it('answers the stored value and the reason when the write fails, and applies nothing', async () => {
    const { s, setting } = store()
    s.fail = true
    const r = await setting.set(false)
    expect(r.sound).toBe(true)
    expect(r.error).toMatch(/disk full/)
    expect(s.applied).toEqual([])
  })

  it('takes only true or false', async () => {
    const { s, setting } = store()
    const r = await setting.set('off')
    expect(r).toMatchObject({ sound: true })
    expect(r.error).toBeTruthy()
    expect(s.applied).toEqual([])
  })
})

describe('the menus that open Settings', () => {
  const open = () => {}
  const items = (menu) => menu.submenu.filter((i) => i.label === 'Settings…')

  it('put Settings… after About in the application menu on macOS, with the standard roles', () => {
    const m = appMenu('Koinographa', open)
    expect(m.label).toBe('Koinographa')
    const roles = m.submenu.map((i) => i.role).filter(Boolean)
    expect(roles).toEqual(['about', 'services', 'hide', 'hideOthers', 'unhide', 'quit'])
    expect(m.submenu.findIndex((i) => i.label === 'Settings…')).toBe(2)
    expect(items(m)).toEqual([{ label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: open }])
  })

  it('end the File menu with Settings… and Quit off macOS, and with nothing on macOS', () => {
    const end = fileMenuEnd(false, open)
    expect(end.map((i) => i.label ?? i.role ?? i.type)).toEqual(['separator', 'Settings…', 'separator', 'quit'])
    expect(end[1]).toMatchObject({ accelerator: 'CmdOrCtrl+,', click: open })
    expect(fileMenuEnd(true, open)).toEqual([])
  })
})
