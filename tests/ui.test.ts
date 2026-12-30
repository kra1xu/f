/// <reference lib="dom.iterable" />
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { t, translate, type Word } from '../client/src/ui/dictionary'
import { SaveStore } from '../client/src/game/SaveStore'

afterEach(() => vi.unstubAllGlobals())

it('supplies both translations for every static visible label and accessible name', () => {
  const html = readFileSync(new URL('../client/index.html', import.meta.url), 'utf8')
  const keys = Array.from(html.matchAll(/data-(?:word|label)="([^"]+)"/g), match => match[1] as Word)
  expect(keys.length).toBeGreaterThan(40)
  expect(html).toContain('<html lang="pl">')
  for (const lang of ['pl', 'en']) {
    vi.stubGlobal('document', { documentElement: { lang } })
    for (const key of keys) expect(t(key).trim().length).toBeGreaterThan(0)
  }
})

it('changes text and accessible names without replacing nested controls', () => {
  const label = { dataset: { word: 'garage' }, textContent: '' }
  const button = { dataset: { label: 'settings' }, title: '', setAttribute: vi.fn() }
  vi.stubGlobal('document', { documentElement: { lang: '' }, querySelectorAll: () => [label, button] })
  translate('pl')
  expect(label.textContent).toBe('Garaż')
  expect(button.setAttribute).toHaveBeenLastCalledWith('aria-label', 'Ustawienia')
  translate('en')
  expect(label.textContent).toBe('Garage')
  expect(button.title).toBe('Settings')
})

it('persists language and steering assistance and protects invalid preferences', () => {
  let raw: string | null = null
  const port = () => ({ getItem: () => raw, setItem: (_key: string, value: string) => { raw = value } })
  const save = new SaveStore(port)
  save.configure({ language: 'en', assist: false })
  expect(new SaveStore(port).data.settings).toMatchObject({ language: 'en', assist: false })
  for (const invalid of [{ language: 'xx' }, { assist: 1 }]) {
    const bad = JSON.stringify({ ...save.data, settings: { ...save.data.settings, ...invalid } })
    raw = bad
    const protectedStore = new SaveStore(port)
    expect(protectedStore.status).toBe('corrupt')
    protectedStore.configure({ language: 'pl' })
    expect(raw).toBe(bad)
  }
})
