// text.js — every word the player reads or hears in "Dont Go In There" (design spec sections F and G), as data.
// Pure data + a few pure helpers: no imports, no DOM, nothing runs at import time (safe under node).
//
// The script is VERBATIM from the spec: punctuation, straight quotes, em dashes and "Dont" exactly as written.
// Lines longer than 90 characters stay whole here; the HUD splits them into consecutive subtitle cards.
//
// EXPORTS
//   TITLE                      'Dont Go In There'
//   LINES[id]                  { who, text, note, dir?, pad?, underline?, raw?, template? }   ids 'N1-01' ... 'F2-06', 'PA-1' ... 'PA-4'
//                              who:  spec speaker label, upper case ('DANI', 'NEW STARTER', ...)
//                              note: 'phone' | 'pa' | 'thought' | 'pad' | 'distant' | 'muffled' | 'whisper' | null  (how it is delivered)
//                              dir:  the spec's bracketed direction, verbatim ('thought, Bed 8', 'player hidden; at the door, back turned')
//                              pad:  Okoro's pad, one entry per written line (text joins them with ' / ')
//   seq('N1-01', 'N1-04') / seq('N1-01..04')  → ids in script order        line(id) → entry or null
//   SPEAKER_NAMES, SPEAKER_IDS  who → display name / cast id
//   PAD[night]                 pages of Okoro's pad that night: [{ id, lines: [..], underline: [..] }]
//   PA[id], PA_BY_NIGHT, PHONE the announcements and phone calls (which line ids, when)
//   ROOM_NAMES_PA, paHideLine(roomOrSpot, second)     the N5-36 "[Room name], Dad." line
//   TERMINAL                   { clockIn(night, opts) → lines[], clockOut(night) → lines[], ending: lines[], early(night) → lines[],
//                                1..5: clockIn(n), header(night), log(night), sections(night), name, footer }
//                              a line is a string or { text, dim: true }
//   READERS                    badge-reader LCD strings (+ READERS.lcd two-line splits)
//   BOARD[1..5 | 'final']      { header, rows: [{ n, text, wiped, extra, smear, kind }], footer, doodle, lines }
//   boardLines(key, opts)      → line array for the whiteboard prop / textures.makeTextTexture (ghosted wiped rows)
//   boardNote(key)             → { id, title, body, style: 'whiteboard' } for hud.showNote
//   DOCS['DOC-01'..'DOC-19']   { id, title, body, style, text, quotes, where, from?, byNight?, ... }     doc(id, night) resolves night variants
//   FRIDGE_LOG, MORTUARY_CARDS, FOLDER
//   LOOKS, OBJECTIVES (per night, in order), OBJ (named), PROMPTS (named), PROMPT_LIST, SPECIAL, SIGNS,
//   TUTORIAL, TUTORIAL_DESKTOP, CARDS, DAYS, CLIPPING, ENDING_TEXT, CATCH_LINES, EARLY_LINES, MENU, SETTINGS_TEXT

/** The title is always written without the apostrophe. Characters may still say "Don't go in there". */
export const TITLE = 'Dont Go In There';

/* ====================================================================== G1–G6: the script */

