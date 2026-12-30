// The achievements (T-690, Ian 2026-11-12: "Achievements need adding to Web
// version"): the same list the phone and the desktop show. The game's host
// sends every achievement the player can earn when asked (ToShow 9), in the
// screen's order, with its words, so this page says nothing of its own about
// any achievement: only the group names are the client's, as the app has them.
// One list - its group, its name, what earns it, a set's parts held of how
// many, and the day it was earned (UTC) - searched, sorted, and filtered to
// all, earned or to earn. Fetched as the page opens, and by its Refresh.

import { Controller, Phrase } from "./gd_chime/gd_chime.js?v=d7cf58a18c7c";
import { ANSWERED } from "./wire.js?v=d7cf58a18c7c";

export const ACHIEVEMENTS = "achievements";
export const TYPES_SEARCH = "types_a_search";
export const PICKS_SORT = "picks_a_sort";
export const PICKS_FILTER = "picks_a_filter";
export const REFRESHES_ACHIEVEMENTS = "refreshes_the_achievements";

export const WORDS = {
  [TYPES_SEARCH]: ["Search"],
  [PICKS_SORT]: ["Sort"],
  [PICKS_FILTER]: ["Show"],
  [REFRESHES_ACHIEVEMENTS]: ["Refresh"],
};

/** Each family's name, by its number on the wire (the app's, in the web game's own case). */
export const FAMILIES = Object.freeze(["Leagues", "Battle ladder", "Betting stages", "Battle stages", "Special", "Firsts"]);
export const familySaid = (family) => FAMILIES[family] ?? "Other";

