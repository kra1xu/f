import { bindLobby } from './net/lobby'
import { translate, t } from './ui/dictionary'
import { bindNavigation } from './ui/navigation'
import { bindHud } from './ui/hud'
import './ui/view.css'
import './ui/driving.css'
import './ui/track.css'
import './ui/garage.css'
import './ui/score.css'
import { readSettings } from './audio/settings'
import { SaveStore } from './game/SaveStore'
import { GameSession } from './game/GameSession'
import { bindProfile } from './ui/profile'
import { AudioEngine } from './audio/AudioEngine'
import { bindAudio } from './audio/controls'
import { bindGarage } from './ui/garage'
import { InputManager } from './input/InputManager'
import { createVehicleState, stepVehicle } from './sim/vehicle'
import { DEFAULT_TUNING } from './sim/tuning'
import { EventBus } from '@night-slide/shared'
import { GameLoop } from './core/GameLoop'
import { DisposalBag } from './core/Lifecycle'
import { StateMachine } from './core/StateMachine'
import { bindCamera } from './input/camera'
import { WorldView } from './render/WorldView'
import { bindDisplay } from './ui/display'
import { bindSession } from './ui/session'
import { TrackWorld } from './world/TrackWorld'
import { TrackRun } from './world/TrackRun'
import { createTracks } from './world/tracks'
import { bindTracks } from './ui/tracks'

