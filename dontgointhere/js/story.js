// story.js — placeholder night director (replaced by the real one).
import { G } from './core.js';

export function initStory() {
  const story = {
    clock: { h: 20, m: 47 },
    dread: 0,
    start(night = 1) { G.night = night; G.player?.teleport?.('spawn'); },
    stop() {},
    restartNight() { story.start(G.night); },
    update() {},
    skipTo() { return false; },
    debugState() { return { clock: '20:47', objective: null }; },
  };
  G.story = story;
  return story;
}
