// Central configuration (French edition: « Avent 2026 »). Edit freely; run `node scripts/budget.js` after changing
// tiers or the schedule.
// Scoring: no money in this edition. Each door is worth points by difficulty; hints take points off that door.
// Internally the engine still counts in whole units called "rappen" (1 unit = 1 point).

export const CONFIG = {
  year: 2026,
  month: 12,          // December
  firstDay: 1,
  lastDay: 25,
  timeZone: 'Europe/Zurich',

  // Points (integers). Hints cost points on that door; a door never goes below 0.
  hintCostRappen: 20,
  workOutHintRappen: 5,       // the cheaper "Which cell can I work out now?" hint (Yakazu, Astrogrid)
  expectedHintsPerDay: 0.3,   // used by the budget script only

  tiers: {
    'very-easy': { label: 'Très facile', rappen: 50 },
    'easy':      { label: 'Facile',      rappen: 100 },
    'medium':    { label: 'Moyen',       rappen: 150 },
    'hard':      { label: 'Difficile',   rappen: 200 },
    'very-hard': { label: 'Très difficile', rappen: 300 },
    'finale':    { label: 'Finale',      rappen: 500 },
  },

  // Default tier per day. A day's content file may override it with "tier".
  schedule: {
    1: 'very-easy',  2: 'easy',       3: 'medium',     4: 'very-easy',  5: 'medium',
    6: 'hard',       7: 'easy',       8: 'very-hard',  9: 'medium',     10: 'easy',
    11: 'hard',      12: 'medium',    13: 'medium',    14: 'easy',      15: 'medium',
    16: 'very-hard', 17: 'medium',    18: 'hard',      19: 'very-hard', 20: 'hard',
    21: 'very-easy', 22: 'hard',      23: 'hard',      24: 'very-hard', 25: 'finale',
  },

  // Show the "credit window closes at midnight" notice this many minutes before midnight.
  closingNoticeMinutes: 15,

  // Cheeky pop-up shown when he leaves the app during an unsolved puzzle and comes back.
  // A random line and a random close button are picked (never the same line twice in a row). Edit freely.
  // Lines marked unsearchableOnly are skipped on puzzles whose content file says "searchable": true
  // (answers that can be looked up online, e.g. a trivia quiz).
  awayMessages: {
    minAwaySeconds: 15,
    lines: [
      'Te revoilà. J’espère que tu n’as pas triché…',
      { text: 'Déjà de retour ? Bizarre, la réponse n’est pas sur Google.', unsearchableOnly: true },
      'Je vais faire comme si je ne t’avais pas vu partir.',
      'Tu viens d’appeler un ami ? Ce n’est pas un jeu télé.',
      'Le calendrier a remarqué ton absence.',
      'De retour de tes « recherches », je vois.',
      'Une victoire honnête a bien meilleur goût.',
      'Bon retour, détective. Tous les indices doivent venir d’ici.',
      'Maître Mélengeon voit tout. Enfin, presque.',
      'Ah, te voilà. L’énigme s’ennuyait de toi.',
    ],
    buttons: [
      'Je jure que je n’ai pas triché',
      'Croix de bois, croix de fer',
      'Promis, juré',
      'Jamais de la vie !',
      'Parole de scout',
      'Ma conscience est irréprochable',
      'Innocent jusqu’à preuve du contraire',
      'J’admirais juste la vue',
    ],
  },

  // Headline of the "door opened" screen. A day's content file can set its own with "doneTitle";
  // otherwise one of these is used (always the same one for a given door). *Asterisks* mark the italic part.
  doneTitles: [
    'Magnifiquement *joué.*',
    'Du travail *d’orfèvre.*',
    'Un génie digne des *lutins.*',
    'Le père Noël est *impressionné.*',
    'Les lutins sont *jaloux.*',
    'Plus futé que *Rudolph.*',
    'Cassé comme une *noix.*',
    'Joyeux *cerveau.*',
    'Eh bien, *bravo.*',
    'Des points *bien mérités.*',
    'Réussi, *évidemment.*',
    'Oh oh *oh-là-là.*',
  ],

  // Trusted time: the site's own Date header first, then this public API, then the device clock.
  timeApiUrl: 'https://timeapi.io/api/time/current/zone?timeZone=UTC',
  timeRequestTimeoutMs: 3000,
  timeResyncMinutes: 10,

  // SHA-256 of the preview secret. Change it with `node scripts/set-preview-secret.js`.
  previewSecretHash: '00560d37e5ded04799772cfb1ebbba88d379cf0e0f864ea571ea5472c564369e',

  // TEMPORARY, for building and testing together: every door opens, no countdown, and each
  // puzzle behaves as if it were its own day (credit and hints work). Progress is stored apart.
  // ⚠ Set to false before giving the calendar to him (validate.js reminds you).
  playground: false,
  playgroundStorageNamespace: 'avent2026fr:playground:v1',

  storageNamespace: 'avent2026fr:v1',
  previewStorageNamespace: 'avent2026fr:preview:v1',
};
