import { listFavorites, removeFavorite } from '../store/favorites';
import { h, icon, iconButton } from './dom';
import { songHref } from './routes';

export async function favoritesView(root: HTMLElement): Promise<void> {
  root.append(h('header', { class: 'topbar' }, h('h1', {}, 'Favorites')));
  const favs = await listFavorites();
  if (!favs.length) {
    root.append(h('p', { class: 'empty' }, 'Tap ☆ on a song to save it here. Saved songs open without internet.'));
    return;
  }
  const list = h('ul', { class: 'results' });
  for (const f of favs) {
    const li = h(
      'li',
      { class: 'result row' },
      h(
        'a',
        { href: songHref(f.url), class: 'result-main' },
        h('div', { class: 'result-title' }, f.title),
        h('div', { class: 'result-sub' }, f.artist + (f.transpose ? ` · transposed ${f.transpose > 0 ? '+' : ''}${f.transpose}` : '')),
      ),
      iconButton(icon.trash, `Remove ${f.title}`, async () => {
        await removeFavorite(f.url);
        li.remove();
      }),
    );
    list.append(li);
  }
  root.append(list);
}
