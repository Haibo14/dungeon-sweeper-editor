// Custom Sveltia CMS field type "difficulty-table" for the "tiers" of
// data/difficulty/difficulty_settings.json of the game repository
// (docs/data/format-player.md, « Les paliers de difficulté », DS-152): a row per
// difficulty tier with the light shards added to each beaten boss (the only
// value of a tier), then, read only, the hazard densities that the levels set
// room by room for each tier (« Salles : densités par palier » of each level,
// LevelData.tier_densities): averages by tier and by level, the boss rooms,
// « +X % de dangers » as on the hero select screen, and a chart with a curve
// per tier over every room of the dungeon, grouped by level.
// The stored value is the list the game reads: [{ "boss_light_shards_bonus": 0 }, ...].
// A field cannot read another file in Sveltia 0.252.0: only preview templates
// get getCollection(); the preview template registered here keeps it, then
// the field reads the dungeon, levels and bosses with it (preview to open
// once, like the luck chart).
// The checks mirror DifficultySettings.get_errors(), the averages
// DifficultySettings.get_mean_density() and get_extra_hazard_percent(), and
// the densities LevelData.get_room_density() / get_boss_density() of the game:
// keep them in step.
(function () {
  "use strict";

  const MAX_BONUS = 999;
  // DifficultySettings.MAX_TIERS (GD-631: three tiers).
  const MAX_TIERS = 3;
  // LevelData.mine_density, for a level without densities.
  const FALLBACK_DENSITY = 0.15;
  const DEFAULT_ROOM_COUNT = 6;
  const TIER_COLORS = ["#2f9e44", "#e8890c", "#c92a2a"];
  const WIDTH = 720;
  const HEIGHT = 280;
  const PAD = { left: 44, right: 12, top: 12, bottom: 40 };

  // --- Pure logic (no DOM), also used by the tests in the browser console. ---

  function plain(value) {
    return value && typeof value.toJS === "function" ? value.toJS() : value;
  }

  // The value as a plain list of tiers, whatever Sveltia hands over.
  function toTiers(value) {
    value = plain(value);
    if (!Array.isArray(value)) return [];
    return value.map((tier) => ({
      boss_light_shards_bonus: Number.isInteger(tier?.boss_light_shards_bonus) ? tier.boss_light_shards_bonus : 0,
    }));
  }

  function addTier(tiers) {
    const last = tiers[tiers.length - 1];
    return tiers.concat([{ boss_light_shards_bonus: last ? last.boss_light_shards_bonus : 0 }]);
  }

  function setBonus(tiers, tierIndex, bonus) {
    return tiers.map((tier, index) => (index === tierIndex ? { ...tier, boss_light_shards_bonus: bonus } : tier));
  }

  // DifficultySettings.get_errors(), in French; empty when fine.
  function getErrors(tiers) {
    if (tiers.length === 0) return ["Aucun palier."];
    return tiers.length > MAX_TIERS ? [`${tiers.length} paliers, ${MAX_TIERS} au plus.`] : [];
  }

  // The levels of the dungeon, in order, from the collections' data:
  // [{ slug, rooms (room_count), boss (a boss not in draft has its
  // level_number), tiers: [{ rooms: [...], boss }], missing }].
  function floorsFromData(dungeon, levelEntries, bosses) {
    const references = Array.isArray(dungeon?.levels) ? dungeon.levels : [];
    const bossLevels = new Set((bosses ?? []).filter((boss) => boss && !boss.draft).map((boss) => Number(boss.level_number ?? 1)));
    return references.map((reference, index) => {
      const slug = String(reference).trim().replace(/^levels\//, "");
      const level = levelEntries[slug];
      const count = Number(level?.room_count);
      const rooms = Number.isInteger(count) && count >= 1 ? count : DEFAULT_ROOM_COUNT;
      const tiers = (Array.isArray(level?.tier_densities) ? level.tier_densities : []).map((tier) => ({
        rooms: Array.isArray(tier?.rooms) ? tier.rooms.map(Number) : [],
        boss: tier?.boss === undefined || tier?.boss === null ? FALLBACK_DENSITY : Number(tier.boss),
      }));
      return { slug, rooms, boss: bossLevels.has(index + 1), tiers, missing: !level };
    });
  }

  // LevelData.get_tier_densities(): the tier clamped to the level's list.
  function tierOf(floor, tier) {
    return floor.tiers.length ? floor.tiers[Math.min(Math.max(tier, 0), floor.tiers.length - 1)] : null;
  }

  // LevelData.get_room_density().
  function roomDensity(floor, tier, room) {
    const densities = tierOf(floor, tier);
    if (!densities || densities.rooms.length === 0) return FALLBACK_DENSITY;
    return densities.rooms[Math.min(Math.max(room, 0), densities.rooms.length - 1)];
  }

  // LevelData.get_boss_density().
  function bossDensity(floor, tier) {
    const densities = tierOf(floor, tier);
    return densities ? densities.boss : FALLBACK_DENSITY;
  }

  // LevelData.get_average_density(): the rooms to sweep, not the boss room.
  function floorAverage(floor, tier) {
    let total = 0;
    for (let room = 0; room < floor.rooms; room++) total += roomDensity(floor, tier, room);
    return floor.rooms ? total / floor.rooms : 0;
  }

  // DifficultySettings.get_mean_density(): every room to sweep of the dungeon.
  function meanDensity(floors, tier) {
    let total = 0;
    let rooms = 0;
    for (const floor of floors) {
      total += floorAverage(floor, tier) * floor.rooms;
      rooms += floor.rooms;
    }
    return rooms ? total / rooms : 0;
  }

  // DifficultySettings.get_extra_hazard_percent().
  function extraHazardPercent(floors, tier) {
    const base = meanDensity(floors, 0);
    if (base <= 0) return 0;
    return Math.max(Math.round((meanDensity(floors, tier) / base - 1) * 100), 0);
  }

  function percent(density) {
    return `${(density * 100).toFixed(1).replace(".", ",")} %`;
  }

  // The x columns of the chart: every room of every level, then its boss
  // room, a gap between levels. [{ floor, room (-1 for the boss), slot, x }].
  function columns(floors) {
    const result = [];
    let slot = 0;
    floors.forEach((floor, floorIndex) => {
      for (let room = 0; room < floor.rooms; room++) result.push({ floor: floorIndex, room, slot: slot++ });
      if (floor.boss) result.push({ floor: floorIndex, room: -1, slot: slot++ });
      slot += 1;
    });
    const slots = Math.max(slot - 1, 1);
    const plotWidth = WIDTH - PAD.left - PAD.right;
    return result.map((column) => ({ ...column, x: PAD.left + ((column.slot + 0.5) / slots) * plotWidth }));
  }

  function columnDensity(floors, column, tier) {
    const floor = floors[column.floor];
    return column.room < 0 ? bossDensity(floor, tier) : roomDensity(floor, tier, column.room);
  }

  // Top of the density axis: past the highest value, rounded up to 5 %.
  function maxDensity(floors, tierCount) {
    let highest = 0.05;
    for (const column of columns(floors)) {
      for (let tier = 0; tier < tierCount; tier++) highest = Math.max(highest, columnDensity(floors, column, tier));
    }
    return Math.min(Math.ceil((highest * 1.1) / 0.05) * 0.05, 0.5);
  }

  // The chart as an SVG string: a curve per tier over the rooms of each
  // level (broken between levels), the boss room as a diamond linked by a
  // dotted line, a dashed segment at the average of each level per tier.
  function chartSvg(floors, tierCount) {
    const cols = columns(floors);
    const maximum = maxDensity(floors, tierCount);
    const plotHeight = HEIGHT - PAD.top - PAD.bottom;
    const slotWidth = cols.length > 1 ? (cols[1].x - cols[0].x) / Math.max(cols[1].slot - cols[0].slot, 1) : 20;
    const y = (density) => PAD.top + (1 - density / maximum) * plotHeight;
    const parts = [];
    for (let step = 0; step <= maximum + 1e-9; step += 0.05) {
      parts.push(`<line x1="${PAD.left}" x2="${WIDTH - PAD.right}" y1="${y(step)}" y2="${y(step)}" stroke="#888" stroke-opacity="0.25"/>`);
      parts.push(`<text x="${PAD.left - 4}" y="${y(step) + 4}" text-anchor="end" font-size="10" fill="currentColor">${Math.round(step * 100)} %</text>`);
    }
    floors.forEach((floor, floorIndex) => {
      const own = cols.filter((column) => column.floor === floorIndex);
      if (!own.length) return;
      const left = own[0].x;
      const right = own[own.length - 1].x;
      parts.push(`<text x="${(left + right) / 2}" y="${HEIGHT - PAD.bottom + 28}" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Étage ${floorIndex + 1}</text>`);
      own.forEach((column) => parts.push(`<text x="${column.x}" y="${HEIGHT - PAD.bottom + 13}" text-anchor="middle" font-size="9" fill="currentColor">${column.room < 0 ? "B" : column.room + 1}</text>`));
      if (floorIndex > 0) {
        const gap = left - slotWidth;
        parts.push(`<line x1="${gap}" x2="${gap}" y1="${PAD.top}" y2="${PAD.top + plotHeight}" stroke="#888" stroke-opacity="0.5"/>`);
      }
    });
    for (let tier = 0; tier < tierCount; tier++) {
      const color = TIER_COLORS[tier % TIER_COLORS.length];
      floors.forEach((floor, floorIndex) => {
        const rooms = cols.filter((column) => column.floor === floorIndex && column.room >= 0);
        if (!rooms.length) return;
        const points = rooms.map((column) => `${column.x.toFixed(1)},${y(columnDensity(floors, column, tier)).toFixed(1)}`);
        parts.push(`<polyline points="${points.join(" ")}" fill="none" stroke="${color}" stroke-width="2"/>`);
        rooms.forEach((column) => parts.push(`<circle cx="${column.x.toFixed(1)}" cy="${y(columnDensity(floors, column, tier)).toFixed(1)}" r="2.5" fill="${color}"/>`));
        const average = y(floorAverage(floor, tier)).toFixed(1);
        parts.push(`<line x1="${rooms[0].x - 4}" x2="${rooms[rooms.length - 1].x + 4}" y1="${average}" y2="${average}" stroke="${color}" stroke-opacity="0.6" stroke-dasharray="5 4"/>`);
        const boss = cols.find((column) => column.floor === floorIndex && column.room < 0);
        if (boss) {
          const last = rooms[rooms.length - 1];
          const by = y(columnDensity(floors, boss, tier));
          parts.push(`<line x1="${last.x}" x2="${boss.x}" y1="${y(columnDensity(floors, last, tier))}" y2="${by}" stroke="${color}" stroke-dasharray="1 3"/>`);
          parts.push(`<rect x="${boss.x - 4}" y="${by - 4}" width="8" height="8" fill="${color}" transform="rotate(45 ${boss.x} ${by})"/>`);
        }
      });
    }
    return `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="100%" style="max-width:${WIDTH}px;display:block" role="img" aria-label="Densité de dangers de chaque salle, par palier">${parts.join("")}</svg>`;
  }

  window.DifficultyTable = {
    MAX_TIERS, toTiers, addTier, setBonus, getErrors, floorsFromData, roomDensity, bossDensity, floorAverage,
    meanDensity, extraHazardPercent, columns, chartSvg,
  };

  // --- Field type ---

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  const CELL = { padding: "2px 6px", textAlign: "center", border: "1px solid #ccc" };
  const INPUT = { width: "4.5em", textAlign: "right" };
  const BUTTON = { marginRight: "8px", marginTop: "8px" };
  const NOTE = { margin: "12px 0 8px", fontSize: "12px", opacity: 0.8 };

  // --- Levels read through the preview's getCollection(). ---

  const state = { getCollection: null, floors: null, error: null, listeners: new Set() };

  function notify() {
    for (const listener of state.listeners) listener();
  }

  function asList(entries) {
    return Array.isArray(entries) ? entries : entries ? [entries] : [];
  }

  function entryData(entry) {
    if (!entry) return {};
    const data = typeof entry.get === "function" ? entry.get("data") : entry.data;
    return plain(data) ?? {};
  }

  function entrySlug(entry) {
    const slug = typeof entry?.get === "function" ? entry.get("slug") : entry?.slug;
    if (slug) return String(slug);
    const path = String((typeof entry?.get === "function" ? entry.get("path") : entry?.path) ?? "");
    return path.replace(/^.*\//, "").replace(/\.json$/, "");
  }

  async function loadFloors() {
    if (!state.getCollection) return;
    try {
      const [dungeons, levels, bosses] = await Promise.all(
        ["dungeon", "levels", "bosses"].map((name) => state.getCollection(name)));
      const levelEntries = {};
      for (const entry of asList(levels)) levelEntries[entrySlug(entry)] = entryData(entry);
      state.floors = floorsFromData(entryData(asList(dungeons)[0]), levelEntries, asList(bosses).map(entryData));
      state.error = null;
    } catch (error) {
      state.error = String(error?.message ?? error);
    }
    notify();
  }

  function keepGetCollection(getCollection) {
    if (typeof getCollection !== "function" || state.getCollection) return;
    state.getCollection = getCollection;
    loadFloors();
  }

  function useFloors() {
    const [, setVersion] = React.useState(0);
    React.useEffect(() => {
      const listener = () => setVersion((version) => version + 1);
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    }, []);
    return state;
  }

  // A number input that keeps what is being typed and only hands over valid
  // values (an empty or partial input would otherwise be written as 0).
  function BonusCell({ value, label, readOnly, onChange, id }) {
    return h("input", {
      id, type: "number", min: 0, max: MAX_BONUS, step: 1, defaultValue: value, disabled: readOnly || !onChange,
      "aria-label": label, style: INPUT,
      onChange: (event) => {
        const number = Number(event.target.value);
        if (!onChange || event.target.value === "" || !Number.isInteger(number) || number < 0 || number > MAX_BONUS) return;
        onChange(number);
      },
    });
  }

  function TierTable({ tiers, floors, readOnly, onChange, forID }) {
    const head = h("tr", null,
      h("th", { style: CELL }, "Palier"),
      h("th", { style: CELL }, "Éclats en plus par boss"),
      floors ? h("th", { style: CELL, title: "Moyenne de toutes les salles à déblayer du donjon (sans les boss)" }, "Densité moyenne") : null,
      floors ? h("th", { style: CELL, title: "Ce que le jeu affiche sous le palier : dangers en plus qu'au palier 0" }, "Dangers") : null);
    const rows = tiers.map((tier, tierIndex) => h("tr", { key: tierIndex },
      h("th", { style: { ...CELL, borderLeft: `4px solid ${TIER_COLORS[tierIndex % TIER_COLORS.length]}` } }, String(tierIndex)),
      h("td", { style: CELL },
        h(BonusCell, {
          id: tierIndex === 0 ? forID : undefined, value: tier.boss_light_shards_bonus, readOnly,
          label: `Palier ${tierIndex} : éclats de lumière en plus par boss`,
          onChange: onChange ? (bonus) => onChange(setBonus(tiers, tierIndex, bonus)) : null,
        })),
      floors ? h("td", { style: CELL }, percent(meanDensity(floors, tierIndex))) : null,
      floors ? h("td", { style: CELL }, tierIndex === 0 ? "—" : `+${extraHazardPercent(floors, tierIndex)} %`) : null));
    return h("table", { style: { borderCollapse: "collapse" } }, h("thead", null, head), h("tbody", null, rows));
  }

  // Average of the rooms of each level by tier, and its boss room.
  function FloorTable({ floors, tierCount }) {
    const tiers = Array.from({ length: tierCount }, (_, index) => index);
    const head = h("tr", null,
      h("th", { style: CELL }, "Étage"),
      h("th", { style: CELL }, "Salles"),
      tiers.map((tier) => h("th", { key: tier, style: { ...CELL, borderBottom: `3px solid ${TIER_COLORS[tier % TIER_COLORS.length]}` } }, `Palier ${tier} : moyenne / boss`)));
    const rows = floors.map((floor, index) => h("tr", { key: index },
      h("th", { style: CELL, title: floor.slug }, String(index + 1)),
      h("td", { style: CELL }, `${floor.rooms}${floor.boss ? " + boss" : ""}${floor.missing ? " (étage introuvable)" : ""}`),
      tiers.map((tier) => h("td", { key: tier, style: CELL },
        `${percent(floorAverage(floor, tier))}${floor.boss ? ` / ${percent(bossDensity(floor, tier))}` : ""}`))));
    return h("table", { style: { borderCollapse: "collapse", marginTop: "8px" } }, h("thead", null, head), h("tbody", null, rows));
  }

  function Chart({ floors, tierCount }) {
    const [hover, setHover] = React.useState(null);
    const cols = columns(floors);
    const svg = chartSvg(floors, tierCount);
    const onMove = (event) => {
      const box = event.currentTarget.getBoundingClientRect();
      const x = (event.clientX - box.left) / (box.width / WIDTH);
      let nearest = null;
      for (const column of cols) if (!nearest || Math.abs(column.x - x) < Math.abs(nearest.x - x)) nearest = column;
      setHover(nearest ? { column: nearest, left: event.clientX - box.left } : null);
    };
    const tooltip = hover && h("div", {
      style: {
        position: "absolute", top: "8px", left: `${Math.min(hover.left + 12, WIDTH - 180)}px`, pointerEvents: "none",
        background: "rgba(20,20,20,0.9)", color: "#fff", padding: "6px 8px", borderRadius: "4px", fontSize: "12px",
      },
    },
      h("div", { style: { fontWeight: "bold" } },
        `Étage ${hover.column.floor + 1}, ${hover.column.room < 0 ? "boss" : `salle ${hover.column.room + 1}`}`),
      Array.from({ length: tierCount }, (_, tier) => h("div", { key: tier },
        h("span", { style: { display: "inline-block", width: "10px", height: "10px", background: TIER_COLORS[tier % TIER_COLORS.length], marginRight: "6px" } }),
        `Palier ${tier} : ${percent(columnDensity(floors, hover.column, tier))}`)));
    return h("div", {
      style: { position: "relative", maxWidth: `${WIDTH}px`, marginTop: "8px" },
      onMouseMove: onMove, onMouseLeave: () => setHover(null),
    }, h("div", { dangerouslySetInnerHTML: { __html: svg } }), tooltip);
  }

  function Stats({ tierCount }) {
    const shared = useFloors();
    const floors = shared.floors && shared.floors.length ? shared.floors : null;
    if (!floors) {
      return h("p", { style: NOTE }, shared.error
        ? `Étages illisibles (${shared.error}).`
        : "Ouvrir l'aperçu une fois pour lire les densités des étages : moyennes et graphique apparaissent ici.");
    }
    return h("div", null,
      h("p", { style: NOTE }, "Densités lues dans les étages (« Salles : densités par palier »), en lecture seule. ",
        h("button", { type: "button", onClick: loadFloors }, "Relire")),
      h(Chart, { floors, tierCount }),
      h(FloorTable, { floors, tierCount }));
  }

  function plural(count, word) {
    return `${count} ${word}${count > 1 ? "s" : ""}`;
  }

  function Status({ tiers }) {
    const errors = getErrors(tiers);
    const ok = errors.length === 0;
    return h("div", { role: "status", style: { marginTop: "8px", color: ok ? "#1a7f2a" : "#b83232" } },
      ok ? `${plural(tiers.length, "palier")} ✓ (chaque étage doit avoir une ligne de densités par palier)` : errors.join(" "));
  }

  function DifficultyView({ value, onChange, forID, readOnly }) {
    const tiers = toTiers(value);
    const shared = useFloors();
    const floors = shared.floors && shared.floors.length ? shared.floors : null;
    const button = (label, disabled, action) => h("button", {
      type: "button", disabled: readOnly || disabled, style: BUTTON, onClick: () => onChange(action()),
    }, label);
    return h("div", { style: { padding: "4px 0", overflowX: "auto" } },
      h(TierTable, { tiers, floors, readOnly, onChange, forID }),
      onChange ? h("div", null,
        button("+ Palier", tiers.length >= MAX_TIERS, () => addTier(tiers)),
        button("− Palier", tiers.length <= 1, () => tiers.slice(0, -1))) : null,
      h(Status, { tiers }),
      h(Stats, { tierCount: Math.max(tiers.length, 1) }));
  }

  function Control(props) {
    const { value, onChange, forID } = props;
    const readOnly = !!props.readonly;
    const empty = toTiers(value).length === 0;
    React.useEffect(() => {
      if (empty && !readOnly) onChange(addTier([]));
    }, [empty]);
    if (empty) return h("div", null, "…");
    return h(DifficultyView, { value, onChange: readOnly ? null : onChange, forID, readOnly });
  }

  function Preview({ value }) {
    if (toTiers(value).length === 0) return null;
    return h(DifficultyView, { value, onChange: null, readOnly: true });
  }

  CMS.registerWidget("difficulty-table", Control, Preview);

  // Preview of the difficulty settings: the tiers, averages and chart. Its
  // real job is to hand getCollection() over. Registered under the collection
  // and the file name.
  function DifficultyPreview(props) {
    keepGetCollection(props.getCollection);
    const data = entryData(props.entry);
    return h("div", { style: { padding: "16px" } }, h(DifficultyView, { value: data.tiers, onChange: null, readOnly: true }));
  }
  CMS.registerPreviewTemplate("difficulty", DifficultyPreview);
  CMS.registerPreviewTemplate("difficulty_settings", DifficultyPreview);
})();
