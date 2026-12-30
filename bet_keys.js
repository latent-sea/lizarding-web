// The key each bet is sent under (T-697b), so that a bet the player was told
// didn't go through, and makes again, is placed once though its first sending
// was only late: the game places the first of the two it has, and answers the
// other as placed. The same bet - the race, the lizard, the book and the stake
// - keeps its key until it is known to be placed: accepted, or among the
// seat's bets. Made once more after that it is another bet, under a key of its
// own. The Godot game does the same (latent-productions'
// product/betting/client/bet_keys.gd), and the game server says what a key is
// (product/betting/bet_keys.h).
//
// It never gives a bet the key of one placed: the game would answer it as
// placed, and place nothing.

const KEY_BYTES = 16;

const same = ({ race, lizard, book, stake }) => [race, lizard, book, stake].join(" ");

export class BetKeys {
  constructor() { this._unplaced = new Map(); } // each bet not known to be placed: itself, its key, and how many like it the seat held as it was first sent

  /** The key to send this bet under, the seat holding `held` bets like it as it is sent. */
  keyFor(asked, held) {
    const sent = this._unplaced.get(same(asked));
    if (sent && held <= sent.held) return sent.key;
    const key = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
    this._unplaced.set(same(asked), { asked, key, held });
    return key;
  }

  /**
   * The seat's bets moved, `held` saying how many it holds like one: each there is one more of than before is placed, and
   * let go while it can be seen, since it may be taken back on another machine.
   */
  seen(held) {
    for (const [bet, sent] of this._unplaced) if (held(sent.asked) > sent.held) this._unplaced.delete(bet);
  }

  /** This bet is known to be placed. */
  placed(asked) { this._unplaced.delete(same(asked)); }
}