export const LINES = {
  // G1. Night 1
  'N1-01': { who: 'DANI', text: "You made it! Told you I'd get you in.", note: null },
  'N1-02': { who: 'CASEY', text: 'Four flights. You said there was a lift.', note: null },
  'N1-03': { who: 'DANI', text: "There is a lift. It's been broken since March. Come here.", note: null },
  'N1-04': { who: 'DANI', text: `Temp badge. Your proper one's "in the system". Tap in, or you don't get paid and I get shouted at.`, note: null },
  'N1-05': { who: 'CASEY', text: "It says I've done ten shifts.", note: null },
  'N1-06': { who: 'DANI', text: 'It says I worked Christmas Day 1999. I was two. Ignore that thing.', note: null },
  'N1-07': { who: 'GIDEON', text: 'Is that Birdie Wren? Look at the height of you.', note: null },
  'N1-08': { who: 'GIDEON', text: 'Three times I took the stabilisers off that bike. Mint?', note: null },
  'N1-09': { who: 'DANI', text: "Dad, don't feed the staff.", note: null },
  'N1-10': { who: 'GIDEON', text: "Thirty-one years on this ward, Danielle. I'll feed who I like.", note: null },
  'N1-11': { who: 'GIDEON', text: 'Sorry about your mum, Birdie. She was a good neighbour.', note: null },
  'N1-12': { who: 'DANI', text: "Right. Five patients, three staff, no admissions till the weekend. Easiest job you'll ever have.", note: null },
  'N1-13': { who: 'DANI', text: "Bed 1, Mr. Pym. Thinks you're a bus driver. Go with it. Bed 2, Edie. Thinks everyone's her daughter. Go with that too.", note: null },
  'N1-14': { who: 'DANI', text: "Bed 4, Mr. Okoro. Stroke. Can't speak, all there. Give him the pad. Bed 6, Aggie Bell. Home Thursday, and she'll tell you so.", note: null },
  'N1-15': { who: 'DANI', text: "Bed 8, we don't know. Pulled out of the canal six weeks ago. No name, no visitors.", note: null },
  'N1-16': { who: 'CASEY', text: 'Somebody must be missing him.', note: null },
  'N1-17': { who: 'DANI', text: "You'd be amazed how many people nobody's missing.", note: null },
  'N1-18': { who: 'DANI', text: "One rule. See the door right at the end, under the light that's on its way out?", note: null },
  'N1-19': { who: 'DANI', text: "Side Room 9. Asbestos in the ceiling. Estates locked it years ago. It's not ours.", note: null },
  'N1-20': { who: 'DANI', text: "Not to tidy, not if you hear something, not if it's open. Don't go in there.", note: null },
  'N1-21': { who: 'DANI', text: 'Admission for later in the week. I like to be organised. Here. Torch. For pupils, and for the dark end.', note: null },
  'N1-22': { who: 'PYM', text: "Evening, driver! You're new. Is this the nine o'clock to the depot?", note: null },
  'N1-23': { who: 'PYM', text: "Big fella with the trolley gave me a mint. I'm saving it.", note: null },
  'N1-24': { who: 'EDIE', text: 'Margaret! You came. Did you bring the dog?', note: null },
  'N1-25': { who: 'OKORO', text: 'THANK YOU', note: 'pad', dir: 'pad', pad: ['THANK YOU'] },
  'N1-26': { who: 'AGGIE', text: 'Seven letters. "Night visitor." Begins with P.', note: null },
  'N1-27': { who: 'CASEY', text: 'Prowler?', note: null },
  'N1-28': { who: 'AGGIE', text: "Hm. You'll do. I'm home Thursday, so don't get attached.", note: null },
  'N1-29': { who: 'CASEY', text: 'No cards. No name. Not even a carrier bag.', note: 'thought', dir: 'thought, Bed 8' },
  'N1-30': { who: 'DANI', text: 'Do the drug fridge for me? Temperature, count the insulin, sign. Bring me the blue tray off the top shelf.', note: null },
  'N1-31': { who: 'DANI', text: 'My badge is playing up. Use yours.', note: null },
  'N1-32': { who: 'DANI', text: "Ta. And this is Mr. Pym's. Black lid's the night sedation. Dad says who needs settling. He's usually right.", note: null },
  'N1-33': { who: 'PYM', text: "Black hat tonight, is it? Fair enough. I'll have it with me mint.", note: null },
  'N1-34': { who: 'DANI', text: "That's Edie's bell. She'll be up. Walk her back, would you? Hold her arm, don't steer.", note: null },
  'N1-35': { who: 'EDIE', text: "There's a do on in the end room. I can hear the wireless.", note: null },
  'N1-36': { who: 'CASEY', text: "That room's shut, Edie.", note: null },
  'N1-37': { who: 'EDIE', text: "Then who's put the wireless on, Margaret?", note: null },
  'N1-37b': { who: 'EDIE', text: "Margaret? Wait for me, love. I've only the one pair of legs.", note: null },   // the escort: she has stopped
  'N1-38': { who: 'DANI', text: "Tea at three. Every night. Non-negotiable. Mum's rule. Sit. I'll shut the door, keeps the heat in.", note: null },
  'N1-39': { who: 'DANI', text: "I brought you a mug from home. It's got a chip. They all have.", note: null },
  'N1-40': { who: 'CASEY', text: 'After Quillhaven nobody would even read my name.', note: null },
  'N1-41': { who: 'DANI', text: `That wasn't your fault and I told HR so. In writing. I filled the whole form in for you. You'd have spelt "phlebotomy" wrong.`, note: null },
  'N1-42': { who: 'DANI', text: "How's my sofa?", note: null },
  'N1-43': { who: 'CASEY', text: 'Better than my car.', note: null },
  'N1-44': { who: 'DANI', text: "Low bar. Post come for you yet? ...Good. Then it's official. You live somewhere.", note: null },
  'N1-45': { who: 'DANI', text: "That's Dad. Linen run. Set your watch by him.", note: null },
  'N1-46': { who: 'DANI', text: 'Do the lights for me? Big switch by the board. Days like it bright.', note: null },
  'N1-47': { who: 'DANI', text: "Leave Mr. Pym's curtains. He's finally gone off.", note: null },
  'N1-48': { who: 'DANI', text: "Go on, go home. Well. Go to mine. Key's under the frog.", note: null },
  'N1-49': { who: 'CASEY', text: 'You not coming?', note: null },
  'N1-50': { who: 'DANI', text: 'I wait for days. Handover. Go and sleep, Birdie.', note: null },

  // G2. Night 2
  'N2-01': { who: 'DANI', text: "You came back! Half of them don't.", note: null },
  'N2-02': { who: 'CASEY', text: 'Marsh G. Side Room 9. Seven minutes past three. Twice.', note: 'thought', dir: 'thought' },
  'N2-03': { who: 'DANI', text: 'Mr. Pym went this morning. Half seven, just after you left. Very peaceful.', note: null },
  'N2-04': { who: 'DANI', text: "Eighty-four, Birdie. It's that kind of ward. Strip the bed for me? Sheets in the red bag.", note: null },
  'N2-05': { who: 'CASEY', text: 'His teeth are still here. And his mint.', note: null },
  'N2-06': { who: 'DANI', text: "Bottom drawer at the station. I'll post them to the family.", note: null },
  'N2-07': { who: 'CASEY', text: 'Did he have family?', note: null },
  'N2-08': { who: 'DANI', text: "...I'll find out.", note: null },
  'N2-09': { who: 'EDIE', text: "Margaret. The bus man's gone to the do. The squeaky man took him.", note: null },
  'N2-10': { who: 'OKORO', text: 'WHERE IS WALTER', note: 'pad', dir: 'pad', pad: ['WHERE IS WALTER'] },
  'N2-11': { who: 'CASEY', text: 'He died, Mr. Okoro. This morning.', note: null },
  'N2-12': { who: 'OKORO', text: 'NO / NIGHT', note: 'pad', dir: 'pad', pad: ['NO', 'NIGHT'], underline: [0], raw: 'NO (underlined) / NIGHT' },
  'N2-13': { who: 'AGGIE', text: 'Four of us. Six letters. "Removes at night."', note: null },
  'N2-14': { who: 'CASEY', text: 'Porter?', note: null },
  'N2-15': { who: 'AGGIE', text: 'I had "burgle". Yours fits better.', note: null },
  'N2-16': { who: 'CASEY', text: 'A mint. For a man on a ventilator.', note: 'thought', dir: 'thought, Bed 8' },
  'N2-17': { who: 'DANI', text: "Badge is still playing up. Yours again. Black lid's for Bed 8 tonight. Leave it on his locker, I'll put it down his tube.", note: null },
  'N2-18': { who: 'DANI', text: "One more job, and it's grim, so I saved it for night two. Mortuary fridges. Dad's job, but his knees hate the cold. Lift key. Press B, sign the log, straight back.", note: null },
  'N2-19': { who: 'CASEY', text: 'Three-oh-seven. She said half past seven.', note: 'thought', dir: 'thought' },
  'N2-20': { who: 'DANI', text: "Fault. That room's wiring is shot. Key back on the hook, Birdie.", note: null },
  'N2-21': { who: 'DANI', text: "Tea at three. Biscuits are in the station, top drawer. Go on, I'll pour.", note: null },
  'N2-22': { who: 'CASEY', text: 'Someone just went into Room 9.', note: null },
  'N2-23': { who: 'DANI', text: "No they didn't. It's locked.", note: null },
  'N2-24': { who: 'CASEY', text: "The red light's on over the door.", note: null },
  'N2-25': { who: 'DANI', text: "Then Dad's kipping in there. He's sixty-three and he does twelve-hour nights. Leave him be.", note: null },
  'N2-26': { who: 'CASEY', text: 'You said asbestos.', note: null },
  'N2-27': { who: 'DANI', text: "I said don't go in there. He's a grown man, he can breathe what he likes.", note: null },
  'N2-28': { who: 'DANI', text: "Please don't put it in the book. They'd pension him off in a heartbeat. He's got nothing else. Drink your tea.", note: null },
  'N2-29': { who: 'DANI', text: "Leave Bed 8. He's settled.", note: null },
  'N2-30': { who: 'DANI', text: "Birdie. If you wanted to pack this in. After a couple of nights. I wouldn't be cross.", note: null },
  'N2-31': { who: 'CASEY', text: "I've been here two days.", note: null },
  'N2-32': { who: 'DANI', text: "I know. I'm just saying. Forget it, I'm tired. Key's under the frog.", note: null },
  'N2-33': { who: 'DANI', text: 'Birdie! Biscuits. This end.', note: 'distant', dir: 'called down the hall' },

  // G3. Night 3
  'N3-01': { who: 'CASEY', text: 'Yesterday those lines said Marsh. Now two of them say Wren.', note: null },
  'N3-02': { who: 'DANI', text: "It'll be the temp badges. Admin have merged you with the last bank girl. I'll ring Security in the morning.", note: null },
  'N3-03': { who: 'DANI', text: "Bed 8 went in the day. Nobody to ring, so. That's that.", note: null },
  'N3-04': { who: 'CASEY', text: "It's quiet.", note: null },
  'N3-05': { who: 'DANI', text: "That's his ventilator. You stopped hearing it on Monday. Now you're hearing it stop.", note: null },
  'N3-06': { who: 'EDIE', text: "The squeaky man says it's my turn for the nice room. He says Rosa's got the kettle on. Do you know Rosa, Margaret?", note: null },
  'N3-07': { who: 'CASEY', text: "Rosa. Dani's mum. Three years dead.", note: 'thought', dir: 'thought' },
  'N3-08': { who: 'CASEY', text: `Three a.m. "Asleep, comfortable." My initials. It's half past nine.`, note: 'thought', dir: 'thought, on reading the chart' },
  'N3-09': { who: 'OKORO', text: '3.07 / EVERY NIGHT', note: 'pad', dir: 'pad', pad: ['3.07', 'EVERY NIGHT'] },
  'N3-10': { who: 'AGGIE', text: "That trolley goes by at seven minutes past three. I've timed it. And the black lid went to Walter on Monday and the canal lad on Tuesday.", note: null },
  'N3-11': { who: 'AGGIE', text: "What's at the end?", note: null },
  'N3-12': { who: 'CASEY', text: 'A closed room.', note: null },
  'N3-13': { who: 'AGGIE', text: "Closed rooms don't have the wireless on, love.", note: null },
  'N3-14': { who: 'DANI', text: "Black lid's Edie's tonight. She'll take it from you. She thinks you're Margaret.", note: null },
  'N3-15': { who: 'CASEY', text: "Her chart's got a three a.m. entry. The fridge log's signed. Both in my initials.", note: null },
  'N3-16': { who: 'DANI', text: "I pre-fill them. Everyone does. Saves you doing it at three when you're dead on your feet. I'm trying to make it easy for you.", note: null },
  'N3-17': { who: 'CASEY', text: 'Nine night shifts. Five weeks. I started on Monday.', note: 'thought', dir: 'thought, on reading the bank sheet' },
  'N3-18': { who: 'DANI', text: 'Fridges again, sorry. Lift key.', note: null },
  'N3-19': { who: 'DANI', text: "Mr. Okoro's sats. Go and start the clean in 8 for me. Strip it, wipe it, mop it. Tea after.", note: null },
  'N3-20': { who: 'GIDEON', text: 'There now, Edie. There now. Nearly home.', note: 'muffled', dir: 'muffled' },
  'N3-21': { who: 'GIDEON', text: 'Cold, that water. Always is, this end.', note: null },
  'N3-22': { who: 'GIDEON', text: "You've missed your tea, Birdie. Danielle won't like that.", note: null },
  'N3-23': { who: 'DANI', text: 'Why are you down this end? I said tea after.', note: null },
  'N3-24': { who: 'CASEY', text: 'He took Edie in there. In a chair. I heard a monitor go flat.', note: null },
  'N3-25': { who: 'DANI', text: '...Come and sit down. Not here.', note: null },
  'N3-26': { who: 'DANI', text: 'Mum died in Room 9. Three years ago this week. Seven minutes past three.', note: null },
  'N3-27': { who: 'DANI', text: 'It took her eleven weeks and it was not peaceful, whatever the card said. Dad sat with her every night after his round.', note: null },
  'N3-29': { who: 'DANI', text: "There's no asbestos. He asked them to shut it. He kept her wireless in there, and her monitor. Every night he sits with the sound till the line goes flat. Then he turns it off and comes out.", note: null },
  'N3-30': { who: 'CASEY', text: 'And Edie?', note: null },
  'N3-31': { who: 'DANI', text: "Edie's in her bed. He takes the chair through 9 to the bed lift, it's the short way. I swear on Mum.", note: null },
  'N3-32': { who: 'DANI', text: "Monday the review people will have that door open and he'll have to stop. Two more nights. Please. Don't go in there. Let him have it.", note: null },
  'N3-33': { who: 'DANI', text: "Leave Edie's curtains. She'll sleep till ten. Key's under the frog.", note: null },

  // G4. Night 4
  'N4-01': { who: 'CASEY', text: "Four lines. All mine now. Twelve entries. I've worked three nights.", note: 'thought', dir: 'thought' },
  'N4-02': { who: 'DANI', text: "Edie's daughter came this afternoon and took her home. Big car. Cried a lot. Nice, for once, somebody coming.", note: null },
  'N4-03': { who: 'AGGIE', text: "Transport never came. Twelve hours I've sat in this coat.", note: null },
  'N4-04': { who: 'AGGIE', text: 'Five of us Monday. Two tonight. I do crosswords, love. I notice gaps.', note: null },
  'N4-05': { who: 'AGGIE', text: "Your porter's left me a humbug, and he was in at two wanting to run me a bath. I said I want a taxi, not a bath.", note: null },
  'N4-06': { who: 'OKORO', text: 'ASK HER / WHY YOU', note: 'pad', dir: 'pad', pad: ['ASK HER', 'WHY YOU'] },
  'N4-07': { who: 'DANI', text: "That's the bath. Dad always leaves it running. Turn it off for me?", note: null },
  'N4-08': { who: 'SWITCHBOARD', text: 'Outside call for Larkspur. Go ahead, caller.', note: 'phone' },
  'N4-09': { who: 'MARGARET', text: "Hello? I'm ringing about my mother. Edith Calloway. I'm sorry it's so late there, I'm eight hours behind. How is she?", note: 'phone' },
  'N4-10': { who: 'CASEY', text: 'Mrs. Calloway... you collected her. This afternoon.', note: null },
  'N4-11': { who: 'MARGARET', text: "I'm sorry? I'm in Vancouver. I haven't been over since last spring. Who told you I—", note: 'phone' },
  'N4-12': { who: 'DANI', text: "Mrs. Calloway? Staff Nurse Marsh. I'm so sorry, there's been a mix-up with a new member of staff. I'm afraid your mother passed away early this morning. Very peacefully. I'll have the bereavement office ring you.", note: null },
  'N4-13': { who: 'CASEY', text: 'You told me she went home.', note: null },
  'N4-14': { who: 'DANI', text: "I lied to you. Not to her. To you. You'd got fond of her and you'd had two already.", note: null },
  'N4-15': { who: 'CASEY', text: 'Three. In three nights.', note: null },
  'N4-16': { who: 'DANI', text: "And how many would you like me to tell you about? Honestly? Because I can do it your way. It's worse.", note: null },
  'N4-17': { who: 'CASEY', text: "There were twelve on Monday. There's nine.", note: null },
  'N4-18': { who: 'DANI', text: "Then I've given three doses. That's what it's for. Black lid's Aggie's. Transport's not coming tonight, so get her coat off and get her into bed for me.", note: null },
  'N4-19': { who: 'AGGIE', text: "I'm not drinking that. I've watched where the black lid goes. Put it down the sink.", note: null },
  'N4-20': { who: 'AGGIE', text: "Do something for me. Come and look at me at three o'clock. Just look. Promise.", note: null },
  'N4-21': { who: 'CASEY', text: 'I promise.', note: null },
  'N4-22': { who: 'AGGIE', text: "Good. You've an honest face. Shame about the handwriting.", note: null },
  'N4-23': { who: 'DANI', text: 'Tea at three.', note: null },
  'N4-24': { who: 'CASEY', text: "I told Aggie I'd look in at three.", note: null },
  'N4-25': { who: 'DANI', text: "Aggie's asleep. Sit down. Birdie, sit down. Please.", note: null },
  'N4-26': { who: 'AGGIE', text: "I said a taxi. Where are we going? This isn't the way out.", note: null },
  'N4-27': { who: 'GIDEON', text: "Don't fuss, Agnes. Nearly there.", note: null },
  'N4-28': { who: 'AGGIE', text: "You. You promised. It's seven past, love. Look at me!", note: null },
  'N4-29': { who: 'GIDEON', text: 'Thanks for getting her settled, Birdie. Saves my back.', note: null },
  'N4-30': { who: 'DANI', text: 'Come away from the door.', note: null },
  'N4-31': { who: 'DANI', text: "She's going for a CT. They found a shadow on her chest film. He takes them through 9 to the bed lift. When else is the scanner free?", note: null },
  'N4-32': { who: 'DANI', text: "I'll go down and see her in. Stay at the station. I mean it.", note: null },
  'N4-33': { who: 'DANI', text: "...Birdie? What's wrong?", note: 'phone', dir: 'phone' },
  'N4-34': { who: 'CASEY', text: "Nine's bell won't stop. Where are you?", note: null },
  'N4-35': { who: 'DANI', text: "CT. Downstairs, with Aggie. Cancel it, the button on the right. Then go and sit in the staff room and shut the door. I'm coming up.", note: 'phone', dir: 'phone' },
  'N4-36': { who: 'CASEY', text: 'Her phone rang at the end of the ward. Behind that door.', note: 'thought', dir: 'thought' },
  'N4-37': { who: 'GIDEON', text: 'Still up, Birdie? ...Goodnight.', note: null, dir: 'player not hidden' },
  'N4-38': { who: 'GIDEON', text: 'Goodnight, Birdie.', note: null, dir: 'player hidden; at the door, back turned' },
  'N4-39': { who: 'CASEY', text: 'Every line on that door log has my name on it now. On Tuesday it was his.', note: null },
  'N4-40': { who: 'DANI', text: "...I know. I saw it tonight. I don't know what that is.", note: null },
  'N4-41': { who: 'DANI', text: `Think, though. Your name's on that door. You go to anyone with "the porter's doing something", with Quillhaven on your file? They won't even write it down.`, note: null },
  'N4-42': { who: 'DANI', text: "Tomorrow I'll have the Estates key and we'll go in together, you and me, and see. Not tonight. Tonight I'm frightened. Tomorrow I'll have slept.", note: null },
  'N4-43': { who: 'DANI', text: "They've kept Aggie on the chest ward. I'm sorry. I know you liked her.", note: null },
  'N4-44': { who: 'DANI', text: "You could just not come in tomorrow. I'd say you were sick.", note: null },
  'N4-45': { who: 'CASEY', text: "And sleep where? My name's on that door. If I'm not here, it's only my name.", note: 'thought', dir: 'thought' },
  'N4-46': { who: 'DANI', text: "...No. I didn't think so. Key's under the frog.", note: null },

  // G5. Night 5
  'N5-01': { who: 'DANI', text: 'You came.', note: null },
  'N5-02': { who: 'CASEY', text: 'Said I would.', note: null },
  'N5-03': { who: 'DANI', text: 'You did. You always do what you say. Tap in.', note: null },
  'N5-04': { who: 'GIDEON', text: 'Friday, Birdie. A whole week. Mint? Go on. Take two.', note: null },
  'N5-05': { who: 'DANI', text: "One patient. No jobs. Black lid's Mr. Okoro's. Then we wait for three. I've got the key.", note: null },
  'N5-06': { who: 'CASEY', text: "Where's your cardigan?", note: null },
  'N5-07': { who: 'DANI', text: '...Staff room. I was hot.', note: null },
  'N5-08': { who: 'OKORO', text: 'GO HOME / GO HOME / NOW', note: 'pad', dir: 'pad', pad: ['GO HOME', 'GO HOME', 'NOW'] },
  'N5-09': { who: 'OKORO', text: 'BETTER ASLEEP', note: 'pad', dir: 'pad', pad: ['BETTER ASLEEP'] },
  'N5-10': { who: 'CASEY', text: "She was going to the chest ward. She didn't take her glasses.", note: 'thought', dir: 'thought' },
  'N5-11': { who: 'CASEY', text: "Teeth. A medal. A slipper. Glasses. Nobody's posted anything.", note: 'thought', dir: 'thought' },
  'N5-12': { who: 'CASEY', text: "Eight. And the tray's already gone.", note: 'thought', dir: 'thought' },
  'N5-13': { who: 'DANI', text: 'No tea tonight.', note: null },
  'N5-14': { who: 'CASEY', text: "Non-negotiable, you said. Mum's rule.", note: null },
  'N5-15': { who: 'DANI', text: "Mum's not here. Ready? You first. I'll be right behind you.", note: null },
  'N5-16': { who: 'DANI', text: "Go on. I'm right behind you.", note: null },
  'N5-17': { who: 'DANI', text: "Birdie. I got you this job because I wanted you near me. That's true. Remember I said it.", note: null },
  'N5-18': { who: 'CASEY', text: "That's my name. That's my badge.", note: null },
  'N5-19': { who: 'DANI', text: 'Shh. I know. In.', note: null },
  'N5-20': { who: 'DANI', text: 'Open it.', note: null },
  'N5-21': { who: 'DANI', text: "...Don't go in there.", note: 'whisper', dir: 'whisper' },
  'N5-22': { who: 'DANI', text: 'Birdie. Open it.', note: null },
  'N5-23': { who: 'DANI', text: "Fine. I'll do it.", note: null },
  'N5-24': { who: 'GIDEON', text: "Nearly there, Joseph. Nearly home. Rosa's got the kettle on.", note: null },
  'N5-25': { who: 'GIDEON', text: "You're not at your tea, Birdie.", note: null },
  'N5-26': { who: 'GIDEON', text: "You're early, Danielle. I've not got the chair out.", note: null },
  'N5-27': { who: 'DANI', text: "They wouldn't wait, Dad.", note: null },
  'N5-28': { who: 'GIDEON', text: "No. Well. Rosa never could either. Sit down, Birdie, you've gone grey.", note: null },
  'N5-29': { who: 'DANI', text: 'Birdie. Give me your hand.', note: null },
  'N5-30': { who: 'GIDEON', text: 'There now. There now.', note: null, dir: 'first catch' },
  'N5-31': { who: 'GIDEON', text: "Mind the floor, Birdie. It's wet up this end.", note: null, dir: 'bark, in pursuit' },
  'N5-32': { who: 'GIDEON', text: "No rush. I've all night.", note: null, dir: 'bark, searching' },
  'N5-33': { who: 'DANI', text: "Birdie. It's me. Come back to the end room, please. Nobody's cross.", note: 'pa', dir: 'PA' },
  'N5-34': { who: 'DANI', text: "The doors won't open. I'm sorry. I did that this afternoon.", note: 'muffled', dir: 'through the ward-door glass' },
  'N5-35': { who: 'DANI', text: "I did the stairs as well. I'm sorry.", note: 'pa', dir: 'PA' },
  'N5-36': { who: 'DANI', text: '[Room name], Dad. ...Sorry, Birdie.', note: 'pa', dir: 'PA', template: true },
  'N5-37': { who: 'DANI', text: "That's enough now. Don't make him run. His knees.", note: 'pa', dir: 'PA' },
  'N5-38': { who: 'SECURITY', text: 'Security.', note: 'phone' },
  'N5-39': { who: 'CASEY', text: "Larkspur, fourth floor. The porter's killed a patient. Send someone.", note: null },
  'N5-40': { who: 'SECURITY', text: 'Who am I speaking to?', note: 'phone' },
  'N5-41': { who: 'CASEY', text: "Casey Wren. I'm the HCA.", note: null },
  'N5-42': { who: 'SECURITY', text: "...Casey. All right, Casey. Staff Nurse Marsh rang us four minutes ago. She says you're upset and you've got a syringe. Is that right?", note: 'phone' },
  'N5-43': { who: 'SECURITY', text: "Stay where you are for me, Casey. Put down anything you're holding. Someone's coming up.", note: 'phone' },
  'N5-44': { who: 'GIDEON', text: 'Mint, Birdie?', note: null },
  'N5-45': { who: 'DANI', text: 'Birdie. Please.', note: null },
  'N5-46': { who: 'DANI', text: 'All right. Stay there, then.', note: null },

  // G6. Ending lines
  'F-01': { who: 'GIDEON', text: 'There now.', note: null },
  'F-02a': { who: 'DANI', text: "You nearly made the stairs. Nobody's ever made the stairs.", note: null, dir: 'caught before the phone call' },
  'F-02b': { who: 'DANI', text: "They'd never have come up. I told them I had it in hand.", note: null, dir: 'caught after the phone call' },
  'F-02c': { who: 'DANI', text: 'Thank you for not running. He hates it when they run.', note: null, dir: 'stood still in Room 9' },
  'F-02d': { who: 'DANI', text: "You kept the rule. I'm sorry. It doesn't matter.", note: null, dir: 'refused to go with her' },
  'F-03': { who: 'DANI', text: 'Mind their head, Dad.', note: null },
  'F-04': { who: 'DANI', text: "Don't try to move. That's just the first one. It takes your arms and legs. You've slept right round. It's Saturday.", note: null },
  'F-06': { who: 'DANI', text: "There's a review on Monday. Fourteen people, seven minutes past three, and a door log. They were always going to find a name. It was his, or it was somebody's.", note: null },
  'F-07': { who: 'DANI', text: "You'd been let go for a death already. No mum. No flat. You signed whatever I put in front of you, because it was me.", note: null },
  'F-08': { who: 'DANI', text: "I didn't pick you because I don't love you. I picked you because you'd come.", note: null },
  'F-09': { who: 'GIDEON', text: 'She cried, you know. Filling your form in. I said we could find a stranger.', note: null },
  'F-10': { who: 'DANI', text: 'A stranger would have asked questions on Monday.', note: null },
  'F-11': { who: 'DANI', text: 'I gave you the rule. First night. It was the only true thing I said all week.', note: null },
  'F-12': { who: 'DANI', text: 'Printed it Monday. Sorry. I like to be organised.', note: null },
  'F-13': { who: 'DANI', text: "Hold this for me. That's it. Good.", note: null },
  'F-14': { who: 'DANI', text: 'You always get cold.', note: null },
  'F-15': { who: 'DANI', text: "I've got to go. I've a new starter at quarter to nine. Weekend bank. ...I'll need this. Sorry.", note: null },
  'F-16': { who: 'DANI', text: "Night night, Birdie. Key's under the frog.", note: null },
  'F-17': { who: 'DANI', text: '...Sorry. Habit.', note: null },
  'F-18': { who: 'GIDEON', text: 'Leave the doors a crack, Danielle. They like to hear the ward.', note: null },
  'F-19': { who: 'DANI', text: "You made it! Told you I'd get you in.", note: 'distant', dir: 'distant' },
  'F-20': { who: 'NEW STARTER', text: "It says I've done ten shifts already.", note: 'distant', dir: 'distant, higher blip' },
  'F-21': { who: 'DANI', text: "Ignore that thing. Now. One rule. See the door right at the end, where the light's gone?", note: 'distant', dir: 'distant' },
  'F-22': { who: 'DANI', text: "Don't go in there.", note: 'distant', dir: 'distant' },
  'F-23': { who: 'DANI', text: "Fault. That room's wiring is shot.", note: 'distant', dir: 'distant, on the first call bell' },
  'F-24': { who: 'GIDEON', text: "That's enough ward.", note: null },
  'F-25': { who: 'GIDEON', text: "Thirty-one years, I've never left one on their own for it. Not starting with you, Birdie.", note: null },
  'F-26': { who: 'GIDEON', text: "There now. Nearly home. Rosa's got the kettle on.", note: null },
  'F2-01': { who: 'GIDEON', text: "You weren't to come till Friday, Birdie. Danielle had it all worked out.", note: null, dir: 'N2' },
  'F2-02': { who: 'GIDEON', text: "Hush now, you'll wake Edie. ...No. No, you won't.", note: null, dir: 'N3' },
  'F2-03': { who: 'AGGIE', text: 'Oh, thank God. Get me out of—', note: null, dir: 'N4' },
  'F2-04': { who: 'GIDEON', text: "Don't fuss, Agnes. You weren't to come till Friday, Birdie.", note: null, dir: 'N4' },
  'F2-05': { who: 'DANI', text: "It's all right, Dad. It just means it's sooner.", note: null },
  'F2-06': { who: 'DANI', text: 'I told you. One rule.', note: null },

  // G10. PA (chime, then band-passed voice; the subtitle is shown). Also listed in PA below.
  'PA-1': { who: 'PA', text: 'Would the duty porter contact switchboard. Duty porter to switchboard.', note: 'pa' },
  'PA-2': { who: 'PA', text: 'Visiting time is now over. Would all visitors please make their way to the main entrance.', note: 'pa' },
  'PA-3': { who: 'PA', text: 'Estates to Larkspur Ward. Estates to... [breaks up]', note: 'pa' },
  'PA-4': { who: 'PA', text: '[the microphone is open]', note: 'pa', voice: false },

  // Contract 6: added after the script so that seq() ranges above stay intact.
  'N1-51': { who: 'DANI', text: "See where the lino changes? That's you. No further.", note: null, dir: 'light, then not' },
  'N1-52': { who: 'DANI', text: 'Birdie.', note: null, dir: 'flat, one breath' },
  'N2-34': { who: 'GIDEON', text: "Nobody should go without someone saying their name. I've called him Peter. Hold that a minute.", note: null, dir: 'soft, busy with the comb' },
  'N2-35': { who: 'GIDEON', text: 'There. Handsome.', note: null, dir: 'pleased, to the man' },
  'N2-36': { who: 'DANI', text: "I've counted it for you. Eleven. It just wants your initials.", note: null, dir: 'breezy' },
  'N2-37': { who: 'DANI', text: "You've caught your hand on something. Give it here.", note: null, dir: 'kind, distracted' },
  'N3-34': { who: 'GIDEON', text: "Hold that a minute. Ro'd have my hide if I lost it down a sink.", note: null, dir: 'smiling' },
  'N3-35': { who: 'GIDEON', text: 'Thin walls, these rooms.', note: null, dir: 'mild, does not look up' },
  'N3-36': { who: 'EDIE', text: 'Margaret?', note: 'muffled', dir: 'small, hopeful' },
  'N3-37': { who: 'GIDEON', text: 'Only the pipes, Edie. Only the pipes.', note: 'muffled', dir: 'soothing' },
  'N4-47': { who: 'GIDEON', text: 'Say goodnight to Birdie, Agnes.', note: null, dir: 'warm' },
  'N4-48': { who: 'GIDEON', text: 'There now. Let go, sweetheart. One more. There.', note: null, dir: 'gentle, finger by finger' },
  'N5-47': { who: 'DANI', text: 'Here. Put this on. You always get cold.', note: null, dir: 'too quick' },
  'N5-48': { who: 'GIDEON', text: "Let them have their walk, Danielle. It's a long ward.", note: null, dir: 'ordinary voice' },
  'N5-49': { who: 'DANI', text: "Sorry, Birdie. He can't see in the dark.", note: 'pa', dir: 'crying, steady' },
  'F-27': { who: 'DANI', text: 'Seventy-two. Same as Tuesday.', note: null, dir: 'counting under her breath' },
  'F-28': { who: 'NEW STARTER', text: "There's someone in there. Their bell's going.", note: 'distant', dir: 'worried' },
  'SC-01': { who: 'GIDEON', text: 'Mind your backs, Birdie.', note: null, dir: 'cheerful, out of the dark' },
  'SC-02': { who: 'DANI', text: "Didn't hear me, did you?", note: null, dir: 'at your ear, amused' },
  'SC-03': { who: 'EDIE', text: "Is it seven past? Don't let go till it's seven past.", note: null, dir: 'frightened' },
  'SC-04': { who: 'AGGIE', text: 'Is it seven past yet?', note: null, dir: 'hoarse, wide awake' },
};

