// wheel.js — the emote wheel comes after the title: this fetches wheelui.js (what it is and does) and css/wheel.css in the
// quiet of the menu. Until they are here G.wheel is a stand-in that does nothing and disturbs nobody.

import { G } from './core.js';
import { placesOf } from './emotedata.js';

export function initWheel() {
  let job = null, tries = 0, next = 0;
  const css = () => new Promise((res, rej) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = 'css/wheel.css'; l.onload = res; l.onerror = () => { l.remove(); rej(new Error('css/wheel.css')); };
    document.head.appendChild(l);
  });
  /** → Promise. A file that did not come is asked for again at the next wish, or after a while. */
  const load = () => job || (job = Promise.all([import('./wheelui.js' + (tries ? '?' + tries : '')), css()]).then(([m]) => { m.initWheel(); },
    (err) => { job = null; tries++; next = performance.now() + 20000; console.warn('[wheel]', err); }));
  const no = () => false, wish = () => { load(); };
  G.wheel = {
    isOpen: false, board: false, selected: -1, wait: load,
    open: () => { load(); return false; }, close: no, update: () => { if (!job && window.__booted && performance.now() > next) load(); }, digit: wish, tap: wish, step: wish, flick: no,
    places: () => { const ch = G.who ? G.who.current() : 'casey'; return placesOf(ch, (G.settings.emotePlaces || {})[ch]); }, put: no, ownAgain: no, stripTop: () => 0, quietFor: no, mayHaunt: () => true,
  };
  return G.wheel;
}