export const SORTS = Object.freeze(["Group", "Earned", "Name", "Progress"]);
export const FILTERS = Object.freeze(["All", "Earned", "To earn"]);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The day an achievement was earned, its UTC date: "12 Nov 2026"; "" while it isn't. */
export function earnedDay(earnedAt) {
  if (!earnedAt) return "";
  const d = new Date(earnedAt);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A set's parts held of how many: "7 / 10"; "" for one earned by itself. */
export const progressSaid = (a) => (a.need > 0 ? `${Math.min(a.have, a.need)} / ${a.need}` : "");

const progressOf = (a) => (a.earnedAt ? 1 : a.need > 0 ? Math.min(a.have, a.need) / a.need : 0);

/**
 * The list as shown: those the search finds (in the name, what earns it, or
 * the group) and the filter lets through, in the order chosen. Group keeps
 * the server's order; Earned is the latest first, the not earned last; Name
 * is A to Z; Progress is the nearest to done first, the earned after.
 */
export function listed(all, { search = "", sort = "Group", filter = "All" } = {}) {
  const words = search.trim().toLowerCase();
  const at = new Map(all.map((a, i) => [a, i]));
  const found = all.filter((a) => {
    if (filter === "Earned" && !a.earnedAt) return false;
    if (filter === "To earn" && a.earnedAt) return false;
    return !words || [a.title, a.said, familySaid(a.family)].some((w) => w.toLowerCase().includes(words));
  });
  const server = (a, b) => at.get(a) - at.get(b);
  const by = {
    Group: server,
    Earned: (a, b) => (!a.earnedAt - !b.earnedAt) || (b.earnedAt - a.earnedAt) || server(a, b),
    Name: (a, b) => a.title.localeCompare(b.title) || server(a, b),
    Progress: (a, b) => (!!a.earnedAt - !!b.earnedAt) || (progressOf(b) - progressOf(a)) || server(a, b),
  }[sort] ?? server;
  return found.sort(by);
}

export class Achievements extends Controller {
  constructor(chimes, play) {
    super(chimes);
    this.play = play;
    this.search = this.value("");
    this.sort = this.value("Group");
    this.filter = this.value("All");
    this.asking = this.value(false);
    this.said = this.value("");
  }

  answers() { return [TYPES_SEARCH, PICKS_SORT, PICKS_FILTER, REFRESHES_ACHIEVEMENTS]; }

  /** The achievements as shown, searched, filtered and sorted. */
  listed() {
    return listed(this.play.achievements.read() ?? [], { search: this.search.read(), sort: this.sort.read(), filter: this.filter.read() });
  }

  would(action) {
    if (action === REFRESHES_ACHIEVEMENTS) {
      if (this.play.game.read() === null) return Phrase.of("Connecting…");
      if (this.asking.read()) return Phrase.of("Fetching your achievements…");
    }
    return null;
  }

  told(action, payload) {
    switch (action) {
      case TYPES_SEARCH: this.search.setValue(payload.line ?? ""); break;
      case PICKS_SORT: this.sort.setValue(payload.sort); break;
      case PICKS_FILTER: this.filter.setValue(payload.filter); break;
      case REFRESHES_ACHIEVEMENTS: this.fetch(); break;
      default: break;
    }
    return null;
  }

  /** The achievements asked for: what comes is in play.achievements; a refusal is said in the game's words. */
  async fetch() {
    if (this.asking._held) return;
    this.asking.setValue(true);
    const answer = await this.play.send("show achievements", {});
    this.asking.setValue(false);
    this.said.setValue(answer.kind === ANSWERED.ACCEPTED ? "" : answer.reason);
  }
}

export function describeAchievements(ui, play, achievements) {
  const all = play.achievements;
  const list = ui.bound(() => achievements.listed());
  const earned = ui.bound(() => (all.read() ?? []).filter((a) => a.earnedAt).length);
  const choice = (action, key, name, current) => ui.pressable(action, { [key]: name }, [ui.text(Phrase.of(name), "Small")], "Segment").currentWhile(current.map((c) => c === name));
  return ui.screen(ACHIEVEMENTS, [
    ui.row([
      ui.text(Phrase.of("Achievements"), "Title").grow(),
      ui.text(ui.bound(() => (all.read() ? Phrase.with("%d of %d earned", [earned.read(), all.read().length]) : "")), "Quiet AchievementCount").hidesEmpty(),
    ], "AchievementsHead"),
    ui.when(ui.bound(() => achievements.asking.read() && !all.read()), ui.text(Phrase.of("Fetching your achievements…"), "Quiet")),
    ui.text(achievements.said, "Said").wraps().hidesEmpty(),
    ui.surface("Card AchievementTools", [
      ui.field(TYPES_SEARCH, "", { label: ui.words(TYPES_SEARCH), changes: TYPES_SEARCH, shows: achievements.search, placeholder: Phrase.of("A name, or what earns it"), autocomplete: "off" }),
      ui.row([ui.text(ui.words(PICKS_SORT), "Small Quiet ToolName"), ui.row(SORTS.map((name) => choice(PICKS_SORT, "sort", name, achievements.sort)), "Segments")], "ToolRow"),
      ui.row([ui.text(ui.words(PICKS_FILTER), "Small Quiet ToolName"), ui.row(FILTERS.map((name) => choice(PICKS_FILTER, "filter", name, achievements.filter)), "Segments")], "ToolRow"),
    ]),
    ui.when(ui.bound(() => all.read() !== null && list.read().length === 0), ui.text(ui.bound(() => (achievements.search.read().trim() || achievements.filter.read() !== "All" ? Phrase.of("None found.") : Phrase.of("No achievements to show yet."))), "Quiet")),
    ui.each(list, (held) => ui.surface(held.map((a) => `Achievement${a?.earnedAt ? " Earned" : ""}`), [
      ui.row([
        ui.column([
          ui.text(held.map((a) => (a ? familySaid(a.family) : "")), "AchievementGroup"),
          ui.text(held.map((a) => a?.title ?? ""), "AchievementTitle"),
          ui.text(held.map((a) => a?.said ?? ""), "AchievementSaid").wraps(),
        ], "AchievementWords").grow(),
        ui.column([
          ui.text(held.map((a) => (a?.earnedAt ? Phrase.with("Earned %s", [earnedDay(a.earnedAt)]) : "")), "AchievementDay").hidesEmpty(),
          ui.text(held.map((a) => (a ? progressSaid(a) : "")), "AchievementProgress").hidesEmpty(),
        ], "AchievementState"),
      ]),
      ui.when(held.map((a) => !!a && !a.earnedAt && a.need > 0), ui.surface("ProgressBar", [ui.surface(held.map((a) => `Fill Fill${a && a.need ? Math.round((Math.min(a.have, a.need) / a.need) * 20) * 5 : 0}`))])),
    ]), (a) => a.key, "AchievementList"),
    ui.row([ui.button(REFRESHES_ACHIEVEMENTS, { style: "Pressable" })], "TableActions"),
  ]);
}
