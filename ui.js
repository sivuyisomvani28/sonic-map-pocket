"use strict";
/* Sonic Map Pocket: page code. Everything is kept on this phone (IndexedDB). */
const $ = s => document.querySelector(s);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "html") e.innerHTML = v; else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
const APP_VERSION = "0.1";
const S = { lib: null, tables: null, store: emptyStore(), meta: { backupAt: null, changes: 0, libName: "", libAt: "" }, q: "", filter: "all", sort: "az", limit: 80, stack: [], pm: null, memOnly: false, persisted: null, saved: null };
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;

// ---------- storage (IndexedDB) ----------
let db = null;
function openDb() {
  return new Promise(res => {
    try { const r = indexedDB.open("sonicmap-pocket", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null); }
    catch (e) { res(null); }
  });
}
const kvGet = k => new Promise(res => { if (!db) return res(undefined); try { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); } catch (e) { res(undefined); } });
const kvSet = (k, v) => new Promise(res => { if (!db) return res(false); try { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = () => res(true); t.onerror = () => res(false); t.onabort = () => res(false); } catch (e) { res(false); } });
let saveTimer = null;
function persist(counts = true) {
  if (counts) S.meta.changes++;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const ok = (await kvSet("store", S.store)) && (await kvSet("meta", S.meta));
    S.saved = ok ? new Date() : null; S.memOnly = !ok; renderTop();
  }, 120);
  S.pm = null;
}

// ---------- derived data ----------
function linkIndex() {
  const m = new Map(), get = id => m.get(id) || m.set(id, { into: [], out: [], both: [], unrated: 0 }).get(id);
  for (const l of S.store.links) {
    if (l.kind !== "track") continue;
    const a = endId(l, "a", S.lib), b = endId(l, "b", S.lib);
    if (l.direction === "both") { get(a).both.push({ l, other: b }); get(b).both.push({ l, other: a }); }
    else { get(a).into.push({ l, other: b }); get(b).out.push({ l, other: a }); }
    if (!l.strength) { get(a).unrated++; get(b).unrated++; }
  }
  return m;
}
const ghostInfo = id => { const g = ghostSongs(S.store, S.lib).get(id); return g || null; };
function pmMap() { if (!S.pm) { S.pm = new Map(possibleMatches(S.store, S.lib, S.tables).map(m => [m.ghost, m])); } return S.pm; }
function nodeOf(id) {
  const t = S.lib.byId.get(id);
  if (t) return { id, title: t.title, sub: collapse(t.artists), image: t.image, track: t };
  const g = ghostSongs(S.store, S.lib).get(id);
  return { id, title: g ? g.title : "Unknown song", sub: g ? collapse(g.artists) : "", ghost: true, image: null };
}
function thumb(n, cls = "thumb") { return h("div", { class: cls }, n.image ? h("img", { src: n.image, loading: "lazy", referrerpolicy: "no-referrer", alt: "", onerror: e => { e.target.parentNode.textContent = "♪"; } }) : "♪"); }