const LINE_IDS = Object.keys(LINES);

/** A script line by id, or null (never throws). */
export function line(id) {
  return Object.prototype.hasOwnProperty.call(LINES, id) ? LINES[id] : null;
}

/**
 * Line ids in script order, inclusive: seq('N1-01', 'N1-04'), seq('N1-01..04'), seq('F-04..F-11').
 * Unknown ids give []. (seq('F-01', 'F-03') includes the four F-02 variants: pick one with CATCH_LINES.)
 */
export function seq(from, to) {
  if (to === undefined && typeof from === 'string' && from.includes('..')) [from, to] = from.split('..');
  if (to === undefined) to = from;
  from = String(from); to = String(to);
  if (!/^[A-Z]/.test(to)) to = from.slice(0, from.lastIndexOf('-') + 1) + to;      // 'N1-01..04'
  const a = LINE_IDS.indexOf(from), b = LINE_IDS.indexOf(to);
  return a < 0 || b < a ? [] : LINE_IDS.slice(a, b + 1);
}

/** Spec speaker label → name shown on a subtitle. */
export const SPEAKER_NAMES = {
  CASEY: 'Casey', DANI: 'Dani', GIDEON: 'Gideon', PYM: 'Mr. Pym', EDIE: 'Edie', OKORO: 'Mr. Okoro', AGGIE: 'Aggie',
  SWITCHBOARD: 'Switchboard', MARGARET: 'Margaret', SECURITY: 'Security', 'NEW STARTER': 'New starter', PA: 'P.A.',
};

