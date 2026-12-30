import { afterEach, expect, it, vi } from 'vitest'
import { CONFIG, parseReply, type ServerMessage } from '@night-slide/shared'
import { DisposalBag } from '../client/src/core/Lifecycle'
import { NetworkClient } from '../client/src/net/NetworkClient'
import { Effects } from '../client/src/render/Effects'
import { createVehicleState } from '../client/src/sim/vehicle'
import { SpatialHash } from '../client/src/world/SpatialHash'

afterEach(() => vi.unstubAllGlobals())

it('borrows point buckets and keeps range results independent', () => {
  const hash = new SpatialHash<number>(8)
  hash.insert(1,-8,-8,8,8)
  hash.insert(2,0,0,1,1)
  expect(hash.at(0,0)).toBe(hash.at(7.99,0))
  expect(hash.at(-.01,0)).toEqual([1])
  expect(hash.at(0,0)).toEqual([1,2])
  expect(hash.at(80,0)).toBe(hash.at(900,0))
  hash.query(-8,-8,8,8).clear()
  expect(hash.query(-8,-8,8,8)).toEqual(new Set([1,2]))
})

it('omits empty trails and retires expired sparks and smoke without clearing live marks', () => {
  const bag = new DisposalBag()
  const fx = new Effects(bag)
  const visible = () => fx.group.children.map(o => o.visible)
  expect(visible()).toEqual([false,false,false,false,false])
  const s = { ...createVehicleState(), vx:11, vy:4 }
  fx.update(s,.05,0,0,1,500)
  s.x++
  fx.impact({ nx:1,nz:0,depth:.1,px:0,pz:0 },0,12)
  fx.update(s,.05,0,0,1,500)
  expect(visible()).toEqual([true,true,true,true,false])
  s.vy = 0
  fx.update(s,.5,0,0,1,500)
  expect(visible()).toEqual([true,true,true,false,false])
  fx.update(s,1,0,0,1,500)
  expect(visible()).toEqual([true,true,false,false,false])
  fx.reset(true)
  expect(visible().some(Boolean)).toBe(false)
  bag.dispose()
})

it('validates reply bounds before creating cars, label rows or HUD values', () => {
  const car = { id:'a1',nick:'Pilot',tick:1,epoch:1,x:0,y:0,z:0,psi:0,speed:30,model:0,paint:0 }
  const msg: ServerMessage = { type:'car', car }
  expect(parseReply(JSON.stringify(msg))).toEqual(msg)
  for (const value of [null, {}, { type:'rank',rows:null }, { type:'car',car:{ ...car,model:3 } },
    { type:'rooms', rooms:[{}], more:false }, { type:'error', reason:'other' }]) {
    expect(parseReply(JSON.stringify(value))).toBeUndefined()
  }
  const text = JSON.stringify({ type:'error',reason:'invalid',detail:'ą'.repeat(CONFIG.maxMessage / 2) })
  expect(parseReply(text)).toBeUndefined()
})

it('allows solo play when the connection is unavailable or creation is blocked', () => {
  vi.stubGlobal('location', { protocol:'https:', host:'localhost' })
  vi.stubGlobal('navigator', { onLine:false })
  const create = vi.fn(function () { throw Error('Unavailable') })
  vi.stubGlobal('WebSocket', create)
  const notify = vi.fn()
  const net = new NetworkClient(notify)
  net.connect()
  expect(create).not.toHaveBeenCalled()
  vi.stubGlobal('navigator', { onLine:true })
  net.connect()
  expect(notify).toHaveBeenCalledTimes(2)
  expect(notify).toHaveBeenLastCalledWith({ type:'error', reason:'offline' })
  expect(net.connected).toBe(false)
  expect(net.room).toBeUndefined()
  net.dispose()
})
