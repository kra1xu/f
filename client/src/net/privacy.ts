import './privacy.css'
import { label } from './labels'
import { t } from '../ui/dictionary'

const button = document.querySelector('button')!
function show(language: 'pl' | 'en') {
  document.documentElement.lang = language
  document.title = t('brand') + ' · ' + label('privacy')
  button.textContent = t('switchTo')
  button.setAttribute('aria-label', t('language'))
  document.querySelector('h1')!.textContent = label('privacy')
  document.querySelector('a')!.textContent = t('menu')
  for (const id of ['local','data','account'] as const) {
    document.getElementById(id)!.textContent = label(id)
  }
}
show(location.search === '?en' ? 'en' : 'pl')
button.addEventListener('click', () => show(document.documentElement.lang === 'en' ? 'pl' : 'en'))