/** Spec speaker label → cast / voice / hud speaker id. */
export const SPEAKER_IDS = {
  CASEY: 'casey', DANI: 'dani', GIDEON: 'gideon', PYM: 'pym', EDIE: 'edie', OKORO: 'okoro', AGGIE: 'aggie',
  SWITCHBOARD: 'switchboard', MARGARET: 'margaret', SECURITY: 'security', 'NEW STARTER': 'new_starter', PA: 'pa',
};

const padPage = (id) => ({ id, lines: LINES[id].pad.slice(), underline: (LINES[id].underline || []).slice() });

/** DOC-09 — what is on Mr. Okoro's pad each night, page by page (he turns the page between lines). */
export const PAD = {
  1: [padPage('N1-25')],
  2: [padPage('N2-10'), padPage('N2-12')],
  3: [padPage('N3-09')],
  4: [padPage('N4-06')],
  5: [padPage('N5-08'), padPage('N5-09')],
};

/* ====================================================================== G10: PA and phone */

/** Ward announcements: chime, then a band-passed voice, subtitle shown. PA-4 is a chime and four seconds of open microphone. */
export const PA = {
  'PA-1': { id: 'PA-1', night: 1, clock: '22:00', text: LINES['PA-1'].text, voice: true },
  'PA-2': { id: 'PA-2', night: 2, clock: '20:50', text: LINES['PA-2'].text, voice: true },
  'PA-3': { id: 'PA-3', night: 3, clock: '00:10', text: LINES['PA-3'].text, voice: true },
  'PA-4': { id: 'PA-4', night: 4, clock: '02:50', text: LINES['PA-4'].text, voice: false },
};

/** Night → what the PA says that night. On Night 5 it is Dani. */
export const PA_BY_NIGHT = { 1: ['PA-1'], 2: ['PA-2'], 3: ['PA-3'], 4: ['PA-4'], 5: ['N5-33', 'N5-35', 'N5-36', 'N5-37', 'N5-49'] };

/** The station phone. N2: it rings once and stops; lifting the receiver gives a dial tone (no lines). */
export const PHONE = {
  n4Incoming: seq('N4-08', 'N4-12'),      // Switchboard, Margaret; Dani takes the receiver for N4-12
  n4After: seq('N4-13', 'N4-16'),         // in the room, once she has hung up
  n4Outgoing: seq('N4-33', 'N4-35'),      // "Ring Dani"; N4-36 is the thought that follows
  n5Security: seq('N5-38', 'N5-43'),      // then a dial tone
};

/** N5-36: what Dani calls each hiding place over the PA. Keys are room ids; hide-spot ids are accepted too. */
export const ROOM_NAMES_PA = {
  staff_room: 'Staff room',
  store: 'Store',
  bathroom: 'Bathroom',
  bay_b: 'Bay B, under the bed',
  bay_c: 'Bay C, under the bed',
};
const HIDE_SPOT_ROOMS = {
  locker6: 'staff_room', locker_6: 'staff_room', locker: 'staff_room',
  store_cupboard: 'store', cupboard: 'store',
  bath_curtain_hide: 'bathroom', bath_curtain: 'bathroom', shower_curtain: 'bathroom',
  bed3: 'bay_b', bed_3: 'bay_b', under_bed3: 'bay_b',
  bed5: 'bay_c', bed_5: 'bay_c', under_bed5: 'bay_c',
};

/**
 * The N5-36 PA line for a hiding place: "Staff room, Dad. ...Sorry, Birdie." — on a second hide, "Staff room, Dad." only.
 * Takes a room id ('store'), a hide-spot id ('store_cupboard', 'bed3') or a ready-made name. Returns a LINES-shaped entry.
 */
export function paHideLine(roomOrSpot, second = false) {
  const key = String(roomOrSpot ?? '');
  const name = ROOM_NAMES_PA[key] || ROOM_NAMES_PA[HIDE_SPOT_ROOMS[key]] || key || 'Staff room';
  const full = LINES['N5-36'].text.replace('[Room name]', name);
  return { who: 'DANI', text: second ? full.slice(0, full.indexOf(' ...')) : full, note: 'pa', dir: 'PA' };
}

/* ====================================================================== G12: cards, days */

/** Night title cards. */
export const CARDS = { 1: 'MONDAY', 2: 'TUESDAY', 3: 'WEDNESDAY', 4: 'THURSDAY', 5: 'FRIDAY' };

/**
 * Night → the days the terminals print. `abbr` is the evening you clock in, `out` the morning you clock out,
 * `leaver` the "CLOCK OUT ... 03:07" day of the early ending (a full day later: you sleep right round).
 */
export const DAYS = {
  1: { name: 'Monday', card: 'MONDAY', abbr: 'MON', out: 'TUE', shifts: 10 },
  2: { name: 'Tuesday', card: 'TUESDAY', abbr: 'TUE', out: 'WED', shifts: 11, leaver: 'THU' },
  3: { name: 'Wednesday', card: 'WEDNESDAY', abbr: 'WED', out: 'THU', shifts: 12, leaver: 'FRI' },
  4: { name: 'Thursday', card: 'THURSDAY', abbr: 'THU', out: 'FRI', shifts: 13, leaver: 'SAT' },
  5: { name: 'Friday', card: 'FRIDAY', abbr: 'FRI', out: 'SAT', shifts: 14, leaver: 'SUN' },
};

const nightOf = (n) => Math.min(5, Math.max(1, Math.round(Number(n)) || 1));

/* ====================================================================== G7: terminal and reader text */

const T_NAME = 'HOLLOWMERE TIMEKEEPER 2.3';
const T_FOOTER = ['HAVE A SAFE SHIFT', '[TAP TO CLOSE]'];
const T_LOG_TITLE = 'SIDE RM 9 \u2014 DOOR LOG';
const T_AMENDED = '* RECORD AMENDED';
const T_MARSH = 'MARSH G. (PORTER KEY)';
const T_WREN = 'WREN C. *';
const T_ROW = (when, who) => when.padEnd(17, ' ') + who;        // 'TUE 03:07        MARSH G. (PORTER KEY)'

function tHeader(night) {
  const d = DAYS[nightOf(night)];
  return [
    T_NAME,
    'WREN, C.   HCA (BANK)   LARKSPUR 4E',
    'CLOCK IN   ' + d.abbr + ' 20:47',
    'SHIFTS THIS PERIOD: ' + d.shifts,
  ];
}

