// The bet pop-up (the brief's section 8.3): a runner's two books, Win and
// Place, each keeping a stake of its own - typed, or a share of the
// balance - what each returns, and the bets placed: win first, then place
// once the win was accepted. One bet is in flight at a time. A bet the
// game declines says why, here and as a notice; one that failed can be
// tried again, on whichever card is open then. Accepted, the pop-up closes.
// There is no taking a bet back.

import { Controller, Phrase, Ui } from "./gd_chime/gd_chime.js?v=24106f4dc7e7";
import { ANSWERED, BOOK } from "./wire.js?v=24106f4dc7e7";
import { LEAST_STAKE, POINTS, SHARES, countdownSaid, ordinal, placeReturns, shareOf, winReturns } from "./rules.js?v=24106f4dc7e7";
import { countdown } from "./nav.js?v=24106f4dc7e7";
import { BetKeys } from "./bet_keys.js?v=24106f4dc7e7";
import { credits, nameSaid, runnersOf, square } from "./parts.js?v=24106f4dc7e7";
import { OPENS_BET } from "./card.js?v=24106f4dc7e7";
import { LOST } from "./connection.js?v=24106f4dc7e7";

/** How long a bet whose answer was lost waits for the game to be back, to see whether it went through. */
export const LOST_WAIT_MS = 30_000;
const LOST_LOOK_MS = 250;

export const PICKS_BOOK = "picks_a_book";
export const TYPES_STAKE = "types_a_stake";
export const PICKS_SHARE = "stakes_a_share";
// the app's words for a race whose betting has closed (bet_slip.gd, T-788): one wording
const CLOSED = "Betting on this race has closed";
export const PLACES_BETS = "places_the_bets";
export const TRIES_AGAIN = "tries_the_bet_again";

export const WORDS = {
  [PICKS_BOOK]: ["Book"],
  [TYPES_STAKE]: ["Stake"],
  [PICKS_SHARE]: ["Share of the balance"],
  [PLACES_BETS]: ["Place the bet"],
  [TRIES_AGAIN]: ["Try again"],
};

const BOOKS = ["win", "place"];

export class Betting extends Controller {
  constructor(chimes, play, { timers = globalThis, lostWait = LOST_WAIT_MS } = {}) {
    super(chimes);
    this.play = play;
    this._timers = timers;
    this._lostWait = lostWait;
    this.lizard = this.value(null);
    this.book = this.value("win");
    this.stakes = this.value({ win: "", place: "" });
    this.sending = this.value(false);
    // betting ahead (B21): the race a bet is on while it is on its way, and the races a bet was accepted on, so a race
    // starting meanwhile waits for it, and counts it, before deciding whether it takes the page
    this.sendingOn = this.value(null);
    this._backed = new Set();
    this.said = this.value(""); // the game's words on the last bet, or the client's on a lost one
    this.failed = this.value(null); // { book, stake, race }: a bet that failed, to be tried again on its own race
    this.close = () => {}; // set by the site: the pop-up closed
    this._keys = new BetKeys(); // kept as the pop-up closes: a bet that didn't go through may be made again later
    this.follow("sees_bets_placed", () => { if (this.play.game.read()) this._keys.seen((asked) => this._matching(asked)); });
    this._made = 0; // which making-up this is: a bet answered after the pop-up was let go changes nothing
  }

  answers() { return [OPENS_BET, PICKS_BOOK, TYPES_STAKE, PICKS_SHARE, PLACES_BETS, TRIES_AGAIN]; }

  /** Everything being made up let go. */
  reset(lizard = null) {
    this._made++;
    this.sending.setValue(false);
    this.lizard.setValue(lizard);
    this.book.setValue("win");
    this.stakes.setValue({ win: "", place: "" });
    this.said.setValue("");
    this.failed.setValue(null);
  }