// ---------- list screen ----------
const FILTERS = { all: "All songs", linked: "With transitions", unlinked: "No transitions", unrated: "Has unrated transitions", ghost: "Not in library yet" };
const SORTS = { az: "A to Z", links: "Most transitions", rating: "Your rating", match: "Possible match first" };
function renderTop() {
  const nl = S.store.links.filter(l => l.kind === "track").length, g = S.lib ? ghostSongs(S.store, S.lib).size : 0;
  $("#stats").textContent = S.lib ? `${plural(S.lib.tracks.length, "song")} · ${plural(nl, "transition")}${g ? ` · ${g.toLocaleString()} not in library yet` : ""}` : "No library loaded yet";
  $("#menu-dot").hidden = !(S.meta.changes > 0 || S.memOnly);
}
function listItems() {
  const idx = linkIndex(), q = normText(S.q);
  let rows;
  if (S.filter === "ghost") {
    const pm = S.pm || (setTimeout(() => { pmMap(); if (S.filter === "ghost") renderList(); }, 30), null);
    rows = Array.from(ghostSongs(S.store, S.lib).values()).map(g => ({ id: g.id, title: g.title, sub: collapse(g.artists), ghost: true, links: g.links, match: pm ? pm.has(g.id) : false, key: normText(g.title + " " + g.artists) }));
    if (S.sort === "match") rows.sort((a, b) => (b.match - a.match) || (a.title.toLowerCase() < b.title.toLowerCase() ? -1 : 1));
    else if (S.sort === "links") rows.sort((a, b) => b.links - a.links);
    else rows.sort((a, b) => (a.title.toLowerCase() < b.title.toLowerCase() ? -1 : a.title.toLowerCase() > b.title.toLowerCase() ? 1 : 0));
  } else {
    rows = S.lib.tracks.map(t => { const x = idx.get(t.id), into = x ? x.into.length + x.both.length : 0, out = x ? x.out.length + x.both.length : 0; return { id: t.id, title: t.title, sub: collapse(t.artists), image: t.image, into, out, unrated: x ? x.unrated : 0, rating: t.rating, key: normText(t.title + " " + t.artists + " " + t.tags.join(" ")) }; });
    if (S.filter === "linked") rows = rows.filter(r => r.into + r.out > 0);
    if (S.filter === "unlinked") rows = rows.filter(r => r.into + r.out === 0);
    if (S.filter === "unrated") rows = rows.filter(r => r.unrated > 0);
    if (S.sort === "links") rows.sort((a, b) => (b.into + b.out) - (a.into + a.out));
    else if (S.sort === "rating") rows.sort((a, b) => b.rating - a.rating);
  }
  return q ? rows.filter(r => r.key.includes(q)) : rows;
}
function renderList() {
  const ul = $("#list"), ctrl = $("#controls");
  ul.replaceChildren(); renderTop();
  if (!S.lib) { ctrl.hidden = true; ul.append(h("li", { class: "empty" }, h("h2", {}, "Add your library"), h("p", {}, "Choose your CuratorVille library.json. It stays on this phone."), h("button", { class: "big-btn", onclick: () => $("#file").click() }, "Choose library.json"))); return; }
  ctrl.hidden = false;
  const rows = listItems(), shown = rows.slice(0, S.limit);
  if (!rows.length) ul.append(h("li", { class: "empty" }, S.q ? "Nothing matches that search." : S.filter === "ghost" ? "No songs are waiting. Import a song map from the menu." : "Nothing here."));
  for (const r of shown) {
    const badge = r.ghost ? (r.match ? h("span", { class: "badge warn" }, "Possible match") : h("span", { class: "badge mut" }, plural(r.links, "link"))) : (r.into + r.out ? h("span", { class: "badge" }, `→${r.into} ←${r.out}`) : null);
    ul.append(h("li", {}, h("button", { class: "row", onclick: () => openSong(r.id) }, thumb(r.ghost ? { image: null } : r), h("span", { class: "rt" }, h("b", {}, r.title), h("span", {}, r.sub || " ")), badge)));
  }
  if (rows.length > shown.length) ul.append(h("li", {}, h("button", { class: "more", onclick: () => { S.limit += 120; renderList(); } }, `Show more (${(rows.length - shown.length).toLocaleString()} left)`)));
}