function tLog(night) {
  switch (nightOf(night)) {
    case 1: return [{ text: 'side rm 9 \u2014 last door event: FRI 03:07 \u2014 MARSH G. (porter key)', dim: true }];
    case 2: return [T_LOG_TITLE, T_ROW('LAST FRI 03:07', T_MARSH), T_ROW('TUE 03:07', T_MARSH)];
    case 3: return [T_LOG_TITLE, T_ROW('LAST FRI 03:07', T_WREN), T_ROW('TUE 03:07', T_WREN), T_ROW('WED 03:07', T_MARSH), T_AMENDED];
    case 4: return [T_LOG_TITLE, T_ROW('LAST FRI 03:07', T_WREN), T_ROW('TUE 03:07', T_WREN), T_ROW('WED 03:07', T_WREN),
      T_ROW('THU 03:07', T_WREN), T_AMENDED, 'SIDE RM 9 ENTRIES THIS PERIOD \u2014 WREN C.: 12'];
    default: return [T_LOG_TITLE, T_ROW('LAST FRI 03:07', T_WREN), T_ROW('TUE 03:07', T_WREN), T_ROW('WED 03:07', T_WREN),
      T_ROW('THU 03:07', T_WREN), T_ROW('FRI 03:07', T_WREN), T_AMENDED, 'SIDE RM 9 ENTRIES THIS PERIOD \u2014 WREN C.: 13',
      'REMINDER: BADGE AUDIT MONDAY'];
  }
}

/**
 * The TIMEKEEPER kiosk. Lines are strings, or { text, dim: true } for the small grey ones (hud.showTerminal format).
 *   clockIn(night, { close = true })  header + that night's Side Room 9 lines + 'HAVE A SAFE SHIFT' (+ '[TAP TO CLOSE]')
 *   clockOut(night)                   ['CLOCK OUT TUE 07:02 — THANK YOU, WREN, C.']  (the morning after)
 *   ending                            the last screen of the main ending
 *   early(night)                      the text on black of the early ending (nights 2–4)
 *   TERMINAL[1..5]                    same as clockIn(n)
 */
export const TERMINAL = {
  name: T_NAME,
  footer: T_FOOTER.slice(),
  header: tHeader,
  log: tLog,
  /** { header, log, footer } for layouts that want gaps between the blocks. */
  sections(night) { return { header: tHeader(night), log: tLog(night), footer: T_FOOTER.slice() }; },
  clockIn(night, { close = true } = {}) {
    const out = [...tHeader(night), ...tLog(night), T_FOOTER[0]];
    if (close) out.push({ text: T_FOOTER[1], dim: true });
    return out;
  },
  clockOut(night) {
    return ['CLOCK OUT ' + DAYS[nightOf(night)].out + ' 07:02 \u2014 THANK YOU, WREN, C.'];
  },
  ending: [
    T_NAME,
    'WREN, C.',
    'CLOCK OUT   SUN 03:07',
    'SHIFTS THIS PERIOD: 14',
    'SIDE RM 9 ENTRIES THIS PERIOD: 14',
    'STATUS: LEAVER',
  ],
  early(night) {
    const n = Math.min(4, Math.max(2, nightOf(night)));
    return ['WREN, C.', 'CLOCK OUT   ' + DAYS[n].leaver + ' 03:07', 'SHIFTS THIS PERIOD: ' + DAYS[n].shifts, 'STATUS: LEAVER'];
  },
};
for (let n = 1; n <= 5; n++) TERMINAL[n] = TERMINAL.clockIn(n);

/** Badge-reader LCD text. `lcd` holds the same strings broken for a two-line display (the dashes are the line breaks). */
export const READERS = {
  treatment: 'WREN, C. (TEMP) \u2014 ACCEPTED',                               // treatment-room reader, every night
  room9: 'WREN, C. \u2014 ACCEPTED',                                           // Room 9 outer door, N5 — in Dani's hand
  wardDenied: 'ACCESS DENIED \u2014 WREN, C. \u2014 BADGE REPORTED LOST FRI 16:10',   // ward doors, chase
  lcd: {
    treatment: ['WREN, C. (TEMP)', 'ACCEPTED'],
    room9: ['WREN, C.', 'ACCEPTED'],
    wardDenied: ['ACCESS DENIED', 'WREN, C.', 'BADGE REPORTED LOST FRI 16:10'],
  },
};

/* ====================================================================== G8: the whiteboard */

const B_HEADER = 'LARKSPUR 4E \u2014 NIGHTS: MARSH D (S/N), WREN C (HCA) \u2014 PORTER: MARSH G';
const B_FOOTER = 'CLOSED TO ADMISSIONS (NORO) \u2014 REOPENS SAT';
const B_ROWS = [
  { n: 1, text: 'PYM W. 84 \u2014 hip rehab \u2014 soft diet \u2014 TEETH!', kind: 'patient' },
  { n: 2, text: 'CALLOWAY E. 91 \u2014 dementia \u2014 falls risk \u2014 "Edie"', kind: 'patient' },
  { n: 3, text: 'closed', kind: 'closed' },
  { n: 4, text: 'OKORO J. 77 \u2014 stroke \u2014 aphasia \u2014 GIVE HIM THE PAD', kind: 'patient' },
  { n: 5, text: 'closed', kind: 'closed' },
  { n: 6, text: 'BELL A. 68 \u2014 COPD \u2014 O2 2L \u2014 HOME THURS', kind: 'patient' },
  { n: 7, text: "(now Relatives' Room)", kind: 'closed' },
  { n: 8, text: 'UNKNOWN MALE \u2014 vent \u2014 no NOK', kind: 'patient' },
  { n: 9, text: 'CLOSED \u2014 ESTATES', kind: 'room9' },
];

/**
 * One board state. wiped: rows rubbed out (their ghost letters remain); extra: { row: text } written after a row;
 * smear: rows wiped to a smear; over: { row: text } written fresh over a row.
 */
function boardState({ wiped = [], extra = {}, smear = [], over = {}, footer = B_FOOTER, doodle = null }) {
  const rows = B_ROWS.map((r) => {
    const fresh = Object.prototype.hasOwnProperty.call(over, r.n);
    return {
      n: r.n,
      text: fresh ? over[r.n] : r.text,
      wiped: !fresh && (wiped.includes(r.n) || smear.includes(r.n)),
      extra: extra[r.n] || null,
      smear: smear.includes(r.n),
      kind: r.kind,
      was: fresh ? r.text : null,        // what used to be there (drawn as a smear under the new writing)
    };
  });
  return { header: B_HEADER, rows, footer, doodle };
}

/**
 * The station whiteboard, night by night (key 1..5), and 'final': Night 5 after the Security call.
 * { header, rows: [{ n, text, wiped, extra, smear, kind, was }], footer, doodle, lines } — `lines` is boardLines(key).
 */
export const BOARD = {
  1: boardState({}),
  2: boardState({ wiped: [1] }),
  3: boardState({ wiped: [1, 8] }),
  4: boardState({ wiped: [1, 8, 2], extra: { 6: '?' }, doodle: 'bird' }),
  5: boardState({ wiped: [1, 8, 2, 6], extra: { 6: '?' }, smear: [9], doodle: 'bird' }),
  final: boardState({
    wiped: [1, 2, 3, 4, 5, 6, 7, 8], extra: { 6: '?' }, over: { 9: 'WREN, C. \u2014 comfort care only' },
    footer: 'ADMISSIONS SAT: 5', doodle: 'bird',
  }),
};

// Advance widths of textures.js's marker alphabet (grid units), so a mark can be placed after a word.
const HAND_W = {
  A: 4, B: 4, C: 4, D: 4, E: 3.6, F: 3.6, G: 4.2, H: 4, I: 1.6, J: 3.4, K: 4, L: 3.4, M: 5, N: 4, O: 4.2, P: 3.8, Q: 4.2, R: 4,
  S: 3.8, T: 4, U: 4, V: 4, W: 5.4, X: 4, Y: 4, Z: 3.8,
  a: 3.3, b: 3.3, c: 3, d: 3.3, e: 3.2, f: 2.4, g: 3.3, h: 3.2, i: 0.8, j: 1.6, k: 3.2, l: 0.8, m: 5, n: 3.2, o: 3.3, p: 3.3,
  q: 3.3, r: 2.4, s: 2.8, t: 2.4, u: 3.2, v: 3.2, w: 4.6, x: 3, y: 3.2, z: 3,
  0: 3.6, 1: 2.4, 2: 3.6, 3: 3.6, 4: 3.8, 5: 3.6, 6: 3.6, 7: 3.6, 8: 3.6, 9: 3.6,
  '.': 1, ',': 1, ':': 1, ';': 1, '!': 1, '?': 3, '-': 2.6, '\u2013': 3.4, '\u2014': 4.4, '/': 2.8, '(': 1.6, ')': 1.6,
  "'": 0.8, '"': 1.8, '>': 3, '<': 3, '=': 3,
};

/** Approximate width in px of marker handwriting at `size` px (mirrors textures.js measureHand). */
export function handWidth(text, size) {
  let w = 0;
  for (const ch of String(text)) w += ch === ' ' ? 2.7 : (HAND_W[ch] ?? 3.6) + 1.15;
  return Math.max(0, w - 1.15) * size * 0.118;
}

const INK_GHOST = 'rgba(27,46,122,0.30)';      // what a dry wipe leaves behind
const INK_SMUDGE = 'rgba(52,62,100,0.045)';    // the cloud round it
const INK_RULE = 'rgba(40,46,50,0.5)';

/**
 * The board as a line array for the whiteboard prop (`api.setLines(lines)`) / textures.makeTextTexture(lines,
 * { style: 'whiteboard' }). Positions are fractions of the canvas, tuned for the default 1.8 × 1.2 m board (1024 × 683).
 * Wiped rows keep their ghost letters; row 9 on Night 5 is a smear; 'final' has one fresh row.
 *   key: 1..5 | 'final'      opts: { w = 1024, h = 683 (canvas px, only for placing marks), wipe: 'ghost' | 'strike' | 'blank' }
 */
export function boardLines(key = 1, { w = 1024, h = 683, wipe = 'ghost' } = {}) {
  const b = BOARD[key] || BOARD[nightOf(key)];
  const L = [];
  const X_NUM = 0.052, X_TEXT = 0.112, Y0 = 0.166, PITCH = 0.0745, SIZE = 0.052;
  const px = SIZE * h;

  L.push({ text: b.header, hand: 1, color: 'black', x: 0.048, y: 0.072, size: 0.039 });
  L.push({ rule: true, x: 0.04, y: 0.15, w: 0.92, color: 'black' });
  L.push({ vrule: true, x: 0.098, y: 0.158, h: 0.685, color: INK_RULE });

  for (const r of b.rows) {
    const y = Y0 + (r.n - 1) * PITCH;
    L.push({ text: String(r.n), hand: 1, color: 'black', x: X_NUM, y, size: SIZE });
    const at = { hand: 1, x: X_TEXT, y, size: SIZE };
    const ghost = (text) => {
      if (wipe === 'blank') return;
      if (wipe === 'strike') { L.push({ ...at, text, color: r.kind === 'room9' ? 'red' : 'blue', strike: 'black', faded: 0.35 }); return; }
      L.push({ ...at, text, color: INK_SMUDGE, weight: 0.5 });
      if (!r.smear) L.push({ ...at, text, color: INK_GHOST, faded: 1 });
    };
    if (r.was) {                                   // rubbed to a smear, then written over
      const band = '\u2014'.repeat(Math.max(2, Math.round(handWidth(r.was, px) / handWidth('\u2014\u2014', px) * 2)));
      L.push({ ...at, text: band, color: 'rgba(120,30,34,0.04)', weight: 0.85 });
      L.push({ ...at, text: r.text, color: 'black', weight: 0.1 });
      continue;
    }
    if (r.wiped) {
      ghost(r.text);
      if (r.smear && wipe === 'ghost') {           // rubbed hard with the side of a fist: a band, not letters
        const band = '\u2014'.repeat(Math.max(2, Math.round(handWidth(r.text, px) / handWidth('\u2014\u2014', px) * 2)));
        L.push({ ...at, text: r.text, color: 'rgba(120,30,34,0.07)', weight: 0.6 });
        L.push({ ...at, text: band, color: 'rgba(120,30,34,0.05)', weight: 0.85 });
      }
      if (r.extra && wipe !== 'blank') L.push({ hand: 1, text: r.extra, color: 'rgba(165,22,27,0.3)', faded: 1,
        x: X_TEXT + (handWidth(r.text, px) + px * 0.8) / w, y: y - 0.012, size: SIZE * 1.35 });
      continue;
    }
    const color = r.kind === 'room9' ? 'red' : r.kind === 'closed' ? 'grey' : 'blue';
    L.push({ ...at, text: r.text, color });
    if (r.extra) {                                 // added later, bigger, in the red pen
      L.push({ hand: 1, text: r.extra, color: 'red', x: X_TEXT + (handWidth(r.text, px) + px * 0.8) / w, y: y - 0.012, size: SIZE * 1.35 });
    }
  }

  L.push({ text: b.footer, hand: 1, color: key === 'final' ? 'black' : 'red', x: 0.052, y: 0.868, size: 0.043 });
  if (b.doodle === 'bird') L.push(...birdDoodle(0.905, 0.855, w, h));
  return L;
}