function mount(bag: DisposalBag, machine: StateMachine, events: EventBus) {
  const canvas = document.querySelector('#view')
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Missing world canvas')
  const tracks = createTracks()
  let world = new TrackWorld(tracks[0]!)
  let run = new TrackRun(world, events)
  const view = bag.own(new WorldView(canvas, world))
  const { signal } = bag
  const save = new SaveStore(() => window.localStorage, readSettings())
  const game = bag.own(new GameSession(events, save))
  const sound = bag.own(new AudioEngine(events, save.data.settings))
  bindAudio(sound, events, signal)
  let throttle = 0
  const display = bindDisplay(world.sample(0, 0).surface, signal)
  const garage = bindGarage(view, machine, signal, save, events)
  const canMove = () => machine.current === 'MENU' || machine.current === 'GARAGE'
  const reset = () => {
    if (!canMove()) return
    if (machine.current === 'GARAGE') view.setMode('garage')
    else view.reset()
    display.showHeading(0)
  }
  const navigation = bindTracks(tracks, signal, data => {
    world = new TrackWorld(data)
    view.setTrack(world)
    display.showHeading(0)
  })
  display.onReset(reset)
  display.onBrightness(value => view.setGrid(value))
  bindCamera(canvas, {
    orbit: (dx, dy) => {
      if (canMove()) display.showHeading(view.orbit(dx, dy))
    },
    zoom: factor => { if (canMove()) view.zoom(factor) },
    reset,
  }, signal, canMove)

  const lobby = bindLobby(machine, navigation.choose, signal)
  const net = lobby.net
  const menus = bindNavigation(machine, signal)
  const hud = bindHud(events, signal)
  const tuning = { ...DEFAULT_TUNING }
  const assist = document.querySelector<HTMLInputElement>('#assist')!
  const language = document.getElementById('language')!
  function applyPreferences() {
    const settings = save.data.settings
    assist.checked = settings.assist ?? true
    tuning.counterSteerAssist = assist.checked ? DEFAULT_TUNING.counterSteerAssist : 0
    translate(settings.language ?? 'pl')
    document.dispatchEvent(new Event('translated'))
  }
  bag.own(events.on('settings:changed', ({ key, value }) => {
    if (key.startsWith('audio.')) save.configure(sound.levels)
    else save.configure({ [key]: value })
    if (key === 'language' || key === 'assist') {
      applyPreferences()
      session.render()
      profile.render()
    }
  }))
  bag.own(events.on('ui:click', ({ action }) => {
    if (action === 'confirm-reset' && machine.current === 'MENU' && save.reset()) location.reload()
  }))
  language.addEventListener('click', () => events.emit('settings:changed', {
    key: 'language', value: document.documentElement.lang === 'pl' ? 'en' : 'pl',
  }), { signal })
  assist.addEventListener('change', () => events.emit('settings:changed', {
    key: 'assist', value: assist.checked,
  }), { signal })
  const profile = bindProfile(game, save, machine, () => world.data.name, signal, events, net)
  applyPreferences()
  const inputs = new InputManager()
  const footer = document.querySelector('footer')
  const drive = document.getElementById('drive')
  const touch = document.getElementById('touch')
  if (!footer || !drive || !touch) throw new Error('Missing controls')
  const inSession = () => ['COUNTDOWN', 'DRIVING', 'PAUSED'].includes(machine.current)
  inputs.bind(touch, signal, inSession)
  let car = createVehicleState()
  const previous = createVehicleState()
  const cameras = ['chase', 'hood', 'high'] as const
  let camera = 0
  const session = bindSession(machine, () => machine.restart(), signal,
    () => game.mode === 'scoreAttack' ? game.remaining : undefined)
  bag.own(events.on('vehicle:reset', () => {
    throttle = 0
    Object.assign(previous, car)
    view.snap(car)
  }))
  bag.own(events.on('vehicle:collision', e => view.impact(e.contact, e.impactSpeed)))
  const error = document.getElementById('error')
  canvas.addEventListener('webglcontextlost', () => {
    if (machine.acceptsInput || machine.current === 'COUNTDOWN') machine.togglePause()
    if (error) {
      document.getElementById('message')!.textContent = t('interrupted')
      error.hidden = false
    }
    document.getElementById('session')?.setAttribute('inert', '')
  }, { signal })
  canvas.addEventListener('webglcontextrestored', () => {
    if (error) error.hidden = true
    document.getElementById('session')?.removeAttribute('inert')
  }, { signal })
  let elapsed = 0
  const loop = bag.own(new GameLoop({
    poll() {
      if (view.contextLost) return
      const paused = machine.current === 'PAUSED'
      net.poll()
      menus.poll()
      if (paused || !inSession()) return
      inputs.poll()
      if (inputs.takePause() && inputs.activeDevice !== 'gamepad') machine.togglePause()
    },
    fixedUpdate(dt) {
      let finished = false
      if (machine.acceptsInput) {
        const input = inputs.sample(dt)
        if (inputs.takeCamera()) {
          camera = (camera + 1) % cameras.length
          view.setMode(cameras[camera]!, false)
        }
        Object.assign(previous, car)
        stepVehicle(car, input, world, tuning, dt, (contact, impactSpeed) => {
          events.emit('vehicle:collision', { contact, impactSpeed })
        })
        run.update(previous, car, input, dt, game.score?.banked)
        if (game.restartRequested) {
          machine.restart()
          return
        }
        const { model, paint, assist } = save.data.settings
        net.step(input, car, model, paint, assist ?? true)
        finished = game.fixedUpdate(previous, car)
        throttle = input.reset ? 0 : input.throttle
      }
      machine.fixedUpdate()
      if (finished) machine.transition('RESULTS')
    },
    update(dt, alpha) {
      elapsed += dt
      if (elapsed >= 1 / 15) {
        elapsed %= 1 / 15
        session.render()
        profile.render()
        if (machine.acceptsInput) {
          navigation.update(run, car)
          hud.update(run, car)
        }
      }
      if (!machine.acceptsInput) {
        if (machine.current === 'RESULTS' || view.snow) view.animate(dt)
        return
      }
      const velocity = Math.hypot(previous.vx + (car.vx - previous.vx) * alpha,
        previous.vy + (car.vy - previous.vy) * alpha)
      sound.update(car, throttle, world.sample(car.x, car.z).surface)
      view.fovBoost((velocity - 7) / 45)
      if (net.room) view.remote.update(net.cars.sample(performance.now()))
      view.frame(previous, car, alpha, dt, run.nextGate, game.ghostPose(alpha))
    },
  }))
  bag.own(events.on('state:changed', ({ current }) => {
    inputs.clear()
    throttle = 0
    footer.hidden = current !== 'MENU'
    drive.hidden = current !== 'DRIVING'
    lobby.sync()
    if (current === 'MENU' || current === 'LOADING') view.remote.update([])
    if (current === 'MENU' || current === 'ERROR') view.ghost.load(undefined)
    if (current === 'RESULTS') view.ghost.update(undefined)
    garage.sync()
    if (current === 'GARAGE') view.setMode('garage')
    if (current === 'RESULTS') view.setMode('results')
    if (current === 'MENU') view.reset()
    if (current === 'LOADING') {
      car = createVehicleState()
      run = new TrackRun(world, events)
      run.respawn(car)
      if (net.room) game.start(world, 'freeDrive', 'multiplayer')
      else game.start(world, save.data.settings.mode)
      view.ghost.load(game.ghostModel)
      camera = 0
      loop.restart()
      view.snap(car, true)
      view.setMode('chase', false)
      view.frame(car, car, 0, 0, 0, game.ghostPose(0))
      display.showHeading(0)
    }
    loop.setPaused(current === 'PAUSED' || current === 'ERROR')
    session.sync()
    menus.sync()
    profile.render()
  }))
  machine.transition('MENU')
  loop.start()
  const dispose = () => bag.dispose()
  window.addEventListener('pagehide', event => {
    if (!event.persisted) dispose()
  }, { signal })
  import.meta.hot?.dispose(dispose)
}

function boot() {
  translate(new SaveStore(() => localStorage).data.settings.language ?? 'pl')
  document.getElementById('retry')!.onclick = () => location.reload()
  const bag = new DisposalBag()
  const events = new EventBus()
  const machine = new StateMachine(events)
  try {
    mount(bag, machine, events)
  } catch {
    bag.dispose()
    machine.transition('ERROR')
    document.body.dataset.state = machine.current
    const status = document.getElementById('error')
    if (status) {
      status.hidden = false
      document.getElementById('message')!.textContent = t('error')
      document.getElementById('retry')!.focus()
    }
  }
}

boot()

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
}