  /** The bets as made up: [{ book, stake }] for each book with a stake, win first. */
  made() {
    const stakes = this.stakes.read();
    return BOOKS.filter((book) => stakes[book].trim() !== "").map((book) => ({ book, stake: stakes[book].trim() }));
  }

  /** Whether betting on a race has closed: its time has come, or it has gone (the app's words when it has, CLOSED). */
  _closed(race) {
    const card = this.play.game._held?.cards.get(race);
    const now = this.play._clock ? this.play._clock() : Date.now();
    return !card || this.play.game._held.results.has(race) || now >= card.runsAt;
  }

  /** Why these bets can't be sent, in the client's words, or null; `race`, for a bet tried again on its own race. */
  problem(bets, race = null) {
    if (race !== null && this._closed(race)) return Phrase.of(CLOSED);
    const card = race !== null ? this.play.game.read()?.cards.get(race) ?? null : this.play.openCard();
    if (!card) return Phrase.of("No race is open");
    const lizard = this.lizard.read();
    if (!card.runners.some((r) => r.lizard === lizard)) return Phrase.with("Lizard %d is not running in race %d", [lizard ?? 0, card.race]);
    if (!bets.length || bets.some((bet) => !/^\d+$/.test(bet.stake) || Number(bet.stake) <= 0)) return Phrase.of("The stake is a whole number of credits");
    // in the phone's words (hardening S13: the server refuses under 10)
    if (bets.some((bet) => Number(bet.stake) < LEAST_STAKE)) return Phrase.with("The least stake is %s", [credits(LEAST_STAKE)]);
    const balance = this.play.game.read().balance;
    if (bets.reduce((sum, bet) => sum + Number(bet.stake), 0) > balance) return Phrase.with("The stake is more than the balance of %s", [credits(balance)]);
    return null;
  }

  would(action, payload) {
    // the practice card (T-668): no betting while the first tips run over it
    if (action === OPENS_BET && this.play.practising.read() !== null) return Phrase.of("Practice: betting opens once the tips are done");
    if (action === PLACES_BETS) {
      if (this.sending.read()) return Phrase.of("Placing the bet…");
      return this.problem(this.made());
    }
    if (action === TRIES_AGAIN) {
      if (this.sending.read()) return Phrase.of("Placing the bet…");
      const failed = this.failed.read();
      return failed ? this.problem([failed], failed.race) : Phrase.of("Nothing failed");
    }
    if (action === PICKS_SHARE && !this.play.game.read()) return Phrase.of("The balance isn't known yet");
    return null;
  }

  told(action, payload) {
    if (action === OPENS_BET) this.reset(payload.parameter ?? null);
    else if (action === PICKS_BOOK) this.book.setValue(payload.book);
    else if (action === TYPES_STAKE) this._stake(this.book._held, payload.line ?? "");
    else if (action === PICKS_SHARE) this._stake(this.book._held, String(shareOf(this.play.game._held.balance, payload.percent)));
    else if (action === PLACES_BETS) this._send(this.made());
    else if (action === TRIES_AGAIN) { const failed = this.failed._held; if (failed && !this.problem([failed], failed.race)) this._send([failed], failed.race); }
    return null;
  }

  _stake(book, line) { this.stakes.update((held) => ({ ...held, [book]: line })); }

  /** How many of the seat's bets on this race are this one's like: the same lizard, book and stake. */
  _matching(asked) {
    const game = this.play.game._held;
    return game ? game.betsOn(asked.race).filter((b) => b.lizard === asked.lizard && b.book === asked.book && b.stake === asked.stake).length : 0;
  }

  /**
   * Whether a bet whose answer was lost went through: true once the game is back (rebuilt from a fresh copy after the
   * reconnect) with one more like it than before; false once it is back without; null if it isn't back in time.
   */
  async _landed(asked, before) {
    const gone = this.play.game._held;
    const until = this._lostWait;
    for (let waited = 0; waited <= until; waited += LOST_LOOK_MS) {
      const game = this.play.game._held;
      if (game && game !== gone && this.play.connection._held?.status === "playing") return this._matching(asked) > before;
      await new Promise((resolve) => this._timers.setTimeout(resolve, LOST_LOOK_MS));
    }
    return null;
  }