/**
 * A small bird, the way people doodle on a board while they are on the phone: built from marker letters
 * (an O on its side for the body, an o for the head, a > for the beak) so it needs nothing but the line format.
 * cx, cy: the body's centre as fractions of the canvas; w, h: canvas px.
 */
function birdDoodle(cx, cy, w, h) {
  const k = h / 683;
  const at = (text, dx, dy, size, rotate = 0) => ({
    hand: 1, color: 'blue', text, x: cx + dx * k / w, y: cy + dy * k / h, size: size * k / h, ...(rotate ? { rotate } : {}),
  });
  return [
    at('O', -37, -50, 62, 80),        // body
    at('o', 15, -50, 44),             // head
    at('.', 26, -51, 30),             // eye
    at('>', 35, -32, 20),             // beak
    at(')', -18, -31, 34, 90),        // wing
    at('>', -33, -26, 34, -22),       // tail
    at('l', -5, 10, 20, 8),           // legs
    at('l', 5, 10, 20, 8),
  ];
}

for (const k of Object.keys(BOARD)) BOARD[k].lines = boardLines(k);

/**
 * The board as a document for hud.showNote (style 'whiteboard'). Wiped rows are struck through (the reader has no
 * ghost ink); smeared rows are blank.
 */
export function boardNote(key = 1) {
  const b = BOARD[key] || BOARD[nightOf(key)];
  const body = [];
  for (const r of b.rows) {
    if (r.smear) body.push(r.n + '   ');
    else if (r.wiped) body.push(r.n + '   ~' + r.text + (r.extra || '') + '~');
    else body.push(r.n + '   ' + r.text + (r.extra ? ' ' + r.extra : ''));
  }
  body.push('---', b.footer);
  return { id: 'BOARD-' + key, title: b.header, body: body.join('\n'), style: 'whiteboard' };
}

/* ====================================================================== G9: documents */

/** DOC-06 as data. `earlier`: nine backdated rows in a neat upright hand; `week`: the rows Casey signs, one a night. */
export const FRIDGE_LOG = {
  title: 'DRUG FRIDGE \u2014 NIGHT CHECK.',
  temp: '4\u00b0C',
  drug: 'Actrapid',
  initials: 'C.W.',
  earlier: [
    { wk: 1, day: 'TUE', count: 21 }, { wk: 1, day: 'FRI', count: 20 }, { wk: 2, day: 'MON', count: 19 },
    { wk: 2, day: 'THU', count: 18 }, { wk: 3, day: 'WED', count: 17 }, { wk: 3, day: 'SAT', count: 16 },
    { wk: 4, day: 'TUE', count: 15 }, { wk: 4, day: 'SUN', count: 14 }, { wk: 5, day: 'FRI', count: 13 },
  ],
  week: [
    { night: 1, day: 'MON', count: 12 }, { night: 2, day: 'TUE', count: 11 }, { night: 3, day: 'WED', count: 10 },
    { night: 4, day: 'THU', count: 9 }, { night: 5, day: 'FRI', count: 8 },
  ],
  /** Vials in the fridge on night n (what "Count vials" finds). */
  count(night) { return 13 - nightOf(night); },
};

/**
 * The fridge log sheet on night n as a hud.showNote body. The earlier rows are readable from Night 3 (pass
 * { earlier: true } to force them); `signed: false` leaves tonight's row out (before "Sign log").
 */
export function fridgeLogBody(night = 3, { earlier = nightOf(night) >= 3, signed = true } = {}) {
  const n = nightOf(night), F = FRIDGE_LOG, out = [];
  const row = (day, count) => day + '   ' + F.temp + '   ' + F.drug + ' ' + count + '   ' + F.initials;
  if (earlier) {
    let wk = 0;
    for (const r of F.earlier) {
      if (r.wk !== wk) { wk = r.wk; out.push('# Wk ' + wk); }
      out.push(row(r.day, r.count));
    }
    out.push('# Wk 6');
  }
  for (const r of F.week) {
    if (r.night > n || (r.night === n && !signed)) break;
    out.push('> ' + r.day + ' ' + r.count + ' ' + F.initials);        // your scrawl
  }
  return out.join('\n');
}

/** DOC-12 — mortuary drawer cards by night, drawer 1 first (index 0 → `mort_fridge.setCard(0, ...)`). */
export const MORTUARY_CARDS = {
  2: ['PYM, W. \u2014 4E \u2014 T.O.D. 03:07 TUE', 'EMPTY', 'EMPTY', 'EMPTY', 'EMPTY', 'RESERVED'],
  3: ['PYM, W. \u2014 4E \u2014 T.O.D. 03:07 TUE', 'UNKNOWN MALE \u2014 4E/8 \u2014 T.O.D. 03:07 WED', 'EMPTY', 'EMPTY', 'EMPTY', 'RESERVED'],
};
// (Wednesday: somebody has written a name on card 2, in pencil)
const cardsBody = (night) => MORTUARY_CARDS[night].map((c, i) => (i + 1) + '   ' + c + (night === 3 && i === 1 ? '\n> Peter' : '')).join('\n');
const padBody = (night) => PAD[night].map((p) => p.lines.map((l, i) => (p.underline.includes(i) ? '*' + l + '*' : l)).join('\n')).join('\n---\n');

const D = (id, where, title, style, body, text, more = {}) => ({
  id, where, title, style,
  body: Array.isArray(body) ? body.join('\n') : body,
  text,                                                    // the spec's wording, verbatim, in one piece
  quotes: Array.isArray(more.quotes) ? more.quotes : [text],
  ...more,
});

/**
 * Every readable thing on the ward. { id, title, body, style, text, quotes, where, from?, byNight? ... }
 *   title + body  what hud.showNote shows (body uses the reader's line markup: '# ' heading, '> ' handwriting, '---')
 *   style         'paper' | 'chart' | 'memo' | 'log' | 'notice' | 'sticky' | 'hand' (all known to hud.showNote)
 *   text, quotes  the spec's strings exactly, for props that print them (signs, bands, cards)
 *   from          first night it exists;  byNight: { n: body } where the content changes — use doc(id, night)
 */
