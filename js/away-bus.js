// A tiny meeting point between the app and a puzzle that wants Maître Mélengeon's pop-up (e.g. door 11 when he tries
// to screenshot the text). app.js fills in show(); a puzzle sets claimed = true when it will show its own pop-up
// for the next return to the app, so the usual "welcome back" one stays quiet that time.
export const away = {
  show: null,        // ({ line, button, eyebrow, fact, mood }) → shows the pop-up
  claimed: false,
};
