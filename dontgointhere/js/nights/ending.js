// nights/ending.js — placeholder (the real ending replaces this file). Shows a card and returns to the title.
// run(ctx, { id: 'bed9' | 'early', variant, night }) is called by ctx.ending(id, opts) and after Night 5.
import { events } from '../core.js';

export async function run(ctx, info = {}) {
  ctx.fade(1, 0.8);
  await ctx.sleep(1);
  await ctx.card('TO BE CONTINUED', { small: info.id === 'early' ? 'You went in there.' : '', seconds: 3.5, style: 'quiet' });
  events.emit('ui', { action: 'title' });
  await ctx.sleep(1e9);
}