export const DOCS = {
  'DOC-01': D('DOC-01', 'sticky note on locker 6', 'Locker 6', 'sticky',
    ['Locker 6 is yours.', "Tunic's a bit big, sorry.", "SO glad you're here.", 'D x'],
    "Locker 6 is yours. Tunic's a bit big, sorry. SO glad you're here. D x"),

  'DOC-02': D('DOC-02', 'Room 9 outer door', 'SIDE ROOM 9 \u2014 CLOSED.', 'notice',
    ['ASBESTOS-CONTAINING MATERIALS.', 'NO ENTRY.', 'Estates Dept.', '---', 'Closed three years ago this month.'],
    'SIDE ROOM 9 \u2014 CLOSED. ASBESTOS-CONTAINING MATERIALS. NO ENTRY. Estates Dept.',
    {
      quotes: ['SIDE ROOM 9 \u2014 CLOSED. ASBESTOS-CONTAINING MATERIALS. NO ENTRY. Estates Dept.', 'Closed three years ago this month.'],
      small: 'Closed three years ago this month.',
      lines: ['SIDE ROOM 9 \u2014 CLOSED.', 'ASBESTOS-CONTAINING MATERIALS.', 'NO ENTRY.', 'Estates Dept.'],
    }),

  'DOC-03': D('DOC-03', 'lift lobby notices', 'Notices', 'notice',
    ['NOROVIRUS.', 'MASKS MUST BE WORN ON ALL WARDS.', '---', 'LARKSPUR IS CLOSED TO ADMISSIONS', 'UNTIL SATURDAY.', '---',
      'LIFTS OUT OF ORDER SINCE MARCH.', 'USE STAIR A.'],
    '"NOROVIRUS. MASKS MUST BE WORN ON ALL WARDS." / "LARKSPUR IS CLOSED TO ADMISSIONS UNTIL SATURDAY." / "LIFTS OUT OF ORDER SINCE MARCH. USE STAIR A."',
    {
      quotes: ['NOROVIRUS. MASKS MUST BE WORN ON ALL WARDS.', 'LARKSPUR IS CLOSED TO ADMISSIONS UNTIL SATURDAY.',
        'LIFTS OUT OF ORDER SINCE MARCH. USE STAIR A.'],
      lines: ['NOROVIRUS. MASKS MUST BE WORN ON ALL WARDS.', 'LARKSPUR IS CLOSED TO ADMISSIONS UNTIL SATURDAY.',
        'LIFTS OUT OF ORDER SINCE MARCH. USE STAIR A.'],
    }),

  'DOC-04': D('DOC-04', 'corkboard photo', 'Photograph', 'paper',
    ['A faded snapshot.', '', '> Ro, Gid and our Dani. Christmas on Larkspur.'],
    'Ro, Gid and our Dani. Christmas on Larkspur.',
    { look: 'a faded snapshot.', caption: 'Ro, Gid and our Dani. Christmas on Larkspur.' }),

  'DOC-05': D('DOC-05', 'corkboard', 'MORTALITY REVIEW \u2014 NOTICE TO NIGHT STAFF', 'memo',
    ['An external review of out-of-hours deaths on Larkspur Ward will begin on Monday.',
      'Door-access logs and medicines-fridge logs for the last six weeks will be audited.',
      'All night staff, including bank staff, will be interviewed.',
      'Please do not discuss with patients or relatives.'],
    'An external review of out-of-hours deaths on Larkspur Ward will begin on Monday. Door-access logs and medicines-fridge logs for the last six weeks will be audited. All night staff, including bank staff, will be interviewed. Please do not discuss with patients or relatives.',
    { from: 2 }),

  'DOC-06': D('DOC-06', 'drug fridge log', FRIDGE_LOG.title, 'log', fridgeLogBody(3),
    'DRUG FRIDGE \u2014 NIGHT CHECK. Nine rows over five weeks, each 4\u00b0C, Actrapid 21, 20, 19, 18, 17, 16, 15, 14, 13, initials C.W. in a neat upright hand. Then MON 12 C.W. / TUE 11 C.W. / WED 10 C.W. in your scrawl.',
    {
      rendered: true,       // `text` describes the sheet; `body` is the sheet itself
      earlierFrom: 3,       // the earlier rows are readable from Night 3
      byNight: { 1: fridgeLogBody(1), 2: fridgeLogBody(2), 3: fridgeLogBody(3), 4: fridgeLogBody(4), 5: fridgeLogBody(5) },
    }),

  'DOC-07': D('DOC-07', 'bank staff sheet, station counter', 'BANK STAFF, NIGHTS, LARKSPUR.', 'memo',
    ['WREN C. (HCA).', '', 'Wk 1: Tue, Fri.', 'Wk 2: Mon, Thu.', 'Wk 3: Wed, Sat.', 'Wk 4: Tue, Sun.', 'Wk 5: Fri.',
      'Wk 6: Mon\u2013Fri.', '', 'Authorised: D. Marsh, S/N.'],
    'BANK STAFF, NIGHTS, LARKSPUR. WREN C. (HCA). Wk 1: Tue, Fri. Wk 2: Mon, Thu. Wk 3: Wed, Sat. Wk 4: Tue, Sun. Wk 5: Fri. Wk 6: Mon\u2013Fri. Authorised: D. Marsh, S/N.',
    { from: 3, thought: 'N3-17' }),

  'DOC-08': D('DOC-08', "Edie's obs chart", 'Obs chart \u2014 Bed 2', 'chart',
    ['{{21:30 settled, C.W.}}', '{{03:00 asleep, comfortable, C.W.}}'],
    '21:30 settled, C.W. / 03:00 asleep, comfortable, C.W.',
    { from: 3, to: 3, rows: ['21:30 settled, C.W.', '03:00 asleep, comfortable, C.W.'], thought: 'N3-08' }),

  'DOC-09': D('DOC-09', "Okoro's pad", "Mr. Okoro's pad", 'hand', padBody(1),
    'N1 THANK YOU. N2 WHERE IS WALTER / NO / NIGHT. N3 3.07 / EVERY NIGHT. N4 ASK HER / WHY YOU. N5 GO HOME / GO HOME / NOW, then BETTER ASLEEP.',
    { quotes: [], pages: PAD, byNight: { 1: padBody(1), 2: padBody(2), 3: padBody(3), 4: padBody(4), 5: padBody(5) } }),

  'DOC-10': D('DOC-10', "Relatives' Room leaflet", 'WHEN SOMEONE DIES.', 'paper',
    ['Most deaths on our wards are peaceful and expected.', 'Staff will be with your relative.',
      'You will be telephoned at any hour, unless you have asked us not to.'],
    'WHEN SOMEONE DIES. Most deaths on our wards are peaceful and expected. Staff will be with your relative. You will be telephoned at any hour, unless you have asked us not to.'),

  'DOC-11': D('DOC-11', "Aggie's crossword margin", 'In the margin of the crossword', 'hand',
    ['Mon 5. Tue 4. Wed 3. Thu 2.', 'I can count.', "If I'm a gap on Friday, somebody count me.", 'A. Bell.'],
    "Mon 5. Tue 4. Wed 3. Thu 2. I can count. If I'm a gap on Friday, somebody count me. A. Bell.",
    { from: 5 }),

  'DOC-12': D('DOC-12', 'mortuary drawer cards', 'Drawer cards', 'notice', cardsBody(2),
    'N2: 1 "PYM, W. \u2014 4E \u2014 T.O.D. 03:07 TUE"; 2\u20135 "EMPTY"; 6 "RESERVED". N3: 2 "UNKNOWN MALE \u2014 4E/8 \u2014 T.O.D. 03:07 WED".',
    {
      from: 2, to: 3, thought: 'N2-19',
      quotes: ['PYM, W. \u2014 4E \u2014 T.O.D. 03:07 TUE', 'EMPTY', 'RESERVED', 'UNKNOWN MALE \u2014 4E/8 \u2014 T.O.D. 03:07 WED'],
      cards: MORTUARY_CARDS,
      byNight: { 2: cardsBody(2), 3: cardsBody(3) },
    }),

  'DOC-13': D('DOC-13', 'mortuary clipboard header', 'FRIDGE TEMPS, NIGHTS.', 'log',
    ["Porter's job.", '> (HCA to cover this week. G.M.)'],
    "FRIDGE TEMPS, NIGHTS. Porter's job. (HCA to cover this week. G.M.)",
    { from: 2 }),

  'DOC-14': D('DOC-14', 'speed-dial card (station phone)', 'Speed dial', 'paper',
    ['Switchboard 0.', 'Security 222.', 'Porter 217.', 'D. MARSH (mob) 1.', 'Side Rm 9 \u2014 disconnected.'],
    'Switchboard 0. Security 222. Porter 217. D. MARSH (mob) 1. Side Rm 9 \u2014 disconnected.',
    { dial: { switchboard: '0', security: '222', porter: '217', dani: '1' } }),

  'DOC-15': D('DOC-15', 'wristband (ending)', 'Patient wristband', 'notice',
    ['WREN, CASEY \u2014 LARKSPUR 4E \u2014 BED 9 \u2014 printed MON 21:04'],
    'WREN, CASEY \u2014 LARKSPUR 4E \u2014 BED 9 \u2014 printed MON 21:04',
    { lines: ['WREN, CASEY', 'LARKSPUR 4E', 'BED 9', 'printed MON 21:04'] }),

  'DOC-16': D('DOC-16', 'Stair B door', 'STAIR B', 'notice',
    ['FIRE EXIT \u2014 STAIR B \u2014 PUSH BAR TO OPEN \u2014 THIS DOOR IS ALARMED'],
    'FIRE EXIT \u2014 STAIR B \u2014 PUSH BAR TO OPEN \u2014 THIS DOOR IS ALARMED',
    { lines: ['FIRE EXIT', 'STAIR B', 'PUSH BAR TO OPEN', 'THIS DOOR IS ALARMED'] }),

  'DOC-17': D('DOC-17', "Relatives' Room door plate", "RELATIVES' ROOM", 'notice',
    ['(formerly Bed 7)'],
    "RELATIVES' ROOM (formerly Bed 7)",
    { lines: ["RELATIVES' ROOM", '(formerly Bed 7)'] }),

  'DOC-18': D('DOC-18', 'folder on the treatment-room counter, page 1', 'REVIEW DATA, DRAFT', 'paper',
    ['Night deaths, Larkspur, last five weeks: 9.', 'Expected: 2.', 'All recorded between 03:00 and 03:15.',
      'Access log shows one badge at Side Room 9 on each date.', 'Holder: bank HCA, to be interviewed Monday.'],
    'Night deaths, Larkspur, last five weeks: 9. Expected: 2. All recorded between 03:00 and 03:15. Access log shows one badge at Side Room 9 on each date. Holder: bank HCA, to be interviewed Monday.',
    { from: 5, page: 1, next: 'DOC-19' }),

  'DOC-19': D('DOC-19', 'same folder, page 2', 'DEATH SUMMARY', 'paper',
    ['MARSH, Rosa.', 'Ward domestic, Hollowmere, 22 years.', 'Died Side Room 9, Larkspur, 03:07.',
      'Husband (G. Marsh, porter) present.', 'Note by night staff: syringe driver found emptied ahead of schedule.',
      "Husband states he 'couldn't watch any more'.", 'No further action.', "Room closed at family's request."],
    "MARSH, Rosa. Ward domestic, Hollowmere, 22 years. Died Side Room 9, Larkspur, 03:07. Husband (G. Marsh, porter) present. Note by night staff: syringe driver found emptied ahead of schedule. Husband states he 'couldn't watch any more'. No further action. Room closed at family's request.",
    { from: 5, page: 2, prev: 'DOC-18' }),
};

/** The review folder on the treatment-room counter (N5), page by page. */
export const FOLDER = ['DOC-18', 'DOC-19'];

/**
 * A document ready for hud.showNote: doc('DOC-06', 3) → { id, title, body, style }. Night variants (fridge log,
 * pad, drawer cards) are resolved; unknown ids give null.
 */
export function doc(id, night) {
  const d = Object.prototype.hasOwnProperty.call(DOCS, id) ? DOCS[id] : null;
  if (!d) return null;
  let body = d.body;
  if (d.byNight && night != null) {
    const keys = Object.keys(d.byNight).map(Number).sort((a, b) => a - b);
    let k = keys[0];
    for (const c of keys) if (c <= nightOf(night)) k = c;
    body = d.byNight[k];
  }
  return { id: d.id, title: d.title, body, style: d.style };
}

/** Look texts: a small centred thought when the player examines something. */
export const LOOKS = {
  mint: 'Not yours.',                                          // a mint on a patient's table
  bed8Locker: 'Bare. Not even a carrier bag.',                 // N1
  pymLocker: 'His teeth, in the cup. His mint, still wrapped.',   // N2
  room8Mattress: 'A medal on a chain. St. Christopher.',       // N3, under the mattress
  bed2Curtain: 'Too flat. Too neat. Two pillows.',             // N3, behind the curtain
  bath: 'Full to the brim and still running. Nobody in it. A folded towel. A mint on the edge.',   // N4
  aggieTable: 'Her cup. Still full.',                          // N4 morning
  airlockCoat: "A woman's coat. Good wool. Nobody's worn it in years.",
  stairBGap: 'A bike chain. New.',                             // chase
};

/* ====================================================================== G11: objectives */

/** Objective strings per night, in the order they appear. null = no objective shown. '{n}' is the count left. */
export const OBJECTIVES = {
  1: ['Clock in.', 'Meet Dani at the board.', 'Obs round: {n} left.', 'Drug fridge: check, count, sign.',
    'Take the blue tray to Dani.', 'Black lid: Bed 1.', "Edie's bell. Walk her back to bed.", 'Tea at three.',
    'Switch the lights to day.', 'Clock out.', 'Go home.'],
  2: ['Clock in.', 'Meet Dani at the board.', 'Strip Bed 1.', "Put Mr. Pym's things in the bottom drawer.",
    'Obs round: {n} left.', 'Drug fridge: check, count, sign.', 'Take the blue tray to Dani.', 'Black lid: Bed 8.',
    'Mortuary: sign the fridge log.', 'Go back up.', 'Tea at three. Fetch the biscuits.', 'Take the biscuits to Dani.',
    'Switch the lights to day.', 'Clock out.', 'Go home.'],
  3: ['Clock in.', 'Meet Dani at the board.', 'Obs round: {n} left.', 'Drug fridge: check, count, sign.',
    'Take the blue tray to Dani.', 'Black lid: Bed 2.', 'Mortuary: sign the fridge log.', 'Go back up.',
    'Clean Room 8: strip, wipe, mop.', 'Wash your hands.', 'Go with Dani.', 'Switch the lights to day.', 'Clock out.',
    'Go home.'],
  4: ['Clock in.', 'Meet Dani at the board.', 'Obs round: {n} left.', 'Turn off the bath.', 'Answer the phone.',
    'Drug fridge: check, count, sign.', 'Take the blue tray to Dani.', 'Black lid: Bed 6.', 'Get Aggie into bed.',
    'Tea at three.', 'Keep your promise.', 'Ring Dani.', 'Cancel the bell.', 'Wait in the staff room.',
    'Switch the lights to day.', 'Clock out.', 'Go home.'],
  5: ['Clock in.', 'Meet Dani at the board.', 'Black lid: Bed 4.', 'Strip Bed 6.',
    "Put Aggie's things in the bottom drawer.", 'Drug fridge: check, count, sign.', 'Find Dani.', 'Go with Dani.',
    null, 'RUN.', 'Get off the ward.', 'Stair A. The way you came in.', 'Call for help.', null],
};

