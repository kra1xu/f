import './lobby.css'
import { courses, type Course, type Period, type ServerMessage } from '@night-slide/shared'
import type { StateMachine } from '../core/StateMachine'
import { NetworkClient } from './NetworkClient'
import { label } from './labels'

type Key = Parameters<typeof label>[0]
export function bindLobby(machine: StateMachine, choose: (track: string) => void, signal: AbortSignal) {
  const panel = document.createElement('dialog')
  panel.id = 'lobby'
  const badge = document.createElement('div')
  badge.id = 'roomBadge'
  badge.hidden = true
  document.body.append(panel, badge)
  const words = new Map<HTMLElement, Key>()
  function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, key?: Key) {
    const el = document.createElement(tag)
    if (key) words.set(el, key)
    parent.append(el)
    return el
  }
  function button(parent: HTMLElement, key: Key, run: () => void, id: string = key) {
    const el = add(parent, 'button', key)
    el.id = id
    el.addEventListener('click', run, { signal })
    return el
  }
  function field(parent: HTMLElement, key: Key, max: number, secure = false) {
    const input = add(parent, 'input', key)
    input.maxLength = max
    input.autocomplete = 'off'
    input.type = secure ? 'password' : 'text'
    return input
  }
  function check(parent: HTMLElement, key: Key) {
    const row = add(parent, 'label')
    const box = add(row, 'input')
    box.type = 'checkbox'
    add(row, 'span', key)
    return box
  }
  function select(parent: HTMLElement, title: Key, keys: Key[], tracks = false) {
    const el = add(parent, 'select', title)
    for (const k of keys) add(el,'option',k).value = k
    if (tracks) for (const name of courses) add(el,'option').textContent = name
    return el
  }
  function section(parent: HTMLElement, name: Key) {
    const el = add(parent,'details')
    add(el,'summary',name)
    return el
  }
  const open = button(document.getElementById('session')!, 'online', () => {
    panel.showModal()
    if (net.connected) list()
    else connect()
  })
  button(panel,'close',() => panel.close(),'dismiss')
  add(panel,'h2','lobby')
  const status = add(panel,'p')
  status.id = 'serverStatus'
  status.role = 'status'
  const retry = button(panel,'connect',connect)
  const controls = add(panel,'div')
  const login = add(controls,'div')
  button(login,'guest',() => net.guest())
  const nick = field(login,'nick',18)
  const password = field(login,'password',128,true)
  const credentials = (type: 'register' | 'login') => {
    if (!valid(nick.value, password.value)) return
    net.send({ type, nick:nick.value, password:password.value })
    password.value = ''
  }
  button(login,'login',() => credentials('login'))
  button(login,'register',() => credentials('register'))
  const recovery = section(login,'reset')
  const code = field(recovery,'code',40,true)
  const replacement = field(recovery,'newPassword',128,true)
  button(recovery,'recover',() => {
    if (!valid(nick.value, replacement.value) || !/^[a-f0-9]{40}$/.test(code.value)) return error()
    net.send({ type:'recover', nick:nick.value, password:replacement.value, recovery:code.value })
    replacement.value = code.value = ''
  })
  const player = add(controls,'div')
  const identity = add(player,'strong')
  button(player,'logout',() => net.send({ type:'logout' }))
  const secret = add(player,'p')
  secret.id = 'secretText'
  const deletion = section(player,'delete')
  const current = field(deletion,'password',128,true)
  button(deletion,'confirm',() => {
    if (current.value.length < 10) return error()
    net.send({ type:'delete', password:current.value })
    current.value = ''
  },'confirmDelete')
  const browse = add(player,'div')
  add(browse,'h3','rooms')
  const filter = select(browse,'choose',['allTracks'],true)
  const kind = select(browse,'kind',['kind','public','player'])
  const available = check(browse,'available')
  let page = 0
  function list() {
    prev.disabled = next.disabled = true
    net.send({ type:'list', track:filter.selectedIndex ? filter.value as Course : '',
      kind:kind.selectedIndex ? kind.value as 'player' | 'public' : '', available:available.checked, page })
  }
  function refresh() { page = 0; list() }
  for (const el of [filter,kind,available]) el.addEventListener('change',refresh,{ signal })
  button(browse,'refresh',refresh)
  const roomList = add(browse,'div')
  roomList.id = 'roomList'
  const prev = button(browse,'previous',() => { page = Math.max(0, page - 1); list() },'previousRooms')
  const next = button(browse,'next',() => { page++; list() },'nextRooms')
  const invite = field(browse,'privateCode',6)
  button(browse,'join',() => {
    const room = invite.value.toUpperCase()
    if (!/^[A-Z0-9]{6}$/.test(room)) return error()
    net.send({ type:'join', room })
  })
  const create = section(browse,'create')
  const name = field(create,'name',24)
  const track = select(create,'choose',[],true)
  const hidden = check(create,'secret')
  button(create,'create',() => {
    if (!/^[\p{L}\p{N} _-]{1,24}$/u.test(name.value.trim())) return error()
    net.send({ type:'create', name:name.value.trim(), track:track.value as Course, private:hidden.checked })
  },'createRoom')
  const ranking = section(controls,'rank')
  const period = select(ranking,'rank',['weekly','monthly','all'])
  const route = select(ranking,'choose',['allTracks'],true)
  button(ranking,'rank',() => net.send({ type:'rank', period:period.value as Period,
    track:route.selectedIndex ? route.value as Course : '' }))
  const rows = add(ranking,'ol')
  add(panel,'p','info')
  const privacy = add(panel,'a','privacy')
  privacy.target = '_blank'
  privacy.rel = 'noopener noreferrer'
  const net = new NetworkClient(notify)
  function error() { status.textContent = label('invalid') }
  function valid(user: string, pass: string) {
    if (/^[A-Za-z0-9_]{3,18}$/.test(user) && !/^guest_/i.test(user) && pass.length >= 10) return true
    error()
    return false
  }
  function connect() {
    status.textContent = label('wait')
    controls.hidden = retry.hidden = true
    net.connect()
  }
  function clear() {
    player.hidden = true
    login.hidden = false
    secret.textContent = current.value = replacement.value = code.value = password.value = invite.value = ''
    rows.replaceChildren()
    deletion.open = false
  }
  function notify(m: ServerMessage) {
    if (m.type === 'ready') {
      controls.hidden = false
      retry.hidden = true
      status.textContent = label('ready')
      clear()
    } else if (m.type === 'identity') {
      login.hidden = true
      player.hidden = false
      deletion.hidden = m.guest
      identity.textContent = m.nick
      secret.textContent = m.recovery ? label('saved') + ' · ' + m.recovery : ''
      status.textContent = label('ready')
      refresh()
    } else if (m.type === 'rooms') {
      roomList.replaceChildren()
      if (!m.rooms.length) roomList.textContent = label('noRooms')
      for (const r of m.rooms) {
        const el = add(roomList,'button')
        el.textContent = (r.kind === 'public' ? label('public') : r.name) + ' · ' + r.track + ' · ' + r.count + '/' + r.capacity
        el.disabled = r.count >= r.capacity
        el.onclick = () => net.send({ type:'join', room:r.id })
      }
      prev.disabled = next.disabled = false
      prev.hidden = !page
      next.hidden = !m.more
    } else if (m.type === 'rank') {
      rows.replaceChildren()
      if (!m.rows.length) rows.textContent = label('noRows')
      for (const r of m.rows) add(rows,'li').textContent = r.nick + ' · ' + r.points
    } else if (m.type === 'deleted' || m.type === 'logout') {
      clear()
      status.textContent = label(m.type === 'deleted' ? 'deleted' : 'ready')
    } else if (m.type === 'joined') {
      if (document.hidden || !panel.open || machine.current !== 'MENU') return net.leave()
      badge.textContent = m.code ?? m.room.name
      badge.hidden = false
      panel.close()
      choose(m.room.track)
      machine.restart()
    } else if (m.type === 'error') {
      if (!net.connected) {
        clear()
        controls.hidden = true
        retry.hidden = false
      }
      status.textContent = label(m.reason)
      if (!net.room && !badge.hidden) {
        machine.transition('MENU')
        if (!document.hidden && !panel.open) panel.showModal()
      }
    }
  }
  function translate() {
    privacy.href = '/privacy.html?' + document.documentElement.lang
    for (const [el,key] of words) {
      if (el instanceof HTMLInputElement) el.placeholder = label(key)
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.setAttribute('aria-label',label(key))
      else el.textContent = label(key)
    }
  }
  function sync() {
    open.hidden = machine.current !== 'MENU'
    if (machine.current === 'MENU') {
      net.leave()
      badge.hidden = true
    }
    if (machine.current === 'LOADING') net.start()
  }
  function sleep() {
    if (net.room) {
      net.leave(true)
      machine.transition('MENU')
    }
  }
  panel.addEventListener('close', () => {
    secret.textContent = password.value = current.value = replacement.value = code.value = invite.value = ''
  }, { signal })
  document.addEventListener('visibilitychange', () => { if (document.hidden) sleep() }, { signal })
  document.addEventListener('freeze', sleep, { signal })
  window.addEventListener('pagehide', sleep, { signal })
  window.addEventListener('offline', () => net.disconnect(), { signal })
  document.addEventListener('translated', translate, { signal })
  signal.addEventListener('abort', () => { net.dispose(); open.remove(); panel.remove(); badge.remove() }, { once:true })
  translate()
  return { net, sync }
}
