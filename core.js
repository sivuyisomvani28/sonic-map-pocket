/* Sonic Map Pocket: the matching and link rules of Sonic Map 1.5, ported from Python. No page code in here. */
"use strict";
const KINDS = ["artist", "album", "track"];
const TRANS = ["Not rated yet", "Poor", "Okay", "Good", "Great", "Seamless"];
const MAX_LINKS = 20000;

// ---------- text helpers ----------
function normText(s) {
  const out = [];
  for (const c of Array.from(String(s == null || s === false || s === 0 ? "" : s).normalize("NFKD"))) {
    if (/\p{Mn}/u.test(c) && out.length && out[out.length - 1].charCodeAt(0) < 128) continue;
    out.push(c);
  }
  return out.join("").replace(/&/g, " and ").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(/\s+/).filter(Boolean).join(" ");
}
function nameKey(s) { return String(s || "").split(",").map(normText).filter(Boolean).join(","); }
function hasArtist(key, listKey) { return !!key && ("," + listKey + ",").indexOf("," + key + ",") >= 0; }
const squash = s => normText(s).replace(/\s+/g, "");
const FEAT_RE = /\s*[\(\[]\s*(?:feat|ft|featuring|with)\b[^\)\]]*[\)\]]/gi;
function titleCore(t) { const s = String(t || ""); return s.replace(FEAT_RE, "").trim() || s; }
const namesOf = a => String(a || "").split(",").map(normText).filter(Boolean);
const exactKey = (t, a) => normText(titleCore(t)) + "|" + namesOf(a).sort().join(",");
const squashKey = (t, a) => squash(titleCore(t)) + "|" + squash(a);
const collapse = s => String(s || "").split(/\s+/).filter(Boolean).join(" ");

