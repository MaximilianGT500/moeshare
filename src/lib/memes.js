'use strict';

const crypto = require('crypto');

const FUN_STYLES = ['memes', 'uwu', 'doge', 'gaming', 'dev', 'slang', 'excuses', 'keysmash', 'kaomoji'];
const MAX_PHRASE = 80;
const MAX_PHRASES = 200;

const list = (text) => text.trim().split(/\s+/);
const pick = (items) => items[crypto.randomInt(items.length)];
const chance = (percent) => crypto.randomInt(100) < percent;

const PAWS = list(`
  paws blinks blinks-slowly stares waves beeps boops chirps meows purrs giggles smiles winks points squints yells
  blushes nods sneezes wiggles wags-tail tilts-head throws-glitter throws-confetti throws-snacks flops peeks
  wiggles-ears makes-biscuits does-a-little-dance scoots-closer pounces hops waddles rolls flaps-wings
`);
const AT = list(`
  you you you you your-cat your-screen your-file your-snacks your-keyboard your-coffee the-moon the-void your-homework
  the-ceiling your-toaster your-wifi the-fridge your-sandwich everyone the-wall your-playlist your-wallpaper your-houseplant
`);
const DOES = list(`
  boops nuzzles pats hugs steals guards adopts bonks borrows sniffs inspects protects naps-on sits-on curls-up-with hides
  forgets-about falls-asleep-on brings-back carefully-moves
`);
const THINGS = list(`
  your-snoot your-toaster your-fries your-blanket your-hoodie your-laptop your-cup your-socks your-cursor your-chair
  your-headphones your-pizza your-controller your-umbrella your-pillow your-notes your-cookies your-tabs your-plushie your-files
`);
const SOFTLY = list(`
  softly gently politely respectfully menacingly aggressively sleepily proudly quietly twice again at-3am in-binary
  in-lowercase for-no-reason with-both-paws uwu owo x3 rawr nya teehee hehe while-yawning in-slow-motion from-afar
`);
const NOTICES = list('notices-your-file notices-your-upload notices-your-link notices-your-pixels notices-you');

const VERY = list('such much very so many');
const WOW_NOUNS = list(`
  file upload pixel meme link screenshot cloud byte share internet server doggo snack bork zoom treat click megabyte
`);
const WOW = list(`
  wow amaze excite fluffy shiny fast smol chonky cozy sneaky brave crunchy important professional mystery sparkle hooman art
`);

const RANKS = list(`
  sleepy legendary cursed enchanted feral cozy chaotic speedy dramatic suspicious overpowered underleveled haunted radioactive
  polite ancient pixelated invisible caffeinated wholesome grumpy lucky unhinged tactical
`);
const CLASSES = list(`
  toaster-mage potato-knight cat-wizard sock-thief snack-goblin wifi-bard keyboard-paladin pigeon-druid coffee-cleric
  blanket-warrior banana-ninja duck-general cloud-ranger noodle-alchemist frog-prince chair-boss meme-merchant mouse-tamer
  spreadsheet-necromancer lamp-guardian
`);
const KEYS = list('f e x r t q space tab');
const PRESSES = list(`
  pay-respects upload pet-the-cat open-the-file respawn win skip-the-cutscene adopt-a-duck feed-the-server summon-snacks
  equip-hat dodge-monday turn-it-off-and-on-again
`);
const QUESTS = list(`
  one-more-round-at-4am rage-quit-in-the-tutorial afk-getting-snacks lag-spike-at-the-worst-time side-quest-accepted
  respawning-in-3-2-1 inventory-full-of-memes the-tutorial-was-the-final-boss lost-to-a-chicken stuck-behind-an-npc
  speedrun-any-percent-no-sleep skill-issue-detected controller-was-not-plugged-in friendly-fire-is-on quicksave-before-opening
  pause-the-online-game achievement-unlocked-clicked-a-link boss-music-starts-playing
`);

