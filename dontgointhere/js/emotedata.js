// Who you can be, and what they can do. Shared by the bodies, the moves, the tunes, the wheel and the net.
export const CHARACTERS = ['casey', 'tendha', 'lala'];
export const EMOTES = [   // order = network index + 1, never reorder. beats = one pose loop, loops = pose loops in one tune, space = free radius in m
  { id: 'watch',  who: 'tendha', name: 'Time of Death',            bpm: 112, beats: 16, bar: 4, loops: 2, space: 0.7 },   //  8.571 s, tune 17.143 s
  { id: 'statue', who: 'tendha', name: "Founder's Statue",         bpm: 96,  beats: 16, bar: 4, loops: 2, space: 0.7 },   // 10.000 s, tune 20.000 s
  { id: 'throne', who: 'tendha', name: 'Head of Department',       bpm: 104, beats: 16, bar: 4, loops: 2, space: 0.9 },   //  9.231 s, tune 18.462 s
  { id: 'sharp',  who: 'tendha', name: 'Pressed and Dressed',      bpm: 140, beats: 16, bar: 4, loops: 3, space: 0.6 },   //  6.857 s, tune 20.571 s
  { id: 'drip',   who: 'tendha', name: 'Last Waltz, Bed Twelve',   bpm: 132, beats: 24, bar: 3, loops: 2, space: 1.1 },   // 10.909 s, tune 21.818 s
  { id: 'surf',   who: 'lala',   name: 'Crash Cart Surf',          bpm: 160, beats: 24, bar: 4, loops: 2, space: 1.2 },   //  9.000 s, tune 18.000 s
  { id: 'boxing', who: 'lala',   name: 'Three Rounds, No Visitors', bpm: 172, beats: 32, bar: 4, loops: 2, space: 0.9 },  // 11.163 s, tune 22.326 s
  { id: 'quiet',  who: 'lala',   name: 'Do Not Wake Bay C',        bpm: 84,  beats: 16, bar: 4, loops: 2, space: 0.6 },   // 11.429 s, tune 22.857 s
  { id: 'flip',   who: 'lala',   name: 'Discharged!',              bpm: 184, beats: 24, bar: 4, loops: 2, space: 1.1 },   //  7.826 s, tune 15.652 s
  { id: 'shadow', who: 'lala',   name: 'Second Shadow',            bpm: 130, beats: 16, bar: 4, loops: 3, space: 0.9 },   //  7.385 s, tune 22.154 s
];
export const emoteById = (id) => EMOTES.find((e) => e.id === id) || null;
export const emotesOf = (who) => EMOTES.filter((e) => e.who === who);
export const loopSeconds = (e) => e.beats * 60 / e.bpm;
export const tuneSeconds = (e) => e.loops * loopSeconds(e);
