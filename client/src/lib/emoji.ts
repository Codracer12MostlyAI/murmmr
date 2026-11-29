// Curated unicode emoji with search keywords. Format per entry: "emoji name keywords…"
const RAW: Record<string, string> = {
  Smileys: `😀 grinning smile happy|😃 smiley happy|😄 smile happy joy|😁 grin|😆 laughing lol|😅 sweat_smile relief|🤣 rofl rolling laugh|😂 joy tears laugh|🙂 slight_smile|🙃 upside_down|😉 wink|😊 blush happy|😇 innocent angel|🥰 smiling_hearts love|😍 heart_eyes love|🤩 star_struck wow|😘 kiss|😋 yum tasty|😛 tongue|😜 wink_tongue crazy|🤪 zany crazy|😝 squint_tongue|🤑 money_mouth|🤗 hug|🤭 hand_over_mouth oops|🤫 shush quiet|🤔 thinking hmm|🤐 zipper_mouth|🤨 raised_eyebrow sus|😐 neutral meh|😑 expressionless|😶 no_mouth|😏 smirk|😒 unamused|🙄 eye_roll|😬 grimace awkward|😌 relieved|😔 pensive sad|😪 sleepy|🤤 drool|😴 sleeping zzz|😷 mask sick|🤒 thermometer sick|🤕 bandage hurt|🤢 nauseated|🤮 vomit|🥵 hot|🥶 cold freezing|🥴 woozy|😵 dizzy|🤯 mind_blown exploding|🤠 cowboy|🥳 party celebrate|😎 sunglasses cool|🤓 nerd|🧐 monocle|😕 confused|😟 worried|🙁 frown|😮 open_mouth wow|😯 hushed|😲 astonished shocked|😳 flushed|🥺 pleading puppy|😦 frowning|😧 anguished|😨 fearful|😰 anxious_sweat|😥 sad_relieved|😢 cry sad|😭 sob crying|😱 scream|😖 confounded|😣 persevere|😞 disappointed|😓 sweat|😩 weary|😫 tired|🥱 yawn|😤 triumph huff|😡 rage angry|😠 angry|🤬 cursing|😈 smiling_imp devil|👿 imp|💀 skull dead|☠️ skull_crossbones|💩 poop|🤡 clown|👹 ogre|👻 ghost|👽 alien|🤖 robot|😺 smiley_cat|😸 grin_cat|😹 joy_cat|😻 heart_eyes_cat|😼 smirk_cat|🙀 scream_cat|😿 crying_cat`,
  People: `👋 wave hello hi|🤚 raised_back_hand|✋ raised_hand high_five|🖖 vulcan|👌 ok_hand|🤌 pinched_fingers|🤏 pinch small|✌️ victory peace|🤞 crossed_fingers luck|🤟 love_you|🤘 rock_on metal|🤙 call_me|👈 point_left|👉 point_right|👆 point_up|👇 point_down|☝️ index_up|👍 thumbsup like yes +1|👎 thumbsdown dislike no -1|✊ fist|👊 punch fist_bump|🤛 left_fist|🤜 right_fist|👏 clap applause|🙌 raised_hands hooray|👐 open_hands|🤲 palms_up|🤝 handshake deal|🙏 pray thanks please|✍️ writing|💅 nail_care|💪 muscle strong flex|🧠 brain smart|👀 eyes look|👁️ eye|👅 tongue|👄 lips|👶 baby|🧒 child|👦 boy|👧 girl|🧑 person|👱 blond|👨 man|👩 woman|🧓 older_person|👴 old_man|👵 old_woman|🙍 frowning_person|🙎 pouting_person|🙅 no_gesture|🙆 ok_gesture|💁 tipping_hand|🙋 raising_hand|🧏 deaf_person|🙇 bow|🤦 facepalm|🤷 shrug|🧑‍💻 technologist coder|🧑‍🎨 artist|🧑‍🚀 astronaut|🧑‍🍳 cook|🦸 superhero|🧙 mage wizard|🧛 vampire|🧟 zombie|🧞 genie|🕺 dancing_man|💃 dancer|👯 dancers|🏃 running|🚶 walking`,
  Nature: `🐶 dog|🐱 cat|🐭 mouse|🐹 hamster|🐰 rabbit bunny|🦊 fox|🐻 bear|🐼 panda|🐨 koala|🐯 tiger|🦁 lion|🐮 cow|🐷 pig|🐸 frog|🐵 monkey|🙈 see_no_evil|🙉 hear_no_evil|🙊 speak_no_evil|🐔 chicken|🐧 penguin|🐦 bird|🐤 chick|🦆 duck|🦅 eagle|🦉 owl|🦇 bat|🐺 wolf|🐗 boar|🐴 horse|🦄 unicorn|🐝 bee|🐛 bug|🦋 butterfly|🐌 snail|🐞 ladybug|🐢 turtle|🐍 snake|🦖 t_rex dinosaur|🐙 octopus|🦑 squid|🦀 crab|🐠 tropical_fish|🐬 dolphin|🐳 whale|🦈 shark|🐊 crocodile|🦓 zebra|🦒 giraffe|🐘 elephant|🦔 hedgehog|🐾 paw_prints|🌵 cactus|🎄 christmas_tree|🌲 evergreen|🌳 tree|🌴 palm_tree|🌱 seedling|🌿 herb|🍀 four_leaf_clover luck|🍁 maple_leaf|🍂 fallen_leaf autumn|🍄 mushroom|🌷 tulip|🌹 rose|🌺 hibiscus|🌸 cherry_blossom|🌼 blossom|🌻 sunflower|🌞 sun_face|🌝 full_moon_face|🌚 new_moon_face|🌙 crescent_moon|⭐ star|🌟 glowing_star|✨ sparkles|⚡ zap lightning|🔥 fire lit hot|🌈 rainbow|☀️ sunny|⛅ partly_sunny|☁️ cloud|🌧️ rain|⛈️ storm|❄️ snowflake|☃️ snowman|🌊 wave ocean|💧 droplet`,
  Food: `🍏 green_apple|🍎 apple|🍐 pear|🍊 orange|🍋 lemon|🍌 banana|🍉 watermelon|🍇 grapes|🍓 strawberry|🫐 blueberries|🍒 cherries|🍑 peach|🥭 mango|🍍 pineapple|🥥 coconut|🥝 kiwi|🍅 tomato|🥑 avocado|🍆 eggplant|🥔 potato|🥕 carrot|🌽 corn|🌶️ hot_pepper spicy|🥦 broccoli|🍞 bread|🥐 croissant|🥯 bagel|🧀 cheese|🥚 egg|🍳 cooking|🥞 pancakes|🧇 waffle|🥓 bacon|🍗 poultry_leg|🍖 meat|🌭 hotdog|🍔 burger|🍟 fries|🍕 pizza|🥪 sandwich|🌮 taco|🌯 burrito|🥗 salad|🍝 spaghetti|🍜 ramen|🍲 stew|🍛 curry|🍣 sushi|🍱 bento|🥟 dumpling|🍤 shrimp|🍚 rice|🍙 rice_ball|🍦 ice_cream|🍩 doughnut|🍪 cookie|🎂 birthday cake|🍰 cake|🧁 cupcake|🍫 chocolate|🍬 candy|🍭 lollipop|🍿 popcorn|🥤 cup_straw|🧋 bubble_tea boba|☕ coffee|🍵 tea|🍺 beer|🍻 beers cheers|🥂 champagne_glass toast|🍷 wine|🍸 cocktail|🍹 tropical_drink|🧃 juice|🥛 milk`,
  Activities: `⚽ soccer|🏀 basketball|🏈 football|⚾ baseball|🎾 tennis|🏐 volleyball|🏉 rugby|🎱 8ball pool|🏓 ping_pong|🏸 badminton|🥅 goal|⛳ golf|🏹 bow_arrow|🎣 fishing|🥊 boxing|🥋 martial_arts|🛹 skateboard|⛸️ ice_skate|🎿 ski|🏆 trophy win|🥇 first_place gold|🥈 second_place|🥉 third_place|🏅 medal|🎖️ military_medal|🎫 ticket|🎪 circus|🎭 performing_arts|🎨 art palette|🎬 clapper movie|🎤 microphone sing|🎧 headphones|🎼 score music|🎹 piano|🥁 drum|🎷 saxophone|🎺 trumpet|🎸 guitar|🎻 violin|🎲 dice game|♟️ chess|🎯 dart bullseye|🎳 bowling|🎮 video_game controller|🕹️ joystick|🧩 puzzle|🎉 tada party|🎊 confetti|🎈 balloon|🎁 gift present|🎀 ribbon|🪅 pinata|🎃 jack_o_lantern|🎆 fireworks|🎇 sparkler`,
  Travel: `🚗 car|🚕 taxi|🚌 bus|🏎️ race_car|🚓 police_car|🚑 ambulance|🚒 fire_engine|🚲 bike|🛵 scooter|🏍️ motorcycle|🚂 train|🚀 rocket launch ship|🛸 ufo|✈️ airplane|🚁 helicopter|⛵ sailboat|🚢 ship|⚓ anchor|🗺️ map|🧭 compass|🏔️ mountain_snow|⛰️ mountain|🌋 volcano|🏕️ camping|🏖️ beach|🏝️ island|🏠 house home|🏡 house_garden|🏢 office|🏰 castle|🗼 tower|🗽 statue_liberty|⛲ fountain|🎡 ferris_wheel|🎢 roller_coaster|🌃 night_city|🌆 dusk_city|🌉 bridge_night|🌌 milky_way|🌍 earth_africa|🌎 earth_americas|🌏 earth_asia|🪐 planet|🌠 shooting_star`,
  Objects: `⌚ watch|📱 phone|💻 laptop computer|⌨️ keyboard|🖥️ desktop|🖱️ mouse_computer|💾 floppy save|💿 cd|📷 camera|🎥 movie_camera|📺 tv|📻 radio|🎙️ studio_mic podcast|⏰ alarm|⌛ hourglass|💡 bulb idea|🔦 flashlight|🕯️ candle|💸 money_wings|💵 dollar|💰 moneybag|💳 credit_card|💎 gem diamond|⚖️ scales|🔧 wrench|🔨 hammer|🛠️ tools|⚙️ gear settings|🔩 nut_bolt|🧲 magnet|🔫 water_pistol|💣 bomb|🔪 knife|🛡️ shield|🔮 crystal_ball|🧿 nazar|💈 barber|🔭 telescope|🔬 microscope|💊 pill|💉 syringe|🧬 dna|🧪 test_tube|🌡️ thermometer|🧹 broom|🧻 roll_paper|🛁 bathtub|🔑 key|🗝️ old_key|🚪 door|🛋️ couch|🛏️ bed|🧸 teddy_bear|🖼️ frame_picture|🛍️ shopping|🛒 cart|✉️ envelope|📦 package|📝 memo note|📅 calendar|📌 pushpin pin|📎 paperclip|✂️ scissors|🔒 lock|🔓 unlock|📚 books|📖 book|🔗 link|📣 megaphone|🔔 bell|🔕 no_bell|🏷️ label`,
  Symbols: `❤️ heart love red|🧡 orange_heart|💛 yellow_heart|💚 green_heart|💙 blue_heart|💜 purple_heart|🖤 black_heart|🤍 white_heart|🤎 brown_heart|💔 broken_heart|❣️ heart_exclamation|💕 two_hearts|💞 revolving_hearts|💓 heartbeat|💗 growing_heart|💖 sparkling_heart|💘 cupid|💝 gift_heart|💟 heart_decoration|☮️ peace|✝️ cross|☯️ yin_yang|♈ aries|🔆 bright|💯 100 hundred perfect|💢 anger|💥 boom collision|💫 dizzy_star|💦 sweat_drops|💨 dash|🕳️ hole|💬 speech_balloon|💭 thought|🗯️ anger_bubble|💤 zzz|✅ white_check_mark done yes|☑️ ballot_check|✔️ check|❌ x no cross|❎ cross_mark_button|➕ plus|➖ minus|➗ divide|✖️ multiply|❓ question|❔ grey_question|❗ exclamation|‼️ double_exclamation|⁉️ interrobang|⚠️ warning|🚫 no_entry prohibited|⛔ no_entry_sign|🔞 underage|📵 no_phones|♻️ recycle|🔰 beginner|⭕ o circle|🟢 green_circle|🟡 yellow_circle|🔴 red_circle|🔵 blue_circle|🟣 purple_circle|⚫ black_circle|⚪ white_circle|🟥 red_square|🟩 green_square|🟦 blue_square|🔺 red_triangle|🔻 red_triangle_down|💠 diamond_dot|🔷 blue_diamond|▶️ play|⏸️ pause|⏹️ stop|⏺️ record|⏭️ next|🔀 shuffle|🔁 repeat|🔼 up_button|🔽 down_button|⬆️ up|⬇️ down|⬅️ left|➡️ right|↩️ return|🆗 ok|🆕 new|🆒 cool|🆓 free|🆘 sos|🔝 top|🔜 soon|™️ tm|©️ copyright|®️ registered`,
};