// ---------- song screen ----------
function rateDots(value, onset) {
  return h("div", { class: "dots", role: "group", "aria-label": "Transition rating" }, [1, 2, 3, 4, 5].map(i => h("button", { type: "button", class: i <= value ? "on" : "", "aria-label": `${i} ${TRANS[i]}`, onclick: () => onset(i) }, "●")));
}
function openSong(id) { S.stack.push(id); renderSong(); }
function closeSong() { S.stack.pop(); S.stack.length ? renderSong() : ($("#song").hidden = true, renderList()); }
function transRow(n, entry, group) {
  const { l, other } = entry, o = nodeOf(other);
  const word = h("span", { class: "word" + (l.strength ? "" : " none") }, TRANS[l.strength || 0]);
  return h("div", { class: "tr" },
    h("button", { class: "tr-main", onclick: () => openSong(other) }, thumb(o), h("span", { class: "rt" }, h("b", {}, o.title), h("span", {}, o.sub || " "))),
    o.ghost ? h("div", { class: "note", style: "margin-top:2px" }, h("span", { class: "pending", style: "margin:0" }, "Not in your library yet")) : null,
    h("div", { class: "tr-tools" }, rateDots(l.strength, v => { l.strength = v; persist(); renderSong(); }), word,
      h("button", { class: "tool", "aria-label": "Edit", onclick: () => transitionForm(n, l, group) }, "✎"),
      h("button", { class: "tool", "aria-label": "Remove", onclick: () => removeLink(l) }, "✕")),
    l.note ? h("div", { class: "note" }, l.note) : null);
}
function renderSong() {
  const el = $("#song"), id = S.stack[S.stack.length - 1], n = nodeOf(id);
  const x = linkIndex().get(id) || { into: [], out: [], both: [] };
  const t = n.track, alb = t && t.albums.length ? S.lib.albums[t.albums[0]] : null, keepScroll = el.hidden ? 0 : el.scrollTop;
  const kids = [h("div", { class: "bar" }, h("button", { class: "back", onclick: closeSong }, "‹ Back"))];
  kids.push(h("div", { class: "hero" }, h("div", { class: "cover" }, n.image ? h("img", { src: n.image, referrerpolicy: "no-referrer", alt: "", onerror: e => { e.target.parentNode.textContent = "♪"; } }) : "♪"), h("div", {}, h("h2", {}, n.title), h("p", {}, n.sub), alb ? h("p", {}, alb.title) : null)));
  const chips = [];
  if (n.ghost) chips.push(h("span", { class: "chip warn" }, "Not in your library yet"));
  if (t) { if (t.rating) chips.push(h("span", { class: "chip acc" }, `Your rating ${t.rating}`)); if (t.freq) chips.push(h("span", { class: "chip" }, `Listens: ${t.freq}`)); t.tags.forEach(g => chips.push(h("span", { class: "chip" }, "#" + g))); if (t.duration_ms) chips.push(h("span", { class: "chip" }, `${Math.floor(t.duration_ms / 60000)}:${String(Math.round(t.duration_ms / 1000) % 60).padStart(2, "0")}`)); }
  if (chips.length) kids.push(h("div", { class: "chips" }, chips));
  if (n.ghost) {
    const m = pmMap().get(id);
    if (m) kids.push(h("div", { class: "match" }, h("h3", {}, "Looks like a song you own?"), m.candidates.map(c => h("div", {}, h("div", { class: "row", style: "cursor:default" }, thumb(c), h("span", { class: "rt" }, h("b", {}, c.title), h("span", {}, c.artists))),
      h("div", { class: "match-btns" }, h("button", { class: "btn on sm", onclick: () => doMatch(id, c.id, false) }, "Same song"), h("button", { class: "btn sm", onclick: () => doMatch(id, c.id, true) }, "Not it"))))));
  }
  const groups = [["into", "Transitions into", x.into], ["out", "Transitions out of", x.out], ["both", "Both ways", x.both]];
  const sec = h("div", { class: "sec" });
  for (const [g, name, list] of groups) if (list.length) sec.append(h("h3", {}, `${name} · ${list.length}`), ...list.map(e => transRow(n, e, g)));
  if (!x.into.length && !x.out.length && !x.both.length) sec.append(h("p", { style: "color:var(--mut)" }, n.ghost ? "No transitions." : "No transitions yet. Add one below."));
  kids.push(sec);
  if (!n.ghost) kids.push(h("div", { class: "add-bar" }, h("button", { class: "big-btn", onclick: () => transitionForm(n, null, "into") }, "+ Add transition")));
  el.replaceChildren(...kids); el.hidden = false; el.scrollTop = keepScroll;
}
function doMatch(ghost, track, notSame) {
  const r = confirmMatch(S.store, S.lib, S.tables, ghost, track, notSame);
  if (r.error) return toast(r.error);
  persist();
  if (notSame) { renderSong(); return toast("Okay, I won't suggest that one again."); }
  S.stack = S.stack.filter(i => i !== ghost); S.stack.push(track); renderSong(); toast(r.links_merged ? `Matched. ${plural(r.links_merged, "duplicate transition")} merged.` : "Matched.");
}
function removeLink(l) {
  const i = S.store.links.indexOf(l); if (i < 0) return;
  S.store.links.splice(i, 1); persist(); renderSong();
  toast("Transition removed", "Undo", () => { S.store.links.splice(Math.min(i, S.store.links.length), 0, l); persist(); renderSong(); });
}