// SHA-1 (sync, so it works on any page, secure or not)
function sha1hex(str) {
  const bytes = new TextEncoder().encode(str), l = bytes.length, words = [];
  for (let i = 0; i < l; i++) words[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
  words[l >> 2] |= 0x80 << (24 - (l % 4) * 8);
  const n = (((l + 8) >> 6) + 1) * 16; words[n - 1] = l * 8; for (let i = 0; i < n; i++) words[i] = words[i] | 0;
  let h0 = 0x67452301, h1 = 0xEFCDAB89 | 0, h2 = 0x98BADCFE | 0, h3 = 0x10325476, h4 = 0xC3D2E1F0 | 0;
  const rol = (x, k) => (x << k) | (x >>> (32 - k)), w = new Array(80);
  for (let i = 0; i < n; i += 16) {
    for (let t = 0; t < 80; t++) w[t] = t < 16 ? words[i + t] : rol(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (b & c) | (~b & d) : t < 40 ? b ^ c ^ d : t < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = t < 20 ? 0x5A827999 : t < 40 ? 0x6ED9EBA1 : t < 60 ? 0x8F1BBCDC | 0 : 0xCA62C1D6 | 0;
      const tmp = (rol(a, 5) + f + e + k + w[t]) | 0; e = d; d = c; c = rol(b, 30); b = a; a = tmp;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map(x => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
const ghostId = (t, a) => "m:" + sha1hex(squashKey(t, a)).slice(0, 12);

// difflib.SequenceMatcher(None, a, b).ratio(), without junk handling (as the Python app used it on short strings)
function ratio(sa, sb) {
  const a = Array.from(sa), b = Array.from(sb), la = a.length, lb = b.length;
  if (!la && !lb) return 1;
  const b2j = new Map();
  b.forEach((c, j) => { if (!b2j.has(c)) b2j.set(c, []); b2j.get(c).push(j); });
  function longest(alo, ahi, blo, bhi) {
    let besti = alo, bestj = blo, bestsize = 0, j2len = new Map();
    for (let i = alo; i < ahi; i++) {
      const nj = new Map();
      for (const j of b2j.get(a[i]) || []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) || 0) + 1; nj.set(j, k);
        if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
      }
      j2len = nj;
    }
    return [besti, bestj, bestsize];
  }
  let M = 0; const q = [[0, la, 0, lb]];
  while (q.length) {
    const [alo, ahi, blo, bhi] = q.pop(), [i, j, k] = longest(alo, ahi, blo, bhi);
    if (k) { M += k; if (alo < i && blo < j) q.push([alo, i, blo, j]); if (i + k < ahi && j + k < bhi) q.push([i + k, ahi, j + k, bhi]); }
  }
  return 2 * M / (la + lb);
}
function closeMatches(word, possibilities, n, cutoff) {   // difflib.get_close_matches
  const res = [];
  for (const x of possibilities) { const s = ratio(x, word); if (s >= cutoff) res.push([s, x]); }
  res.sort((p, q) => q[0] - p[0] || (p[1] < q[1] ? 1 : p[1] > q[1] ? -1 : 0));
  return res.slice(0, n).map(r => r[1]);
}

// ---------- the library ----------
function buildLibrary(raw) {
  let items, reg;
  if (raw && !Array.isArray(raw) && typeof raw === "object") { items = raw.items || []; reg = raw.tracks || {}; }
  else if (Array.isArray(raw)) { items = raw; reg = {}; }
  else throw new Error("unexpected file layout");
  const pid = it => it.spotify_id || it.id;
  const albums = {}, tracks = new Map();
  for (const it of items) {
    if (it.kind === "album") albums[pid(it)] = { title: it.title, artist: it.artist || "", image: it.image };
    for (const r of it.tracks || []) {
      if (!r || typeof r !== "object" || r.gone) continue;
      let e, key, sids;
      if ("key" in r) { e = reg[r.key]; if (!e) continue; key = r.key; sids = (e.spotify_ids && e.spotify_ids.length) ? e.spotify_ids.slice() : [r.id]; }
      else { e = r; key = r.id; sids = [r.id]; }
      if (!key) continue;
      if (!tracks.has(key)) tracks.set(key, { id: key, sids, title: e.title || "Untitled", artists: e.artists || "", duration_ms: e.duration_ms, rating: e.rating || 0, replay: e.replay || 0, albums: [], image: null, tags: (e.tags || []).slice(), freq: e.freq || "" });
      const t = tracks.get(key);
      if (it.kind === "album" && !t.albums.includes(pid(it))) { t.albums.push(pid(it)); t.image = t.image || it.image; }
    }
  }
  const list = Array.from(tracks.values()).sort((a, b) => (a.title || "").toLowerCase() < (b.title || "").toLowerCase() ? -1 : (a.title || "").toLowerCase() > (b.title || "").toLowerCase() ? 1 : 0);
  const byId = new Map(list.map(t => [t.id, t])), bySid = new Map();
  for (const t of list) for (const s of t.sids) bySid.set(s, t.id);
  return { tracks: list, byId, bySid, albums };
}
const labelOf = t => `${t.title} · ${t.artists}`;
const endpoint = t => ({ id: t.id, label: labelOf(t), sid: t.sids[0] });
const ghostEndpoint = (title, artists) => { title = collapse(title); artists = collapse(artists); return { id: ghostId(title, artists), label: artists ? `${title} · ${artists}` : title, title, artists, ghost: true }; };

class Tables {
  constructor(lib) {
    this.lib = lib; this.exact = new Map(); this.squash = new Map(); this._tok = null;
    for (const t of lib.tracks) {
      const e = exactKey(t.title, t.artists), s = squashKey(t.title, t.artists);
      (this.exact.get(e) || this.exact.set(e, []).get(e)).push(t.id);
      (this.squash.get(s) || this.squash.set(s, []).get(s)).push(t.id);
    }
  }
  find(title, artists) {
    for (const [k, tab] of [[exactKey(title, artists), this.exact], [squashKey(title, artists), this.squash]]) {
      const ids = tab.get(k); if (ids && ids.length === 1) return ids[0];
    }
    return null;
  }
  tokenIndex() {
    if (!this._tok) {
      const by = new Map();
      for (const t of this.lib.tracks) for (const n of new Set(namesOf(t.artists).map(squash))) (by.get(n) || by.set(n, []).get(n)).push(t);
      this._tok = { by, names: Array.from(by.keys()).sort(), cache: new Map() };
    }
    return this._tok;
  }
  candidates(title, artists, banned) {
    const { by, names, cache } = this.tokenIndex(), tg = squash(titleCore(title)), found = new Map();
    for (const tok of new Set(namesOf(artists).map(squash))) {
      if (!cache.has(tok)) cache.set(tok, by.has(tok) ? [tok] : closeMatches(tok, names, 3, 0.84));
      for (const near of cache.get(tok)) for (const t of by.get(near)) {
        if (banned && banned.has(t.id)) continue;
        const tt = squash(titleCore(t.title)), r = tt === tg ? 1 : ratio(tg, tt);
        if (r >= 0.88 && (!found.has(t.id) || r > found.get(t.id)[0])) found.set(t.id, [r, t]);
      }
    }
    return Array.from(found.values()).sort((a, b) => b[0] - a[0]).slice(0, 3);
  }
}

// ---------- song map files ----------
function readMapFile(data) {
  if (!Array.isArray(data)) throw new Error("a song map file is a list");
  const edges = [], kinds = new Set(); let ignored = 0;
  const joined = (...ps) => ps.filter(p => p && String(p).trim()).map(p => String(p).trim()).join(", ");
  for (const x of data) {
    if (!x || typeof x !== "object" || Array.isArray(x)) continue;
    if (x.source && typeof x.source === "object" && x.target && typeof x.target === "object") {
      kinds.add("pairs");
      edges.push([x.source.title || "", x.source.artist || "", x.target.title || "", x.target.artist || "", x.direction === 2 ? "both" : "ab"]);
    } else if ("forward_links" in x) {
      kinds.add("per-song");
      const a = x.track_artist_and_feat || joined(x.track_artist, x.track_feat);
      for (const l of x.forward_links || []) if (l && typeof l === "object")
        edges.push([x.track_title || "", a, l.track_title || "", l.track_artistfeat || joined(l.track_artist, l.track_feat), "ab"]);
      if (["album", "rating", "level", "tags", "genres"].some(k => k in x)) ignored++;
    }
  }
  if (!kinds.size) throw new Error("this doesn't look like a song map file");
  const kind = kinds.size === 1 ? (kinds.has("per-song") ? "links per song" : "one link per row") : "mixed";
  return [kind, edges.filter(e => String(e[0]).trim() && String(e[2]).trim()), ignored];
}

// ---------- store ----------
function emptyStore() { return { format: 3, links: [], layout: { artist: {}, album: {}, track: {} }, dismissed: [], aliases: {}, nomatch: [], imports: [] }; }
function normStore(data) {
  if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.links)) throw new Error("not a Sonic Map links file");
  const base = emptyStore();
  for (const k of Object.keys(base)) if (k in data) base[k] = data[k];
  for (const k of KINDS) if (!base.layout || typeof base.layout !== "object") base.layout = { artist: {}, album: {}, track: {} }; else if (!base.layout[k]) base.layout[k] = {};
  for (const l of base.links) if (l.kind !== "track" || (l.direction !== "ab" && l.direction !== "both")) l.direction = "both";
  if (!base.aliases || typeof base.aliases !== "object" || Array.isArray(base.aliases)) base.aliases = {};
  if (!Array.isArray(base.nomatch)) base.nomatch = [];
  if (!Array.isArray(base.imports)) base.imports = [];
  if (!Array.isArray(base.dismissed)) base.dismissed = [];
  base.format = 3;
  return base;
}
const newId = () => "l" + Array.from(crypto.getRandomValues(new Uint8Array(5))).map(b => b.toString(16).padStart(2, "0")).join("");
const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, "+00:00");

