// Custom Sveltia CMS field type "luck-chart" for data/luck/luck_settings.json
// of the game repository (docs/data/format-player.md, « La chance », DS-192):
// a chart of the odds of each rarity against luck, with the hidden luck of
// each level marked (on arrival, after the rooms of the levels before), and a
// table of the odds on each level. The levels and their rooms to sweep (DS-200)
// come from the data: the levels of data/dungeon/dungeon.json, the room_count
// of each, one more for a level with a boss (data/bosses/, level_number). A
// field of an entry cannot read another file in Sveltia 0.252.0: only preview
// templates get getCollection(); the preview template registered here keeps it,
// then the field reads the collections with it. Until the preview has been
// shown once, the levels and rooms are typed in the field (never saved), like
// the luck points. It reads the other
// fields of the entry as they are being typed and never writes a value: the
// field stays empty and Sveltia leaves it out of the file
// (omit_empty_optional_fields), so the game never sees it.
// The formula mirrors LuckSettings.get_draw_luck(), get_center() and
// get_odds() of the game (scripts/equipment/luck_settings.gd): keep them in step.
(function () {
  "use strict";

  // EquipmentData.Rarity, in order.
  const RARITIES = [
    { name: "Commun", color: "#9a9a9a" },
    { name: "Peu commun", color: "#2fae86" },
    { name: "Rare", color: "#3d7fd6" },
    { name: "Épique", color: "#8a5cc7" },
    { name: "Légendaire", color: "#e0a020" },
  ];
  // Defaults of the LuckSettings script, used for a field left empty.
  const DEFAULTS = {
    luck_step: 100, center_at_zero: -0.9, spread: 0.85, shape: 1.75,
    starting_luck: 50, luck_per_level: 100, luck_per_room: 20, luck_per_point: 10,
  };
  const DEFAULT_LEVELS = 5;
  // Rooms swept on a level (start, classic, boss) when the levels are not read
  // yet: chests, merchants and mystery rooms give no luck.
  const DEFAULT_ROOMS = 7;
  // LevelData.room_count when left out of a level's file.
  const DEFAULT_ROOM_COUNT = 6;
  const MAX_ROOMS = 50;
  const MAX_LEVELS = 20;
  const SAMPLES = 120;
  const WIDTH = 640;
  const HEIGHT = 260;
  const PAD = { left: 40, right: 12, top: 10, bottom: 34 };

  // --- Pure logic (no DOM), also used by the tests in the browser console. ---

  // The settings of the entry as plain numbers, defaults for missing ones.
  function toSettings(data) {
    if (data && typeof data.toJS === "function") data = data.toJS();
    const settings = {};
    for (const key of Object.keys(DEFAULTS)) {
      const value = Number(data?.[key]);
      settings[key] = data?.[key] === undefined || data?.[key] === null || data?.[key] === "" || Number.isNaN(value) ? DEFAULTS[key] : value;
    }
    return settings;
  }

  // LuckSettings.get_draw_luck().
  function drawLuck(settings, levelIndex, points, clearedRooms = 0) {
    return settings.starting_luck + Math.max(levelIndex, 0) * settings.luck_per_level
      + Math.max(clearedRooms, 0) * settings.luck_per_room + points * settings.luck_per_point;
  }

  // Luck on arrival on a level (rooms of the levels before cleared) and once
  // its rooms are cleared (the angel's draw); floorRooms: the rooms swept on
  // each level, in order.
  function levelLuck(settings, levelIndex, points, floorRooms) {
    const before = floorRooms.slice(0, levelIndex).reduce((sum, rooms) => sum + rooms, 0);
    return {
      start: drawLuck(settings, levelIndex, points, before),
      end: drawLuck(settings, levelIndex, points, before + (floorRooms[levelIndex] ?? 0)),
    };
  }

  // Rooms swept on each level from the collections' data: room_count of each
  // level listed by the dungeon, plus one where a boss (not a draft) has its
  // level_number. levelEntries: {slug: data}; dungeon, bosses: plain data.
  function floorsFromData(dungeon, levelEntries, bosses) {
    const references = Array.isArray(dungeon?.levels) ? dungeon.levels : [];
    const bossLevels = new Set((bosses ?? []).filter((boss) => boss && !boss.draft).map((boss) => Number(boss.level_number ?? 1)));
    return references.map((reference, index) => {
      const slug = String(reference).trim().replace(/^levels\//, "");
      const level = levelEntries[slug];
      const count = Number(level?.room_count);
      const rooms = level?.room_count === undefined || Number.isNaN(count) ? DEFAULT_ROOM_COUNT : count;
      const boss = bossLevels.has(index + 1);
      return { slug, rooms, boss, swept: rooms + (boss ? 1 : 0), missing: !level };
    });
  }

  // LuckSettings.get_center().
  function center(settings, luck) {
    return Math.min(RARITIES.length - 1, settings.center_at_zero + Math.max(luck, 0) / settings.luck_step);
  }

  // LuckSettings.get_odds(): chance of each rarity, adding up to 1.
  function odds(settings, luck) {
    const c = center(settings, luck);
    const weights = RARITIES.map((_, rank) => Math.exp(-Math.pow(Math.abs(rank - c) / settings.spread, settings.shape)));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return weights.map((weight) => weight / total);
  }

  // Luck at which the center reaches legendary (the odds stop moving there).
  function luckAtLegendary(settings) {
    return Math.max(0, (RARITIES.length - 1 - settings.center_at_zero) * settings.luck_step);
  }

  // Right end of the luck axis: past the legendary point and the last level,
  // rounded up to a round number.
  function maxLuck(settings, floorRooms, points) {
    const end = Math.max(luckAtLegendary(settings), levelLuck(settings, floorRooms.length - 1, points, floorRooms).end, 1) * 1.15;
    const unit = Math.pow(10, Math.floor(Math.log10(end)));
    return Math.ceil(end / (unit / 2)) * (unit / 2);
  }

  function percent(value) {
    if (value > 0 && value < 0.001) return "< 0,1 %";
    return `${(value * 100).toFixed(1).replace(".", ",")} %`;
  }

  // The chart as an SVG string: stacked areas of the odds against luck, a
  // dashed line at the luck of each level on arrival, a dotted one once its
  // rooms are cleared.
  function chartSvg(settings, floorRooms, points, maximum) {
    const plotWidth = WIDTH - PAD.left - PAD.right;
    const plotHeight = HEIGHT - PAD.top - PAD.bottom;
    const x = (luck) => PAD.left + (luck / maximum) * plotWidth;
    const y = (share) => PAD.top + (1 - share) * plotHeight;
    const samples = Array.from({ length: SAMPLES + 1 }, (_, index) => (index / SAMPLES) * maximum);
    const columns = samples.map((luck) => odds(settings, luck));
    const parts = [];
    // Areas, common at the bottom.
    const below = samples.map(() => 0);
    RARITIES.forEach((rarity, rank) => {
      const top = below.map((base, index) => base + columns[index][rank]);
      const upper = samples.map((luck, index) => `${x(luck).toFixed(1)},${y(top[index]).toFixed(1)}`);
      const lower = samples.map((luck, index) => `${x(luck).toFixed(1)},${y(below[index]).toFixed(1)}`).reverse();
      parts.push(`<polygon points="${upper.concat(lower).join(" ")}" fill="${rarity.color}" fill-opacity="0.85"/>`);
      top.forEach((value, index) => { below[index] = value; });
    });
    // Axes and grid.
    for (let step = 0; step <= 10; step += 2) {
      const share = step / 10;
      parts.push(`<line x1="${PAD.left}" x2="${WIDTH - PAD.right}" y1="${y(share)}" y2="${y(share)}" stroke="#888" stroke-opacity="0.25"/>`);
      parts.push(`<text x="${PAD.left - 4}" y="${y(share) + 4}" text-anchor="end" font-size="10" fill="currentColor">${step * 10} %</text>`);
    }
    const tickUnit = maximum / 6;
    for (let tick = 0; tick <= 6; tick++) {
      const luck = tick * tickUnit;
      parts.push(`<text x="${x(luck)}" y="${HEIGHT - PAD.bottom + 14}" text-anchor="middle" font-size="10" fill="currentColor">${Math.round(luck)}</text>`);
    }
    parts.push(`<text x="${PAD.left + plotWidth / 2}" y="${HEIGHT - 4}" text-anchor="middle" font-size="11" fill="currentColor">Chance du tirage</text>`);
    // Levels.
    for (let level = 0; level < floorRooms.length; level++) {
      const { start: luck, end } = levelLuck(settings, level, points, floorRooms);
      if (end !== luck && end >= 0 && end <= maximum) {
        parts.push(`<line x1="${x(end)}" x2="${x(end)}" y1="${PAD.top}" y2="${PAD.top + plotHeight}" stroke="#111" stroke-opacity="0.5" stroke-width="1" stroke-dasharray="1 3"/>`);
      }
      if (luck < 0 || luck > maximum) continue;
      parts.push(`<line x1="${x(luck)}" x2="${x(luck)}" y1="${PAD.top}" y2="${PAD.top + plotHeight}" stroke="#111" stroke-width="1.5" stroke-dasharray="4 3"/>`);
      parts.push(`<text x="${x(luck) + 3}" y="${PAD.top + 11}" font-size="10" font-weight="bold" fill="#111">É${level + 1}</text>`);
    }
    return `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="100%" style="max-width:${WIDTH}px;display:block" role="img" aria-label="Chances de chaque rareté selon la chance">${parts.join("")}</svg>`;
  }

  window.LuckChart = { RARITIES, DEFAULTS, toSettings, drawLuck, levelLuck, floorsFromData, center, odds, luckAtLegendary, maxLuck, percent, chartSvg };

  // --- Field type ---

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  const CELL = { padding: "2px 6px", textAlign: "right", border: "1px solid #ccc" };
  const INPUT = { width: "4.5em", textAlign: "right", marginLeft: "4px" };

  // The data of the entry being edited (or previewed), as a plain object.
  function entryData(entry) {
    if (!entry) return {};
    const data = typeof entry.get === "function" ? entry.get("data") : entry.data;
    return plain(data) ?? {};
  }

  // --- Levels read through the preview's getCollection(). ---

  const state = { getCollection: null, floors: null, error: null, listeners: new Set() };

  function notify() {
    for (const listener of state.listeners) listener();
  }

  function plain(value) {
    return value && typeof value.toJS === "function" ? value.toJS() : value;
  }

  function asList(entries) {
    return Array.isArray(entries) ? entries : entries ? [entries] : [];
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

  function IntInput({ label, value, min, max, onChange }) {
    return h("label", { style: { marginRight: "16px" } }, label,
      h("input", {
        type: "number", min, max, step: 1, defaultValue: value, style: INPUT,
        onChange: (event) => {
          const number = Number(event.target.value);
          if (event.target.value === "" || !Number.isInteger(number) || number < min || number > max) return;
          onChange(number);
        },
      }));
  }

  function LevelTable({ settings, floorRooms, points, floors }) {
    const head = h("tr", null,
      h("th", { style: CELL }, "Étage"),
      h("th", { style: CELL, title: "Salles à déblayer de l'étage : son nombre de salles, plus la salle du boss" }, "Salles"),
      h("th", { style: CELL, title: "À l'arrivée sur l'étage → une fois ses salles déblayées (ange)" }, "Chance"),
      RARITIES.map((rarity) => h("th", { key: rarity.name, style: { ...CELL, borderBottom: `3px solid ${rarity.color}` } }, rarity.name)));
    const rows = floorRooms.map((swept, level) => {
      const { start: luck, end } = levelLuck(settings, level, points, floorRooms);
      const floor = floors?.[level];
      const rooms = floor ? `${floor.rooms}${floor.boss ? " + boss" : ""}${floor.missing ? " (étage introuvable)" : ""}` : String(swept);
      return h("tr", { key: level },
        h("th", { style: CELL, title: floor?.slug }, String(level + 1)),
        h("td", { style: CELL }, rooms),
        h("td", { style: CELL }, end === luck ? String(luck) : `${luck} → ${end}`),
        odds(settings, luck).map((share, rank) => h("td", { key: rank, style: CELL }, percent(share))));
    });
    return h("table", { style: { borderCollapse: "collapse", marginTop: "8px" } }, h("thead", null, head), h("tbody", null, rows));
  }

  function Chart({ settings, floorRooms, points }) {
    const [hover, setHover] = React.useState(null);
    const maximum = maxLuck(settings, floorRooms, points);
    const svg = chartSvg(settings, floorRooms, points, maximum);
    const onMove = (event) => {
      const box = event.currentTarget.getBoundingClientRect();
      const scale = box.width / WIDTH;
      const luck = ((event.clientX - box.left) / scale - PAD.left) / (WIDTH - PAD.left - PAD.right) * maximum;
      setHover(luck >= 0 && luck <= maximum ? { luck, left: event.clientX - box.left } : null);
    };
    const tooltip = hover && h("div", {
      style: {
        position: "absolute", top: "8px", left: `${Math.min(hover.left + 12, WIDTH - 170)}px`, pointerEvents: "none",
        background: "rgba(20,20,20,0.9)", color: "#fff", padding: "6px 8px", borderRadius: "4px", fontSize: "12px",
      },
    },
      h("div", { style: { fontWeight: "bold" } }, `Chance ${Math.round(hover.luck)}`),
      odds(settings, hover.luck).map((share, rank) => h("div", { key: rank },
        h("span", { style: { display: "inline-block", width: "10px", height: "10px", background: RARITIES[rank].color, marginRight: "6px" } }),
        `${RARITIES[rank].name} : ${percent(share)}`)).reverse());
    return h("div", {
      style: { position: "relative", maxWidth: `${WIDTH}px` },
      onMouseMove: onMove, onMouseLeave: () => setHover(null),
    }, h("div", { dangerouslySetInnerHTML: { __html: svg } }), tooltip);
  }

  function LuckView({ entry }) {
    const [levels, setLevels] = React.useState(DEFAULT_LEVELS);
    const [points, setPoints] = React.useState(0);
    const [rooms, setRooms] = React.useState(DEFAULT_ROOMS);
    const shared = useFloors();
    const settings = toSettings(entryData(entry));
    const floors = shared.floors && shared.floors.length ? shared.floors : null;
    const floorRooms = floors ? floors.map((floor) => floor.swept) : Array.from({ length: levels }, () => rooms);
    const note = { margin: "0 0 8px", fontSize: "12px", opacity: 0.8 };
    return h("div", { style: { padding: "4px 0", overflowX: "auto" } },
      floors
        ? h("p", { style: note }, `Étages et salles lus dans les données (Donjon, Étages, Boss). `,
          h("button", { type: "button", onClick: loadFloors }, "Relire"))
        : h("p", { style: note }, shared.error
          ? `Étages illisibles (${shared.error}) : nombres saisis ci-dessous.`
          : "Ouvrir l'aperçu une fois pour lire les étages et leurs salles ; en attendant, nombres saisis ci-dessous."),
      h("div", { style: { marginBottom: "8px" } },
        floors ? null : h(IntInput, { label: "Étages", value: levels, min: 1, max: MAX_LEVELS, onChange: setLevels }),
        floors ? null : h(IntInput, { label: "Salles déblayées par étage", value: rooms, min: 0, max: MAX_ROOMS, onChange: setRooms }),
        h(IntInput, { label: "Points de chance affichés", value: points, min: -99, max: 99, onChange: setPoints })),
      h(Chart, { settings, floorRooms, points }),
      h(LevelTable, { settings, floorRooms, points, floors }));
  }

  function Control(props) {
    return h(LuckView, { entry: props.entry });
  }

  function Preview(props) {
    return h(LuckView, { entry: props.entry });
  }

  CMS.registerWidget("luck-chart", Control, Preview);

  // Preview of the luck settings: the chart. Its real job is to hand
  // getCollection() over. Registered under the collection and the file name.
  function LuckPreview(props) {
    keepGetCollection(props.getCollection);
    return h("div", { style: { padding: "16px" } }, h(LuckView, { entry: props.entry }));
  }
  CMS.registerPreviewTemplate("luck", LuckPreview);
  CMS.registerPreviewTemplate("luck_settings", LuckPreview);
})();