// ---------- add / edit form ----------
function openSheet(content) { const w = $("#sheet-wrap"); $("#sheet").replaceChildren(...content); w.hidden = false; }
function closeSheet() { $("#sheet-wrap").hidden = true; $("#sheet").replaceChildren(); }
function transitionForm(n, link, group) {
  const st = { dir: link ? group : "into", other: null, strength: link ? link.strength || 3 : 3, note: link ? link.note || "" : "", q: "", err: "" };
  const DIR = { into: ["Into", "this → other"], out: ["Out of", "other → this"], both: ["Both ways", "either order"] };
  function draw() {
    const kids = [h("h2", {}, link ? "Edit transition" : "Add transition"), h("p", {}, n.title + (n.sub ? " · " + n.sub : ""))];
    kids.push(h("div", { class: "seg" }, Object.entries(DIR).map(([k, [a, b]]) => h("button", { type: "button", class: st.dir === k ? "on" : "", onclick: () => { st.dir = k; draw(); } }, a, h("small", {}, b)))));
    if (!link) {
      kids.push(h("div", { class: "field" }, h("label", {}, "The other song"), h("input", { type: "search", id: "pick-q", placeholder: "Search your songs", value: st.q, autocomplete: "off", oninput: e => { st.q = e.target.value; drawPick(); } }), h("div", { class: "pick", id: "pick" })));
    }
    kids.push(h("div", { class: "field" }, h("label", {}, "How good is the transition?"), h("div", { style: "display:flex;align-items:center;gap:8px" }, rateDots(st.strength, v => { st.strength = v; draw(); }), h("span", { class: "word" }, TRANS[st.strength]))));
    kids.push(h("div", { class: "field" }, h("label", {}, "Note (optional)"), h("input", { type: "text", id: "note", maxlength: 300, value: st.note, oninput: e => { st.note = e.target.value; } })));
    if (st.err) kids.push(h("div", { class: "err" }, st.err));
    kids.push(h("div", { class: "sheet-actions" }, h("button", { class: "btn", onclick: closeSheet }, "Cancel"), h("button", { class: "btn on", onclick: save }, "Save")));
    const keep = document.activeElement && document.activeElement.id, pos = keep ? document.activeElement.selectionStart : 0;
    openSheet(kids); if (!link) drawPick();
    if (keep) { const e = document.getElementById(keep); if (e) { e.focus(); try { e.setSelectionRange(pos, pos); } catch (_) {} } }
  }
  function drawPick() {
    const box = $("#pick"); if (!box) return; const q = normText(st.q);
    let rows = S.lib.tracks.filter(t => t.id !== n.id && (!q || normText(t.title + " " + t.artists).includes(q))).slice(0, 30);
    if (st.other && !rows.some(t => t.id === st.other)) rows.unshift(S.lib.byId.get(st.other));
    box.replaceChildren(...rows.map(t => h("button", { class: "row" + (t.id === st.other ? " on" : ""), type: "button", onclick: () => { st.other = t.id; drawPick(); } }, thumb(t), h("span", { class: "rt" }, h("b", {}, t.title), h("span", {}, collapse(t.artists))))));
    if (!rows.length) box.append(h("p", {}, "No match."));
  }
  function save() {
    let r;
    if (link) {
      const p = { strength: st.strength, note: st.note }, was = group, aIsMe = endId(link, "a", S.lib) === n.id;
      if (st.dir !== was) p.direction = st.dir === "both" ? "both" : (st.dir === "into") === aIsMe ? "ab" : "ba";
      r = patchTransition(S.store, S.lib, link, p);
    } else {
      if (!st.other) { st.err = "Pick the other song."; return draw(); }
      r = addTransition(S.store, S.lib, { a: n.id, b: st.other, direction: st.dir === "into" ? "ab" : st.dir === "out" ? "ba" : "both", strength: st.strength, note: st.note });
    }
    if (r.error) { st.err = r.error; return draw(); }
    persist(); closeSheet(); renderSong(); toast(link ? "Saved" : "Transition added");
  }
  draw();
}