function resolve(ep, lib) {
  if (lib.byId.has(ep.id)) return ep.id;
  for (const s of [ep.sid, ep.id]) if (s && lib.bySid.has(s)) return lib.bySid.get(s);
  return null;
}
function endId(l, end, lib) { return resolve(l[end], lib) || l[end].id; }
function covered(l, lib) {
  const a = endId(l, "a", lib), b = endId(l, "b", lib);
  return l.direction === "ab" ? [[a, b]] : [[a, b], [b, a]];
}
function findOverlap(store, lib, edges, skip) {
  const want = new Set(edges.map(e => e.join("\u0001")));
  for (const l of store.links) if (l.kind === "track" && l !== skip && covered(l, lib).some(e => want.has(e.join("\u0001")))) return l;
  return null;
}

// ---------- ghosts (songs that are not in the library yet) ----------
function dedupeLinks(store, lib) {
  const links = store.links, taken = new Set(), drop = new Set();
  const order = links.map((_, i) => i).sort((i, j) => ((links[i].strength === 0) - (links[j].strength === 0)) || i - j);
  for (const i of order) {
    const l = links[i]; if (l.kind !== "track") continue;
    const e = covered(l, lib).map(x => x.join("\u0001"));
    if (endId(l, "a", lib) === endId(l, "b", lib) || e.some(x => taken.has(x))) { drop.add(i); continue; }
    e.forEach(x => taken.add(x));
  }
  store.links = links.filter((_, i) => !drop.has(i));
  return drop.size;
}
function refreshGhosts(store, lib, tables) {
  const out = { songs_matched: 0, links_merged: 0 }; if (!lib || !tables) return out;
  const seen = new Map();
  for (const l of store.links) for (const end of ["a", "b"]) {
    const ep = l[end]; if (!ep.ghost) continue;
    const gid = ep.id;
    if (!seen.has(gid)) { const al = store.aliases[gid]; seen.set(gid, al && typeof al === "object" && lib.byId.has(al.id) ? al.id : tables.find(ep.title, ep.artists)); }
    if (seen.get(gid)) l[end] = endpoint(lib.byId.get(seen.get(gid)));
  }
  const done = Array.from(seen).filter(([, t]) => t).map(([g]) => g);
  if (done.length) { done.forEach(g => delete store.aliases[g]); out.songs_matched = done.length; out.links_merged = dedupeLinks(store, lib); }
  return out;
}
function ghostSongs(store, lib) {
  const out = new Map();
  for (const l of store.links) for (const end of ["a", "b"]) {
    const ep = l[end];
    if (ep.ghost && !(lib && resolve(ep, lib))) { if (!out.has(ep.id)) out.set(ep.id, { id: ep.id, title: ep.title || ep.label, artists: ep.artists || "", links: 0 }); out.get(ep.id).links++; }
  }
  return out;
}
function possibleMatches(store, lib, tables) {
  const banned = new Map();
  for (const k of store.nomatch) { const i = String(k).indexOf("|"); const g = String(k).slice(0, i), t = String(k).slice(i + 1); (banned.get(g) || banned.set(g, new Set()).get(g)).add(t); }
  const res = [];
  for (const [gid, g] of ghostSongs(store, lib)) {
    const c = tables.candidates(g.title, g.artists, banned.get(gid));
    if (c.length) res.push({ ghost: gid, title: g.title, artists: g.artists, links: g.links, candidates: c.map(([r, t]) => ({ id: t.id, title: t.title, artists: collapse(t.artists), image: t.image, score: Math.round(r * 100) / 100 })) });
  }
  return res.sort((a, b) => b.candidates[0].score - a.candidates[0].score || b.links - a.links || (a.title < b.title ? -1 : 1));
}