/** The same strings by name (functions where a number goes in). */
export const OBJ = {
  clockIn: 'Clock in.',
  meetDani: 'Meet Dani at the board.',
  obs: (n) => 'Obs round: {n} left.'.replace('{n}', n),
  fridge: 'Drug fridge: check, count, sign.',
  tray: 'Take the blue tray to Dani.',
  blackLid: (bed) => 'Black lid: Bed ' + bed + '.',
  blackLidBed: { 1: 1, 2: 8, 3: 2, 4: 6, 5: 4 },          // night → the bed the black lid goes to
  ediesBell: "Edie's bell. Walk her back to bed.",
  tea: 'Tea at three.',
  teaBiscuits: 'Tea at three. Fetch the biscuits.',
  biscuits: 'Take the biscuits to Dani.',
  lights: 'Switch the lights to day.',
  clockOut: 'Clock out.',
  goHome: 'Go home.',
  stripBed: (bed) => 'Strip Bed ' + bed + '.',
  pymThings: "Put Mr. Pym's things in the bottom drawer.",
  aggieThings: "Put Aggie's things in the bottom drawer.",
  mortuary: 'Mortuary: sign the fridge log.',
  backUp: 'Go back up.',
  backToStation: 'Back to the station.',
  standUp: 'Stand up.',                    // after tea, if the player stays seated (spec I rule 6)
  cleanRoom8: 'Clean Room 8: strip, wipe, mop.',
  washHands: 'Wash your hands.',
  goWithDani: 'Go with Dani.',
  goIn: 'Go in.',
  bath: 'Turn off the bath.',
  phone: 'Answer the phone.',
  aggieBed: 'Get Aggie into bed.',
  promise: 'Keep your promise.',
  ringDani: 'Ring Dani.',
  cancelBell: 'Cancel the bell.',
  waitStaffRoom: 'Wait in the staff room.',
  findDani: 'Find Dani.',
  run: 'RUN.',
  offWard: 'Get off the ward.',
  stairA: 'Stair A. The way you came in.',
  help: 'Call for help.',
};

/* ====================================================================== G12: prompts, special strings, cards */

/** Interaction prompts, in the spec's order. */
export const PROMPT_LIST = [
  'Tap badge', 'Read', 'Talk', 'Take obs (hold)', 'Sign chart', 'Open', 'Close', 'Count vials', 'Sign log', 'Take blue tray',
  'Put down tray', 'Give cup', 'Leave cup', 'Strip bed (hold)', 'Take', 'Put in drawer', 'Take her arm', 'Tuck her in (hold)',
  'Sit down', 'Stand up', 'Take biscuits', 'Call lift', 'B', '4', 'Sign log (hold)', 'Wipe', 'Mop (hold)', 'Wash hands (hold)',
  'Turn off tap', 'Answer', 'Ring Dani', 'Cancel bell', 'Open curtain', 'Hide', 'Come out', 'Listen', 'Switch lights to day',
  'Clock out', 'Go home', 'Push (hold)', 'Call for help (hold)', 'Call bell',
  'Put your ear to the wall (hold)', 'Bang on the wall (hold)', 'Give it back (hold)', 'Nod (hold)', 'Take her hand (hold)',
  'Take his hand (hold)', 'Give her your hand (hold)', 'Cancel (hold)', 'Take it', 'Squeeze her hand (hold)',
];

/** The same prompts by name. */
export const PROMPTS = {
  tapBadge: 'Tap badge', read: 'Read', talk: 'Talk', takeObs: 'Take obs (hold)', signChart: 'Sign chart', open: 'Open',
  close: 'Close', countVials: 'Count vials', signLog: 'Sign log', takeTray: 'Take blue tray', putDownTray: 'Put down tray',
  giveCup: 'Give cup', leaveCup: 'Leave cup', stripBed: 'Strip bed (hold)', take: 'Take', putInDrawer: 'Put in drawer',
  takeArm: 'Take her arm', tuckIn: 'Tuck her in (hold)', sitDown: 'Sit down', standUp: 'Stand up',
  takeBiscuits: 'Take biscuits', callLift: 'Call lift', liftB: 'B', lift4: '4', signLogHold: 'Sign log (hold)', wipe: 'Wipe',
  mop: 'Mop (hold)', washHands: 'Wash hands (hold)', turnOffTap: 'Turn off tap', answer: 'Answer', ringDani: 'Ring Dani',
  cancelBell: 'Cancel bell', openCurtain: 'Open curtain', hide: 'Hide', comeOut: 'Come out', listen: 'Listen',
  lightsToDay: 'Switch lights to day', clockOut: 'Clock out', goHome: 'Go home', push: 'Push (hold)',
  callForHelp: 'Call for help (hold)', callBell: 'Call bell',
  // contract 6: hands
  earToWall: 'Put your ear to the wall (hold)', bangWall: 'Bang on the wall (hold)', giveBack: 'Give it back (hold)',
  nod: 'Nod (hold)', takeHerHand: 'Take her hand (hold)', takeHisHand: 'Take his hand (hold)',
  giveHand: 'Give her your hand (hold)', cancelHold: 'Cancel (hold)', takeIt: 'Take it', squeezeHand: 'Squeeze her hand (hold)',
};

/** Prompts and refusals that belong to one door or one thing. */
export const SPECIAL = {
  r9OuterLocked: 'Locked. (Good.)',                   // Room 9 outer door, locked; secondary prompt: r9Listen
  r9Listen: 'Listen',
  r9OuterWindow: 'Dani said not to.',                 // unlocked window, first interact
  r9OuterOpenAnyway: 'Open it anyway (hold)',         // ... then this
  r9InnerEarly: 'Dont. (hold)',                       // inner door, N2–N4
  r9InnerN5: 'Go in there. (hold)',                   // inner door, N5
  r9OuterAirlock: "Dani's in the way.",               // outer door from the airlock, N5
  wardDoorsShift: "You're on shift till seven.",      // ward doors, N1–N3 and the N5 shift
  wardDoorsN4: "And go where? Your things are at Dani's.",
  liftNotTasked: "Dani hasn't sent you down there.",  // bed lift when not tasked
  liftChase: 'Key switch is off. Dani has the key.',  // bed lift, chase
  stairB: 'Alarmed. Fire exit only.',                 // Stair B, N1–N4
  drawer6: "RESERVED. It's locked.",                  // mortuary drawer 6
  aggieCup: "She won't take it.",                     // Aggie's cup, N4
};

/** Ward-door refusal for a night (during the shift). */
export const wardDoorText = (night) => (nightOf(night) === 4 ? SPECIAL.wardDoorsN4 : SPECIAL.wardDoorsShift);

/** Signs that are hung or lit during the game (not documents). */
export const SIGNS = {
  room8Settled: 'DO NOT DISTURB \u2014 SETTLED',      // hung on Room 8's door from 03:07 on Night 2
  callBell: 'CALL BELL',                              // the only button in Bed 9
};

/** First-time tutorial cards (touch wording, as designed). `run` is shown at "RUN." on Night 5 only. */
export const TUTORIAL = {
  move: 'Left thumb: move. Right thumb: look.',
  torch: 'TORCH: light.',
  lamps: "Lamps above the doors show where you're needed.",
  run: 'RUN: hold to run. Running drains stamina.',
};

/** NOT IN THE SPEC — the same four cards reworded for keyboard and mouse, where "left thumb" would be wrong. */
export const TUTORIAL_DESKTOP = {
  move: 'WASD: move. Mouse: look.',
  torch: 'F: torch.',
  lamps: TUTORIAL.lamps,
  run: 'SHIFT: hold to run. Running drains stamina.',
};

/** Title screen and settings wording. */
export const MENU = { title: TITLE, clockIn: 'Clock in', settings: 'Settings' };
export const SETTINGS_TEXT = {
  items: ['subtitle size', 'look sensitivity', 'invert look', 'reduce flashes', 'vibration', 'waypoint diamonds'],
  reduceFlashesHint: 'softens lightning, flicker and the blackout',
};

/* ====================================================================== F1 / F2: the endings */

/** The newspaper clipping (hud.showClipping({ headline, body })). */
export const CLIPPING = {
  headline: 'SO-CALLED "ANGEL OF LARKSPUR" LINKED TO 14 DEATHS',
  body: 'A healthcare assistant found dead in a disused side room at Hollowmere General on Sunday is believed to have been responsible for the deaths of fourteen patients in five weeks. Casey Wren, 26, had previously been dismissed from a care home after a resident died. Door records placed Wren\'s badge at the room at 03:07 on every night a patient died. "I got Casey that job," said a colleague. "I\'ll never forgive myself." The hospital\'s review closed on Monday afternoon.',
};

/** F-02 variants: which one line Dani says at the catch. */
export const CATCH_LINES = {
  beforeCall: 'F-02a',      // caught before the phone call
  afterCall: 'F-02b',       // caught after it
  stoodStill: 'F-02c',      // stood still in Room 9
  refused: 'F-02d',         // refused to go with Dani
};

/** Early ending: Gideon's (and Aggie's) lines by night, then Dani's from the airlock. */
export const EARLY_LINES = { 2: ['F2-01'], 3: ['F2-02'], 4: ['F2-03', 'F2-04'], dani: ['F2-05', 'F2-06'] };

/**
 * Ending screens, shaped for hud.showEnding({ id, title, lines, sub, buttons: [{ label, action }] }).
 *   ENDING_TEXT.main          F1 "Bed 9": the title card with the new starter's clock-in beneath it (terminal type),
 *                             plus .terminal (types on black first) and .clipping (hud.showClipping)
 *   ENDING_TEXT.early(night)  F2 "You went in there" (nights 2-4): the terminal lines, then the text on black
 * Button actions: 'again' (restart Night 1), 'retry' (that night, at clock-in), 'title'.
 */
export const ENDING_TEXT = {
  main: {
    id: 'bed9',
    name: 'Bed 9',
    terminal: TERMINAL.ending,
    clipping: CLIPPING,
    title: TITLE,
    sub: '',
    newStarter: 'NEW STARTER   CLOCK IN   SAT 20:47   SHIFTS THIS PERIOD: 10',
    lines: [{ text: 'NEW STARTER   CLOCK IN   SAT 20:47   SHIFTS THIS PERIOD: 10', terminal: true }],
    buttons: [{ label: 'Clock in again', action: 'again' }, { label: 'Title', action: 'title' }],
    callBell: SIGNS.callBell,
  },
  early(night) {
    const n = Math.min(4, Math.max(2, nightOf(night)));
    const terminal = TERMINAL.early(n);
    const found = 'Casey Wren was found in Side Room 9 with a syringe in their hand. The review closed in an afternoon.';
    const headline = 'YOU WENT IN THERE.';
    const nightLine = 'Night ' + n + ' of 5.';
    const last = 'It was always going to be Friday. You only made it sooner.';
    return {
      id: 'early',
      name: 'You went in there',
      night: n,
      title: '',
      sub: '',
      terminal, found, headline, nightLine, last,
      lines: [...terminal.map((text) => ({ text, terminal: true })), '', found, '', { text: headline + ' ' + nightLine, strong: true }, last],
      buttons: [{ label: 'Retry Night ' + n, action: 'retry' }, { label: 'Title', action: 'title' }],
    };
  },
};