// ---------- menu, files, backup ----------
function toast(msg, action, fn) {
  const t = $("#toast"); t.replaceChildren(...[h("span", {}, msg), action ? h("button", { onclick: () => { t.hidden = true; fn(); } }, action) : null].filter(Boolean)); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, action ? 7000 : 3200);
}
function openMenu() {
  const nl = S.store.links.length, when = S.meta.backupAt ? new Date(S.meta.backupAt).toLocaleString() : "never";
  openSheet([h("h2", {}, "Menu"),
    h("button", { class: "menu-item", onclick: () => { closeSheet(); $("#file").click(); } }, h("span", {}, "📂"), h("span", {}, "Add files", h("small", {}, "library.json, a song map, or a Sonic Map backup"))),
    h("button", { class: "menu-item", onclick: exportBackup }, h("span", {}, "💾"), h("span", {}, "Save a backup", h("small", {}, `${plural(nl, "link")} · last backup ${when}${S.meta.changes ? ` · ${plural(S.meta.changes, "change")} since` : ""}`))),
    h("button", { class: "menu-item", onclick: copyBackup }, h("span", {}, "📋"), h("span", {}, "Copy backup as text", h("small", {}, "for when saving a file isn't allowed here"))),
    h("p", {}, S.memOnly ? "⚠ This browser isn't keeping the data between visits. Save a backup before you close the page." : `Your data is stored on this phone${S.persisted ? " (protected from automatic clearing)" : ""}.${S.saved ? " Saved " + S.saved.toLocaleTimeString() + "." : ""}`),
    h("p", {}, `Sonic Map Pocket ${APP_VERSION}`),
    S.meta.libName ? h("p", {}, `Library: ${S.meta.libName}${S.meta.libAt ? ", loaded " + new Date(S.meta.libAt).toLocaleString() : ""}`) : null,
    h("p", {}, "The backup is the same sonicmap.json the Mac version uses: copy it into main_app_curatorville/SonicMap to carry your links across."),
    h("div", { class: "sheet-actions" }, h("button", { class: "btn", onclick: closeSheet }, "Close"))]);
}
async function exportBackup() {
  const text = JSON.stringify(S.store, null, 1), name = "sonicmap.json";
  const done = () => { S.meta.backupAt = new Date().toISOString(); S.meta.changes = 0; persist(false); closeSheet(); toast("Backup saved"); };
  try {
    const file = new File([text], name, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: "Sonic Map backup" }); return done(); }
  } catch (e) { if (e && e.name === "AbortError") return; }
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: name }); document.body.append(a); a.click(); a.remove(); done();
}
async function copyBackup() {
  try { await navigator.clipboard.writeText(JSON.stringify(S.store, null, 1)); S.meta.backupAt = new Date().toISOString(); S.meta.changes = 0; persist(false); closeSheet(); toast("Backup copied. Paste it into Notes or a file."); }
  catch (e) { closeSheet(); toast("This browser wouldn't let me copy. Try “Save a backup”."); }
}
const readJson = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => { try { res({ name: f.name, text: r.result, data: JSON.parse(r.result) }); } catch (e) { rej(new Error(`${f.name} isn't a valid JSON file.`)); } }; r.onerror = () => rej(new Error(`Could not read ${f.name}.`)); r.readAsText(f); });
function ask(title, body, ok = "OK") { return new Promise(res => { openSheet([h("h2", {}, title), ...[].concat(body), h("div", { class: "sheet-actions" }, h("button", { class: "btn", onclick: () => { closeSheet(); res(false); } }, "Cancel"), h("button", { class: "btn on", onclick: () => { closeSheet(); res(true); } }, ok))]); }); }
async function handleFiles(fl) {
  let files; try { files = await Promise.all(Array.from(fl).map(readJson)); } catch (e) { return toast(e.message); }
  const libs = files.filter(f => f.data && !Array.isArray(f.data) && Array.isArray(f.data.items)), backups = files.filter(f => f.data && !Array.isArray(f.data) && Array.isArray(f.data.links) && !Array.isArray(f.data.items)), maps = files.filter(f => Array.isArray(f.data));
  if (libs.length + backups.length + maps.length !== files.length) return toast("I didn't recognise one of those files.");
  if (libs[0]) await loadLibrary(libs[0]);
  if (backups[0]) await loadBackup(backups[0]);
  if (maps.length) await importMaps(maps);
}
async function loadLibrary(f) {
  let lib; try { lib = buildLibrary(f.data); } catch (e) { return toast("That library file couldn't be read."); }
  if (!lib.tracks.length) return toast("That library has no songs in it.");
  const old = S.lib ? new Set(S.lib.byId.keys()) : null;
  S.lib = lib; S.tables = new Tables(lib); S.pm = null;
  const r = refreshGhosts(S.store, S.lib, S.tables);
  S.meta.libName = f.name; S.meta.libAt = new Date().toISOString();
  await kvSet("libraw", f.text); persist(false);
  S.stack = []; $("#song").hidden = true; renderList();
  const added = old ? lib.tracks.filter(t => !old.has(t.id)).length : 0;
  toast(`${plural(lib.tracks.length, "song")} loaded${old ? ` (${added} new)` : ""}${r.songs_matched ? ` · ${plural(r.songs_matched, "waiting song")} matched` : ""}`);
}
async function loadBackup(f) {
  let st; try { st = normStore(f.data); } catch (e) { return toast("That isn't a Sonic Map links file."); }
  const mine = S.store.links.length;
  if (mine && !(await ask("Replace what's on this phone?", h("p", {}, `This phone has ${plural(mine, "link")}. The file has ${plural(st.links.length, "link")}. Loading it replaces what is here with the file.`), "Replace"))) return;
  S.store = st; if (S.lib) { refreshGhosts(S.store, S.lib, S.tables); }
  S.meta.changes = 0; persist(false); S.stack = []; $("#song").hidden = true; renderList(); toast(`Loaded ${plural(st.links.length, "link")}`);
}
async function importMaps(maps) {
  if (!S.lib) return toast("Load your library first, so I can match the songs.");
  let rep, fresh; try { [rep, fresh] = planImport(S.store, S.lib, S.tables, maps.map(f => [f.name.slice(0, 80), f.data])); } catch (e) { return toast(`Couldn't read that file: ${e.message}`); }
  const line = (k, v) => v || v === 0 ? [h("dt", {}, k), h("dd", {}, Number(v).toLocaleString())] : [];
  const body = h("div", { class: "rep" }, h("p", {}, rep.files.map(f => `${f.name}: ${plural(f.links, "link")} (${f.format})`).join(" · ")),
    h("dl", {}, line("Songs in the files", rep.songs), line("Already in your library", rep.songs_in_library), line("Not in your library yet", rep.songs_not_in_library), line("New transitions", rep.links_new), line("Already here", rep.links_already_there), line("Clash with existing ones", rep.links_conflicting), line("Both ways", rep.both_ways), line("Back-and-forth pairs (kept as two)", rep.back_and_forth_pairs)),
    h("p", {}, "Imported transitions start as “Not rated yet”. Nothing is saved until you press Import."));
  if (!rep.links_new) { openSheet([h("h2", {}, "Nothing new to import"), body, h("div", { class: "sheet-actions" }, h("button", { class: "btn", onclick: closeSheet }, "Close"))]); return; }
  if (!(await ask("Import song map", body, `Import ${rep.links_new.toLocaleString()}`))) return;
  S.store.links.push(...fresh); S.store.imports.push({ at: nowIso(), files: rep.files.map(f => f.name), added: fresh.length });
  persist(); S.filter = "all"; $("#filter").value = "all"; renderList(); toast(`Imported ${plural(fresh.length, "transition")}`);
}

