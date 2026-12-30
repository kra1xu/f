const words = Object.freeze({
  ghost:['Duch','Ghost'], ghostSaved:['Zapisano ducha','Ghost saved'],
  ghostTemporary:['Duch tylko w tej sesji','Ghost available this session only'],
  ghostLimit:['Przekroczono limit ducha','Ghost recording limit reached'],
  switchTo:['EN','PL'], north:['N','N'],
  brand: ['NIGHT SLIDE','NIGHT SLIDE'], view:['Podgląd trasy','Track preview'],
  garage:['Garaż','Garage'], solo:['Start','Start'], pause:['Pauza','Pause'], resume:['Wznów','Resume'],
  restart:['Od nowa','Restart'], finish:['Zakończ','End run'], menu:['Menu','Menu'], results:['Wyniki','Results'],
  go:['START','GO'], paused:['Pauza','Paused'], settings:['Ustawienia','Settings'], close:['Zamknij','Close'],
  mode:['Tryb','Mode'], freeDrive:['Jazda wolna','Free drive'], scoreAttack:['Atak punktowy','Score attack'],
  timeTrial:['Próba czasowa','Time trial'], time:['Pora dnia','Time of day'], day:['Dzień','Day'],
  dawn:['Świt','Dawn'], dusk:['Zmierzch','Dusk'], night:['Noc','Night'], quality:['Jakość','Quality'],
  auto:['Auto','Auto'], high:['Wysoka','High'], medium:['Średnia','Medium'], low:['Niska','Low'],
  snow:['Śnieg','Snow'], asphalt:['Asfalt','Asphalt'], grass:['Trawa','Grass'], wet:['Mokro','Wet'],
  falling:['Opady śniegu','Falling snow'], reduce:['Ogranicz ruch i drgania','Reduce motion and shake'],
  assist:['Wspomaganie kontry','Counter-steer assist'], brightness:['Jasność linii','Line brightness'],
  compass:['Kompas','Compass'], hints:['Wskazówki','Hints'], audio:['Głośność','Volume'],
  master:['Główna','Master'], engine:['Silnik','Engine'], tyre:['Opony','Tyres'], ui:['Interfejs','Interface'],
  mute:['Wycisz (M)','Mute (M)'], unmute:['Włącz dźwięk (M)','Unmute (M)'],
  full:['Pełny ekran','Fullscreen'], exit:['Opuść pełny ekran','Exit fullscreen'], unavailable:['Brak pełnego ekranu','Fullscreen unavailable'],
  resetData:['Wyczyść zapis','Reset saved data'], erase:['Usunąć punkty, rekordy, duchy, tytuły i ustawienia, również z nieczytelnego zapisu?','Erase points, records, ghosts, titles and settings, including unreadable data?'],
  cancel:['Anuluj','Cancel'], language:['Język','Language'], help:['Sterowanie','Controls'],
  keys:['WASD lub strzałki · Spacja — ręczny · R — powrót · C — kamera · Esc — pauza · M — dźwięk','WASD or arrows · Space — handbrake · R — reset · C — camera · Esc — pause · M — sound'],
  pad:['Pad: lewy drążek — skręt, RT / LT — gaz i hamulec, A — ręczny, X — kamera, Y — powrót, Start — pauza.','Pad: left stick to steer, RT / LT for gas and brake, A for handbrake, X for camera, Y for reset, Start to pause.'],
  nav:['W czasie jazdy: Tab / krzyżak — przyciski. Menu: ↑ ↓ wybór, ← → zmiana, Enter / A zatwierdza, Esc / B wraca.','While driving: Tab / D-pad for buttons. Menus: ↑ ↓ move, ← → adjust, Enter / A selects, Esc / B goes back.'],
  touch:['Dotyk: przeciągnij lewy drążek i przytrzymaj pedały po prawej.','Touch: drag the left stick and hold the pedals on the right.'],
  controls:['Steruj','Steer'], handbrake:['Ręczny','Handbrake'], brake:['Hamulec','Brake'], gas:['Gaz','Gas'],
  camera:['Kamera','Camera'], reset:['Powrót','Reset'], orbit:['Przeciągnij, aby obrócić','Drag to orbit'],
  zoom:['Kółko — zbliżenie','Scroll to zoom'], center:['Wycentruj','Center view'],
  track:['Trasa','Track'], prev:['Poprzednia trasa','Previous track'], next:['Następna trasa','Next track'],
  gate:['Brama','Gate'], laps:['Okrążenia','Laps'], off:['Poza trasą','Off track'], map:['Mapa','Map'],
  gear:['Bieg','Gear'], angle:['Kąt','Angle'], chain:['Seria','Combo'], best:['Rekord','Best'],
  pts:['pkt','pts'], level:['Poz.','Lv.'], unlimited:['Bez limitu','Unlimited'], lap:['1 okrążenie','1 lap'],
  incomplete:['Nie ukończono','Incomplete'], near:['Blisko!','Near miss!'], earned:['Zapisano','Banked'], lost:['Strata','Lost'],
  rookie:['Debiutant','Rookie'], artist:['Artysta poślizgu','Slide artist'], masterLine:['Mistrz linii','Line master'], legend:['Legenda nocy','Night legend'],
  locked:['Blokada · poz. 1','Locked · Lv. 1'], glacier:['Lodowiec','Glacier'], cherry:['Wiśnia','Cherry'],
  ember:['Żar','Ember'], citrine:['Cytryn','Citrine'], mint:['Mięta','Mint'], pulse:['Puls','Pulse'], iris:['Irys','Iris'], carbon:['Węgiel','Carbon'],
  corrupt:['Nieczytelny zapis','Unreadable save'], newer:['Nowszy zapis','Newer save'], changed:['Zmieniono zapis','Save changed'],
  storage:['Brak pamięci','Storage unavailable'], temporary:['Zmiany tymczasowe','Changes are temporary'],
  interrupted:['Przerwa w wyświetlaniu. Oczekiwanie na WebGL.','Display interrupted. Waiting for WebGL.'],
  error:['Nie udało się uruchomić gry. Sprawdź obsługę WebGL2.','Could not start the game. Check WebGL2 support.'],
  retry:['Spróbuj ponownie','Retry'], speed:['km/h','km/h'], seconds:['s','s'], metres:['m','m'], km:['km','km'],
} as const)

export type Word = keyof typeof words
export function t(key: Word) {
  return words[key][document.documentElement.lang === 'en' ? 1 : 0]
}

export function translate(lang: 'pl' | 'en') {
  document.documentElement.lang = lang
  for (const el of document.querySelectorAll<HTMLElement>('[data-word],[data-label]')) {
    if (el.dataset.word) el.textContent = t(el.dataset.word as Word)
    if (el.dataset.label) {
      el.title = t(el.dataset.label as Word)
      el.setAttribute('aria-label', el.title)
    }
  }
}