  /** Each bet sent in turn, win first, the next only once the last was accepted. */
  async _send(bets, on = null) {
    const making = this._made;
    const lizard = this.lizard._held;
    // the race fixed as Place is pressed (or a bet tried again, its own): every part goes on it or not at all, never on
    // a race the player didn't choose (betting ahead: the open card moves on as a race starts; the app's T-788)
    const race = on ?? this.play.openCard()?.race ?? null;
    this.sending.setValue(true);
    this.said.setValue("");
    this.failed.setValue(null);
    for (const [at, bet] of bets.entries()) {
      if (race === null) { this.said.setValue(Phrase.of("No race is open")); break; }
      if (this._closed(race)) {
        this.book.setValue(bet.book);
        const words = at > 0 && bet.book === "place" ? Phrase.with("The place bet was not sent: %s", [CLOSED]) : Phrase.of(CLOSED);
        this.said.setValue(words);
        // as a notice too, as the app tells it: the race it was on takes the page now, and the pop-up with it
        this.play.notice(words);
        break;
      }
      const asked = { race, lizard, book: BOOK[bet.book.toUpperCase()], stake: Number(bet.stake) };
      const before = this._matching(asked);
      this.sendingOn.setValue(asked.race);
      const answer = await this.play.send("bet", { ...asked, key: this._keys.keyFor(asked, before) });
      if (answer.kind === ANSWERED.ACCEPTED) { this._backed.add(asked.race); this._keys.placed(asked); }
      if (making !== this._made) { this.sendingOn.setValue(null); return; }
      if (answer.kind === ANSWERED.ACCEPTED) { this._stake(bet.book, ""); continue; }
      // the answer lost with the connection (hardening: Try again then staked twice): the game, back, says whether
      // the bet went through - one more like it among the seat's bets - before Try again is offered. It may still be on
      // its way: tried again, it goes under the same key, and is placed once (bet_keys.js)
      if (answer.kind === ANSWERED.FAILED && answer.reason === LOST) {
        this.said.setValue(Phrase.of("The connection dropped: checking whether the bet went through…"));
        const landed = await this._landed(asked, before);
        if (landed === true) { this._backed.add(asked.race); this._keys.placed(asked); }
        if (making !== this._made) { this.sendingOn.setValue(null); return; }
        if (landed === true) { this._stake(bet.book, ""); this.said.setValue(""); continue; }
        this.book.setValue(bet.book);
        if (landed === null) {
          this.said.setValue(Phrase.of("The game isn't back yet, so whether the bet went through isn't known: look at your stakes on the card before betting again."));
          break;
        }
        this.said.setValue(Phrase.of("The connection dropped and the bet didn't go through."));
        this.failed.setValue({ ...bet, race });
        break;
      }
      this.book.setValue(bet.book);
      this.said.setValue(answer.reason);
      if (answer.kind === ANSWERED.DECLINED) this.play.notice(answer.reason);
      else this.failed.setValue({ ...bet, race });
      break;
    }
    this.sending.setValue(false);
    this.sendingOn.setValue(null);
    if (!this.made().length && !this.said._held) this.close();
  }

  /** Whether a bet of this page's was accepted on the race, its fact perhaps not here yet (B21). */
  backs(race) { return this._backed.has(race); }
}