// ---------- start ----------
async function start() {
  const fsel = $("#filter"), ssel = $("#sort");
  for (const [k, v] of Object.entries(FILTERS)) fsel.append(h("option", { value: k }, v));
  for (const [k, v] of Object.entries(SORTS)) ssel.append(h("option", { value: k }, v));
  fsel.onchange = () => { S.filter = fsel.value; S.limit = 80; if (S.filter === "ghost" && S.sort !== "match") { S.sort = "match"; ssel.value = "match"; } renderList(); };
  ssel.onchange = () => { S.sort = ssel.value; S.limit = 80; renderList(); };
  $("#q").oninput = e => { S.q = e.target.value; S.limit = 80; renderList(); };
  $("#menu-btn").onclick = openMenu;
  $("#file").onchange = e => { const f = e.target.files; if (f && f.length) handleFiles(f); e.target.value = ""; };
  $("#sheet-wrap").onclick = e => { if (e.target.id === "sheet-wrap") closeSheet(); };
  window.addEventListener("keydown", e => { if (e.key === "Escape") { if (!$("#sheet-wrap").hidden) closeSheet(); else if (!$("#song").hidden) closeSong(); } });
  db = await openDb(); S.memOnly = !db;
  if (db) {
    const [st, meta, raw] = await Promise.all([kvGet("store"), kvGet("meta"), kvGet("libraw")]);
    try { if (st) S.store = normStore(st); } catch (e) {}
    if (meta) S.meta = { ...S.meta, ...meta };
    if (raw) { try { S.lib = buildLibrary(JSON.parse(raw)); S.tables = new Tables(S.lib); const r = refreshGhosts(S.store, S.lib, S.tables); if (r.songs_matched) persist(false); } catch (e) { S.lib = null; } }
    try { if (navigator.storage && navigator.storage.persist) S.persisted = await navigator.storage.persist(); } catch (e) {}
  }
  try { if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register("./sw.js").catch(() => {}); } catch (e) {}
  renderList();
  if (S.memOnly) toast("This browser won't keep data between visits. Use “Save a backup”.");
  window.__pm = { S, nodeOf, listItems, handleFiles, pmMap };
}
start();
