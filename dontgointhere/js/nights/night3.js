// nights/night3.js — placeholder (the real night replaces this file). Shows a card and returns to the title.
import { events } from '../core.js';

export async function run(ctx) {
  await ctx.cardDone;
  ctx.fade(1, 0);
  await ctx.card('TO BE CONTINUED', { small: 'Night 3 is not on the rota yet.', seconds: 3.5, style: 'quiet' });
  events.emit('ui', { action: 'title' });
  await ctx.sleep(1e9);       // the title screen stops the night
}