/** The pop-up: described once, opened by each runner's BET with its lizard. */
export function describeBetPopUp(ui, play, betting) {
  return ui.popUp("bet", () => {
    const row = ui.bound(() => (play.game.read() ? runnersOf(play).find((r) => r.lizard === betting.lizard.read()) ?? null : null));
    const stakeOf = (book) => betting.stakes.map((s) => s[book]);
    const typed = ui.bound(() => betting.stakes.read()[betting.book.read()]);
    // what a stake returns: for the stake typed, or for the least stake (10) before there is one
    const stake = ui.bound(() => { const s = typed.read().trim(); return /^\d+$/.test(s) && Number(s) > 0 ? Number(s) : LEAST_STAKE; });
    const returns = ui.bound(() => {
      const r = row.read();
      if (!r) return [];
      const s = stake.read();
      if (betting.book.read() === "win") return [{ key: "win", place: Phrase.of("If it wins"), pays: credits(winReturns(s, r.odds)) }];
      const places = Math.min(play.openCard()?.runners.length ?? POINTS.length, POINTS.length);
      return Array.from({ length: places }, (_, at) => ({
        key: `p${at}`, place: ordinal(at + 1),
        pays: credits(placeReturns(s, r.rating, at + 1)),
        profits: POINTS[at] * 100 > r.rating,
      }));
    });
    const left = ui.bound(() => countdown(play));
    const tab = (book, words) => ui.pressable(PICKS_BOOK, { book }, [
      ui.text(Phrase.of(words), "Face"),
      ui.text(stakeOf(book).map((s) => (s.trim() ? credits(s.trim()) : "")), "TabStake").hidesEmpty(),
    ], "Tab BookTab").currentWhile(betting.book.map((b) => b === book));
    return ui.column([
      ui.row([
        square(ui, row.map((r) => r?.number ?? 0)),
        ui.text(row.map(nameSaid), "LizardName").grow(),
        ui.text(play.game.map((g) => (g ? credits(g.balance) : Phrase.of("Connecting…"))), "Price"),
      ], "BetTop"),
      // the race clock, in the pop-up too (Ian, 12 Nov: "I can't see the timer when betting"): the nav's is under the shade
      ui.row([
        ui.text(left.map((s) => (s === 0 ? Phrase.of("Betting has closed") : Phrase.of("Betting closes in"))), "Small Quiet BetClockWords"),
        ui.text(left.map((s) => (s === null || s === 0 ? "" : countdownSaid(s))), left.map((s) => `Countdown BetClock${s !== null && s <= 30 ? " Soon" : ""}`)).hidesEmpty(),
      ], "BetClockRow"),
      ui.row([tab("win", "Win"), tab("place", "Place")], "BookTabs"),
      ui.field(PLACES_BETS, "StakeField", { label: Phrase.of("Stake, in credits"), changes: TYPES_STAKE, shows: typed, placeholder: Phrase.of("Credits"), autocomplete: "off" }),
      ui.row(SHARES.map((percent) => ui.pressable(PICKS_SHARE, { percent }, [ui.text(`${percent}%`, "Small")], "Segment Share")), "Shares"),
      ui.text(stake.map((s) => Phrase.with("What a stake of %s returns", [credits(s)])), "Engraving"),
      ui.each(returns, (held) => ui.row([
        ui.text(held.map((r) => r?.place ?? ""), "Face").grow(),
        ui.text(held.map((r) => r?.pays ?? ""), held.map((r) => (r?.profits === false ? "Price Losing" : "Price"))),
      ], "Return"), (r) => r.key, "Returns"),
      ui.text(betting.said, "Said").wraps().hidesEmpty(),
      ui.when(betting.failed, ui.button(TRIES_AGAIN)),
      ui.row([
        ui.pressable(Ui.CLOSES, {}, [ui.text(Phrase.of("Cancel"), "Face")], "Pressable Cancel"),
        ui.pressable(PLACES_BETS, {}, [ui.column([
          ui.text(ui.bound(() => Phrase.of(betting.made().length > 1 ? "Place the bets" : "Place the bet")), "Face"),
          ui.reason("Reason"),
        ])], "BellButton").grow(),
      ], "BetActions"),
    ], "BetSheet");
  });
}