const JOKES = list(`
  works-on-my-machine it-was-dns-again have-you-tried-turning-it-off todo-fix-later fix-final-v2-really-final
  deployed-on-a-friday 404-coffee-not-found it-compiles-ship-it no-idea-why-this-works do-not-touch-this-file
  copied-from-the-internet the-bug-is-a-feature git-push-force-and-pray merge-conflict-with-myself rubber-duck-approved
  temporary-fix-from-2019 sudo-make-me-a-sandwich one-semicolon-is-missing production-is-my-test-server
`);
const OBJECTS = list(`
  coffee monday toaster semicolon banana cat duck pizza printer cable monitor pixel unicorn weekend deadline potato
  keyboard feature regex cache
`);
const BUGS = [
  (thing) => `undefined-is-not-a-${thing}`,
  (thing) => `null-${thing}-exception`,
  (thing) => `cannot-read-${thing}-of-undefined`,
  (thing) => `segfault-in-the-${thing}`,
  (thing) => `sudo-install-${thing}`,
  (thing) => `the-${thing}-has-no-tests`,
  (thing) => `refactored-the-${thing}-again`,
  (thing) => `error-418-${thing}-is-a-teapot`,
  (thing) => `while-true-${thing}`,
  (thing) => `${thing}-is-deprecated`,
];

const SLANG = {
  en: {
    whole: list(`
      no-cap-fr-fr lowkey-goated highkey-iconic rent-free-in-my-head understood-the-assignment main-character-energy
      its-giving-screenshot this-link-slaps side-eye-from-the-server touch-grass-after-this caught-in-4k tell-me-you-uploaded-this
      plot-twist-its-a-png chat-is-this-real let-him-cook ate-and-left-no-crumbs
    `),
    adjectives: list('cozy unhinged iconic chaotic silly feral elite delulu goofy crispy wholesome sus dramatic legendary'),
    nouns: list('goblin raccoon toaster screenshot meme link pixel hamster duck spreadsheet sandwich pigeon frog playlist'),
    endings: list('era energy moment arc vibes behavior core'),
    tails: list('fr no-cap ngl istg tbh bestie sheesh respectfully lowkey periodt'),
  },
  de: {
    whole: list(`
      digga-was-ist-das ehrenlos-aber-lustig wild-diese-datei safe-das-beste-heute lowkey-legendaer das-crazy
      gib-ihm uff-aber-okay ganz-dickes-kino das-ergibt-sinn-glaub-mir chef-das-ist-ein-link ich-kuendige-und-werde-ente
      kann-man-so-machen einfach-mal-hochgeladen wer-das-liest-ist-toll da-lachen-ja-die-huehner
    `),
    adjectives: list('wilde legendaere verpeilte chaotische gemuetliche dramatische stabile ehrenhafte freche muede epische schraege'),
    nouns: list('ente kartoffel gurke taube wurst nudel katze socke brezel giraffe gans kruemel tomate waschmaschine'),
    endings: list('energie aera vibes mentalitaet stimmung phase legende'),
    tails: list('safe digga ehrlich ohne-witz kein-scherz junge uff bruder sheesh'),
  },
};