// ---------- import ----------
function planImport(store, lib, tables, files) {
  const rep = { files: [], links_in_files: 0, ignored_extra_fields: 0 }, ends = new Map(), bothPairs = new Map(), oneWay = new Map();
  const endFor = (t, a) => { const id = tables.find(t, a); return id ? endpoint(lib.byId.get(id)) : ghostEndpoint(t, a); };
  for (const [name, data] of files) {
    const [kind, edges, ignored] = readMapFile(data);
    rep.files.push({ name, format: kind, links: edges.length }); rep.links_in_files += edges.length; rep.ignored_extra_fields += ignored;
    for (const [ta, aa, tb, ab, d] of edges) {
      const ea = endFor(ta, aa), eb = endFor(tb, ab);
      for (const e of [ea, eb]) if (!ends.has(e.id)) ends.set(e.id, e);
      if (ea.id === eb.id) continue;
      if (d === "both") bothPairs.set([ea.id, eb.id].sort().join("\u0001"), [ea.id, eb.id]);
      else oneWay.set(ea.id + "\u0001" + eb.id, [ea.id, eb.id]);
    }
  }
  const cov = new Map();
  for (const l of store.links) if (l.kind === "track") for (const e of covered(l, lib)) cov.set(e.join("\u0001"), l);
  const fresh = []; let already = 0, conflicts = 0; const examples = [];
  const add = (a, b, direction) => {
    const edges = direction === "ab" ? [[a, b]] : [[a, b], [b, a]];
    const hit = edges.map(e => cov.get(e.join("\u0001"))).filter(Boolean);
    if (hit.length) {
      const same = direction === "ab" || (hit.length === 2 && hit[0] === hit[1] && hit[0].direction === "both");
      if (same) already++; else { conflicts++; if (examples.length < 5) examples.push(`${ends.get(a).label}  ⇄  ${ends.get(b).label}`); }
      return;
    }
    const l = { id: newId(), kind: "track", a: ends.get(a), b: ends.get(b), direction, strength: 0, note: "", created: nowIso(), source: "import" };
    edges.forEach(e => cov.set(e.join("\u0001"), l)); fresh.push(l);
  };
  for (const [a, b] of bothPairs.values()) add(a, b, "both");
  let skipped = 0;
  for (const [a, b] of oneWay.values()) { if (bothPairs.has([a, b].sort().join("\u0001"))) { skipped++; continue; } add(a, b, "ab"); }
  const ids = Array.from(ends.keys()), inLib = ids.filter(i => lib.byId.has(i)).length;
  let pairs = 0; for (const [, [a, b]] of oneWay) if (oneWay.has(b + "\u0001" + a)) pairs++;
  Object.assign(rep, { songs: ids.length, songs_in_library: inLib, songs_not_in_library: ids.length - inLib, links_distinct: bothPairs.size + oneWay.size - skipped, links_new: fresh.length,
    links_already_there: already, links_conflicting: conflicts, both_ways: fresh.filter(l => l.direction === "both").length, back_and_forth_pairs: pairs / 2,
    links_with_both_songs_in_library: fresh.filter(l => !l.a.ghost && !l.b.ghost).length, links_waiting_for_a_song: fresh.filter(l => l.a.ghost || l.b.ghost).length, conflict_examples: examples });
  return [rep, fresh];
}

