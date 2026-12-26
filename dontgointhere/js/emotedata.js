// Who you can be, and what they can do. Shared by the bodies, the moves, the tunes, the wheel and the net.
export const CHARACTERS = ['casey', 'tendha', 'lala', 'angelina'];
// `go`: this one goes along when its dancer walks, instead of ending with the first step. speed: how fast, as a share of the normal walk (the night's own
// limits come on top); turn: how quickly the body comes round to the way it goes, 1/s; spin: never faster than that, rad/s (7); lean: how much it leans into a
// curve (1); far: how much further off the camera follows, m, over: how much higher. How it moves then is `go` of the move (emotemoves.js, head of that part).
// Everybody can do every emote; `who` only says whose own it is (her or his first five places).
export const EMOTES = [   // order = network index + 1, never reorder. beats = one pose loop, loops = pose loops in one tune, space = free radius in m
  { id: 'watch',  who: 'tendha', name: 'Time of Death',            bpm: 112, beats: 16, bar: 4, loops: 2, space: 0.7 },   //  8.571 s, tune 17.143 s
  { id: 'statue', who: 'tendha', name: "Founder's Statue",         bpm: 96,  beats: 16, bar: 4, loops: 2, space: 0.7 },   // 10.000 s, tune 20.000 s
  { id: 'throne', who: 'tendha', name: 'Head of Department',       bpm: 104, beats: 16, bar: 4, loops: 2, space: 0.9 },   //  9.231 s, tune 18.462 s
  { id: 'sharp',  who: 'tendha', name: 'Pressed and Dressed',      bpm: 140, beats: 16, bar: 4, loops: 3, space: 0.6 },   //  6.857 s, tune 20.571 s
  { id: 'drip',   who: 'tendha', name: 'Last Waltz, Bed Twelve',   bpm: 132, beats: 24, bar: 3, loops: 2, space: 1.1, go: { speed: 0.58, turn: 4.5, spin: 3.5, lean: 0.35, far: 0.3 } },   // 10.909 s, tune 21.818 s
  { id: 'surf',   who: 'lala',   name: 'Crash Cart Surf',          bpm: 160, beats: 24, bar: 4, loops: 2, space: 1.2, go: { speed: 1.08, turn: 4, spin: 3, lean: 0, far: 0.45, over: 0.1 } },   //  9.000 s, tune 18.000 s
  { id: 'boxing', who: 'lala',   name: 'Three Rounds, No Visitors', bpm: 172, beats: 32, bar: 4, loops: 2, space: 0.9 },  // 11.163 s, tune 22.326 s
  { id: 'quiet',  who: 'lala',   name: 'Do Not Wake Bay C',        bpm: 84,  beats: 16, bar: 4, loops: 2, space: 0.6, go: { speed: 0.50, turn: 6 } },   // 11.429 s, tune 22.857 s
  { id: 'flip',   who: 'lala',   name: 'Discharged!',              bpm: 184, beats: 24, bar: 4, loops: 2, space: 1.1 },   //  7.826 s, tune 15.652 s
  { id: 'shadow', who: 'lala',   name: 'Second Shadow',            bpm: 130, beats: 16, bar: 4, loops: 3, space: 0.9 },   //  7.385 s, tune 22.154 s
  { id: 'roundup', who: 'casey', name: 'Ward Round-Up',            bpm: 136, beats: 24, bar: 4, loops: 2, space: 1.0, go: { speed: 1.08, turn: 8 } },   // 10.588 s, tune 21.176 s
  { id: 'reflex',  who: 'casey', name: 'Knee-Jerk Reaction',       bpm: 144, beats: 24, bar: 4, loops: 2, space: 0.9 },   // 10.000 s, tune 20.000 s
  { id: 'sitcom',  who: 'casey', name: 'Live Studio Patients',     bpm: 116, beats: 16, bar: 4, loops: 2, space: 0.8 },   //  8.276 s, tune 16.552 s
  { id: 'consult', who: 'casey', name: "Consultant's Rounds",      bpm: 84,  beats: 16, bar: 4, loops: 2, space: 0.7, go: { speed: 0.84, turn: 7 } },   // 11.429 s, tune 22.857 s
  { id: 'visit',   who: 'casey', name: 'Visiting Hours',           bpm: 112, beats: 32, bar: 4, loops: 1, space: 0.9 },   // 17.143 s, tune 17.143 s
  { id: 'bless',   who: 'angelina', name: 'Bless Your Heart',    bpm: 100, beats: 16, bar: 4, loops: 2, space: 0.8 },   //  9.600 s, tune 19.200 s
  { id: 'bedside', who: 'angelina', name: 'Bedside Manner',      bpm: 96,  beats: 16, bar: 4, loops: 2, space: 0.8 },   // 10.000 s, tune 20.000 s
  { id: 'halo',    who: 'angelina', name: 'Halo, Slightly Used', bpm: 104, beats: 16, bar: 4, loops: 2, space: 0.6, go: { speed: 0.52, turn: 5.5 } },   //  9.231 s, tune 18.462 s
  { id: 'sugar',   who: 'angelina', name: 'Sugar, No Spice',     bpm: 128, beats: 24, bar: 4, loops: 2, space: 0.9 },   // 11.250 s, tune 22.500 s
  { id: 'getwell', who: 'angelina', name: 'Get Well Soon',       bpm: 88,  beats: 16, bar: 4, loops: 2, space: 0.8 },   // 10.909 s, tune 21.818 s
];
export const emoteById = (id) => EMOTES.find((e) => e.id === id) || null;
export const emotesOf = (who) => EMOTES.filter((e) => e.who === who);
export const ownOf = emotesOf;
/** Does it go along when you walk? */
export const goes = (id) => { const e = emoteById(id); return !!(e && e.go); };
export const loopSeconds = (e) => e.beats * 60 / e.bpm;
export const tuneSeconds = (e) => e.loops * loopSeconds(e);
export const emoteIndex = (id) => EMOTES.findIndex((e) => e.id === id) + 1;                   // the number on the net
const SECOND = { casey: ['statue', 'flip', 'boxing', 'throne', 'shadow'] };
export const defaultPlaces = (ch) => [...ownOf(ch).map((e) => e.id), ...(SECOND[ch] || ownOf('casey').map((e) => e.id))];
/** Ten different ids that exist: what is saved, holes filled from the default. */
export function placesOf(ch, saved) {
  const def = defaultPlaces(ch), out = Array(10).fill(null), used = new Set();
  if (Array.isArray(saved)) saved.slice(0, 10).forEach((id, i) => { if (emoteById(id) && !used.has(id)) { out[i] = id; used.add(id); } });
  const rest = [...def, ...EMOTES.map((e) => e.id)].filter((id) => !used.has(id));
  for (let i = 0; i < 10; i++) if (!out[i]) { const k = rest.includes(def[i]) ? rest.indexOf(def[i]) : 0; out[i] = rest.splice(k, 1)[0]; for (let j = rest.length; j--;) if (rest[j] === out[i]) rest.splice(j, 1); }
  return out;
}