const EXCUSES = {
  en: {
    who: list(`
      my-cat my-dog the-intern my-toaster the-wifi the-printer the-cloud my-alarm my-hamster the-moon my-neighbor the-elevator
      my-duck the-weather a-pigeon my-left-sock the-calendar my-plant
    `),
    did: list(`
      ate-it did-it sat-on-it deleted-it started-it hid-it sold-it approved-it said-it-was-fine fell-asleep-on-it unplugged-it
      traded-it-for-snacks told-me-to-click needed-a-break was-right-all-along pressed-the-button
    `),
    tails: list('i-swear again honestly this-time-for-real yesterday at-3am ask-anyone trust-me'),
  },
  de: {
    who: list(`
      die-katze der-hund der-praktikant mein-toaster das-wlan der-drucker die-cloud mein-wecker der-hamster der-mond
      mein-nachbar die-bahn das-wetter eine-taube meine-linke-socke der-kalender die-zimmerpflanze die-ente
    `),
    did: list(`
      hat-es-gefressen war-schuld hat-es-geloescht hat-angefangen wollte-das-so hat-draufgesessen hat-es-versteckt
      war-zu-schnell hat-es-mir-erlaubt ist-eingeschlafen hat-den-stecker-gezogen hat-es-gegen-kekse-getauscht
      brauchte-eine-pause hatte-recht hat-den-knopf-gedrueckt
    `),
    tails: list('ich-schwoere wirklich ehrlich diesmal-echt mal-wieder um-drei-uhr-nachts schon-gestern frag-sie-selbst'),
  },
};

const HOME_ROW = 'asdfghjkl';
const NEARBY = 'qwertyuiopzxcvbnm';

const FACES = Array.from(
  new Set(
    list(`
      ʕ•ᴥ•ʔ ʕ·ᴥ·ʔ ʕ￫ᴥ￩ʔ ʕ≧ᴥ≦ʔ ʕつ•ᴥ•ʔつ ʕ￣ᴥ￣ʔ ◕‿◕ ◕ᴗ◕ ◡‿◡ ಠ_ಠ ಥ_ಥ ಥ‿ಥ ◉_◉ ʘ‿ʘ ◔_◔ ˘ω˘ ≧◡≦ ≧ω≦ ๑•‿•๑ ๑˃ᴗ˂๑ •ω•
      •‿• ♥‿♥ ✿◠‿◠ ʚ◡̈ɞ ᵔᴥᵔ ᵔᴗᵔ ⊙ω⊙ ⊙_⊙ ￣ω￣ ￣▽￣ ┳━┳ ┻━┻ ᗒᗣᗕ ᕙ⇀‸↼ᕗ ᕦòᴥóᕤ ᓚᘏᗢ ᘛ⁐̤ᕐᐷ ₍ᐢ•ﻌ•ᐢ₎ ▼・ᴥ・▼
    `)
  )
);

const uwu = () => {
  if (chance(12)) return pick(NOTICES);
  return chance(65) ? `${pick(PAWS)}-at-${pick(AT)}` : `${pick(DOES)}-${pick(THINGS)}`;
};

const doge = () => {
  const first = pick(VERY);
  const second = pick(VERY.filter((word) => word !== first));
  const phrase = `${first}-${pick(WOW_NOUNS)}-${second}-${pick(WOW)}`;
  return chance(45) ? `${phrase}-wow` : phrase;
};

const gaming = () => {
  if (chance(30)) return pick(QUESTS);
  if (chance(35)) return `press-${pick(KEYS)}-to-${pick(PRESSES)}`;
  return `level-${crypto.randomInt(1, 100)}-${pick(RANKS)}-${pick(CLASSES)}`;
};

const dev = () => (chance(35) ? pick(JOKES) : pick(BUGS)(pick(OBJECTS)));

const slang = (language) => {
  const { whole, adjectives, nouns, endings } = SLANG[language] || SLANG.de;
  return chance(35) ? pick(whole) : `${pick(adjectives)}-${pick(nouns)}-${pick(endings)}`;
};

const excuses = (language) => {
  const { who, did } = EXCUSES[language] || EXCUSES.de;
  return `${pick(who)}-${pick(did)}`;
};