// ---------- editing transitions ----------
function overlapMessage(direction, a, b) {
  return direction === "both" ? `“${a}” and “${b}” already have a transition in at least one direction. Edit that one instead.` : `“${a}” → “${b}” is already linked. Edit that one instead.`;
}
function addTransition(store, lib, { a, b, direction, strength, note }) {      // direction: ab (a plays into b), ba, both
  const na = lib.byId.get(a), nb = lib.byId.get(b);
  if (!na || !nb) return { error: "One of those songs is not in your library." };
  if (a === b) return { error: "A song can't flow into itself." };
  if (!(Number.isInteger(strength) && strength >= 1 && strength <= 5)) return { error: "Rate the transition from 1 to 5." };
  note = String(note || "").trim(); if (note.length > 300) return { error: "A note is up to 300 characters." };
  let x = na, y = nb, d = direction;
  if (d === "ba") { x = nb; y = na; d = "ab"; }
  const link = { id: newId(), kind: "track", a: endpoint(x), b: endpoint(y), direction: d, strength, note, created: nowIso() };
  const clash = findOverlap(store, lib, covered(link, lib));
  if (clash) return { error: overlapMessage(d, link.a.label, link.b.label), clash };
  if (store.links.length >= MAX_LINKS) return { error: "That is the most links this app keeps." };
  store.links.push(link);
  return { link };
}
function patchTransition(store, lib, link, p) {
  if ("strength" in p) { if (!(Number.isInteger(p.strength) && p.strength >= 1 && p.strength <= 5)) return { error: "Rate the transition from 1 to 5." }; link.strength = p.strength; }
  if ("note" in p) { const n = String(p.note || "").trim(); if (n.length > 300) return { error: "A note is up to 300 characters." }; link.note = n; }
  if ("direction" in p) {
    const d = p.direction, nw = d === "ba" ? { a: link.b, b: link.a } : { a: link.a, b: link.b };
    const trial = { ...link, ...nw, direction: d === "both" ? "both" : "ab" };
    const clash = findOverlap(store, lib, covered(trial, lib), link);
    if (clash) return { error: overlapMessage(d, trial.a.label, trial.b.label), clash };
    link.a = nw.a; link.b = nw.b; link.direction = trial.direction;
  }
  return { link };
}
function confirmMatch(store, lib, tables, ghost, track, notSame) {
  if (!ghostSongs(store, lib).has(ghost) || !lib.byId.has(track)) return { error: "Pick a pending song and a song from your library." };
  if (notSame) { const k = `${ghost}|${track}`; if (!store.nomatch.includes(k)) store.nomatch.push(k); return { songs_matched: 0, links_merged: 0 }; }
  store.aliases[ghost] = { id: track };
  return refreshGhosts(store, lib, tables);
}
if (typeof module !== "undefined") module.exports = { normText, squash, exactKey, squashKey, ghostId, sha1hex, ratio, buildLibrary, Tables, readMapFile, planImport, refreshGhosts, ghostSongs, possibleMatches, emptyStore, normStore, addTransition, patchTransition, confirmMatch, covered, resolve, endId, findOverlap, dedupeLinks, endpoint, TRANS };