export interface EmojiEntry {
  char: string;
  name: string;
  keywords: string;
}

export const EMOJI_CATEGORIES: { name: string; icon: string; emojis: EmojiEntry[] }[] = Object.entries(RAW).map(([name, raw]) => ({
  name,
  icon: raw.trim().split(' ')[0],
  emojis: raw
    .trim()
    .split('|')
    .map((entry) => {
      const [char, emojiName, ...kw] = entry.trim().split(' ');
      return { char, name: emojiName, keywords: [emojiName, ...kw].join(' ') };
    }),
}));

export const ALL_EMOJI = EMOJI_CATEGORIES.flatMap((c) => c.emojis);

export function searchEmoji(query: string, limit = 50) {
  const q = query.toLowerCase().replace(/^:/, '');
  if (!q) return [];
  const starts = ALL_EMOJI.filter((e) => e.name.startsWith(q));
  const contains = ALL_EMOJI.filter((e) => !e.name.startsWith(q) && e.keywords.includes(q));
  return [...starts, ...contains].slice(0, limit);
}

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '😮', '🔥'];

/** Custom emoji reference used in reactions: "name:id". */
export function isCustomReaction(emoji: string) {
  return /^[A-Za-z0-9_]{2,32}:[a-z0-9]{10,40}$/.test(emoji);
}

export function customEmojiUrl(id: string) {
  return `/api/emojis/${id}`;
}