const MAKERS = { uwu, doge, gaming, dev, slang, excuses };
const TAILS = {
  uwu: () => SOFTLY,
  doge: () => ['wow', 'amaze', 'bork', 'plz', 'thx', 'very-link', 'no-regret'],
  gaming: () => ['gg', 'no-re', 'ez', 'round-2', 'new-game-plus', 'hard-mode', 'on-easy-mode', 'with-lag', 'afk'],
  dev: () => ['again', 'on-a-friday', 'at-3am', 'in-production', 'wont-fix', 'since-1999', 'exit-code-1', 'lgtm'],
  slang: (language) => (SLANG[language] || SLANG.de).tails,
  excuses: (language) => (EXCUSES[language] || EXCUSES.de).tails,
};
const MIX = ['uwu', 'uwu', 'uwu', 'doge', 'doge', 'gaming', 'gaming', 'dev', 'dev', 'slang'];

function keysmash(attempt) {
  const length = crypto.randomInt(10, 15) + Math.floor(attempt / 3);
  let text = pick(['a', 's', 'd', 'f', 'j', 'k', 'h']);
  while (text.length < length) {
    const letter = chance(88) ? pick(Array.from(HOME_ROW)) : pick(Array.from(NEARBY));
    if (letter !== text[text.length - 1]) text += letter;
  }
  return text;
}

const kaomoji = (attempt) => Array.from({ length: 3 + Math.floor(attempt / 3) }, () => pick(FACES)).join('');

function generate(style, { language = 'de', attempt = 0 } = {}) {
  if (style === 'keysmash') return keysmash(attempt);
  if (style === 'kaomoji') return kaomoji(attempt);
  const kind = MAKERS[style] ? style : pick(MIX);
  let text = MAKERS[kind](language);
  if (attempt >= 1 || chance(15)) text += `-${pick(TAILS[kind](language))}`;
  if (attempt >= 4) text += `-${crypto.randomInt(10, attempt >= 7 ? 100000 : 1000)}`;
  return text;
}

const ANIMALS = {
  de: list('katze hund ente fuchs igel otter panda waschbaer eule frosch hase biene wal pinguin alpaka maus robbe dachs'),
  en: list('cat dog duck fox hedgehog otter panda raccoon owl frog bunny bee whale penguin alpaca mouse seal badger'),
};
const NOUNS = {
  de: list('wolke keks laterne rakete tasse kissen brezel kaktus mond stern nebel gurke toaster socke ballon'),
  en: list('cloud cookie lantern rocket mug pillow pretzel cactus moon star fog pickle toaster sock balloon'),
};

const slugOf = (text) =>
  String(text || '')
    .normalize('NFC')
    .replace(/[/\\]+/g, '-')
    .replace(/[\u0000-\u001f\u007f?#%&"'<>|`^[\]{}]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');

function fill(phrase, { language = 'de', original = '' } = {}) {
  const words = NOUNS[language] || NOUNS.de;
  const animals = ANIMALS[language] || ANIMALS.de;
  const stem = String(original || '').replace(/\.[^.]{1,10}$/, '');
  const today = new Date().toISOString().slice(0, 10);
  return String(phrase).replace(/\{(zahl|number|tier|animal|wort|word|datum|date|name)\}/gi, (match, key) => {
    switch (key.toLowerCase()) {
      case 'zahl':
      case 'number':
        return String(crypto.randomInt(1, 1000));
      case 'tier':
      case 'animal':
        return pick(animals);
      case 'datum':
      case 'date':
        return today;
      case 'name':
        return slugOf(stem).slice(0, 40) || pick(words);
      default:
        return pick(words);
    }
  });
}

function cleanPhrase(value) {
  const text = String(value || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_PHRASE);
  return slugOf(text.replace(/\{\w+\}/g, 'x')) ? text : null;
}

function own(phrases, { attempt = 0, ...context } = {}) {
  const usable = (phrases || []).filter(Boolean);
  if (!usable.length) return null;
  const text = slugOf(fill(pick(usable), context)).slice(0, 120);
  if (!text) return null;
  return attempt >= 3 ? `${text}-${crypto.randomInt(2, attempt >= 7 ? 100000 : 100)}` : text;
}

module.exports = { FUN_STYLES, MAX_PHRASE, MAX_PHRASES, generate, own, cleanPhrase };
