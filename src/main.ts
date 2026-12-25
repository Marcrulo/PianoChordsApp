import { App } from '@capacitor/app';
import { isNative } from './net/http';
import { clear, closeTopOverlay, h, icon } from './ui/dom';
import { favoritesView } from './ui/favoritesView';
import { keepScreenOn } from './ui/screen';
import { searchView } from './ui/searchView';
import { songView } from './ui/songView';

const app = document.getElementById('app')!;
const view = h('main', { class: 'view' });
const tab = (href: string, svg: string, label: string) => {
  const a = h('a', { href, class: 'tab' });
  a.innerHTML = svg;
  a.append(h('span', {}, label));
  return a;
};
const tabs = h('nav', { class: 'tabs' }, tab('#/search', icon.search, 'Search'), tab('#/favorites', icon.heart, 'Favorites'));
app.append(view, tabs);

let renderId = 0;

async function route(): Promise<void> {
  const id = ++renderId;
  while (closeTopOverlay());
  const hash = location.hash || '#/search';
  const [path, query] = hash.slice(1).split('?');
  const params = new URLSearchParams(query ?? '');
  const fresh = h('div', { class: 'page' });
  clear(view);
  view.className = 'view';
  view.append(fresh);
  tabs.hidden = path === '/song';
  void keepScreenOn(path === '/song');
  tabs.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + path));
  window.scrollTo(0, 0);

  if (path === '/song' && params.get('u')) await songView(fresh, params.get('u')!);
  else if (path === '/favorites') await favoritesView(fresh);
  else searchView(fresh);
  if (id !== renderId) return;
}

window.addEventListener('hashchange', () => void route());
void route();

if (isNative()) {
  void App.addListener('backButton', ({ canGoBack }) => {
    if (closeTopOverlay()) return;
    if (location.hash.startsWith('#/song') && canGoBack) history.back();
    else if (location.hash.startsWith('#/favorites')) location.hash = '#/search';
    else void App.exitApp();
  });
}
