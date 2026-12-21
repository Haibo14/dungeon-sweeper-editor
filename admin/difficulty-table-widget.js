// Custom Sveltia CMS field type "difficulty-table" for the "tiers" of
// data/difficulty/difficulty_settings.json of the game repository
// (docs/data/format-player.md, « Les paliers de difficulté », DS-152, GD-640):
// one table per difficulty tier, a row per level of the dungeon and a column
// per room to sweep (in order along the path, S1 = the start room), then the
// boss room and the average of the rooms; above each table, the light shards
// added to each beaten boss. Under the tables, read only and following what is
// typed: the average of each tier, « +X % de dangers » as on the hero select
// screen, and a chart with a curve per tier over every room of the dungeon,
// grouped by level.
// The stored value is the list the game reads:
// [{ "floors": [{ "rooms": [0.1, ...], "boss": 0.15 }, ...], "boss_light_shards_bonus": 0 }, ...].
// The number of levels and of rooms of each level come from the data
// (data/dungeon/dungeon.json, room_count of data/levels/, bosses' level_number).
// A field cannot read another file in Sveltia 0.252.0: only preview templates
// get getCollection(); the preview template registered here keeps it, then the
// field reads the collections with it and fits the tables to them (a level or
// room added takes the values of the last one). Until the preview has been
// shown once, the tables keep the rows and columns saved.
// The checks mirror DifficultySettings.get_errors(), the averages
// get_mean_density() and get_extra_hazard_percent(), the densities
// LevelTierDensities.get_room() of the game: keep them in step.
(function () {
  "use strict";

  const MIN_DENSITY = 0;
  const MAX_DENSITY = 0.5;
  const MAX_BONUS = 999;
  // DifficultySettings.MAX_TIERS (GD-631: three tiers).
  const MAX_TIERS = 3;
  // LevelData.mine_density, for a level without densities.
  const FALLBACK_DENSITY = 0.15;
  const DEFAULT_DENSITY = 0.15;
  const DEFAULT_ROOMS = 6;
  const TIER_COLORS = ["#2f9e44", "#e8890c", "#c92a2a"];
  const WIDTH = 720;
  const HEIGHT = 280;
  const PAD = { left: 44, right: 12, top: 12, bottom: 40 };

  // --- Pure logic (no DOM), also used by the tests in the browser console. ---

  function plain(value) {
    return value && typeof value.toJS === "function" ? value.toJS() : value;
  }

  function toFloor(floor) {
    return {
      rooms: Array.isArray(floor?.rooms) ? floor.rooms.map(Number) : [],
      boss: floor?.boss === undefined || floor?.boss === null || Number.isNaN(Number(floor.boss)) ? DEFAULT_DENSITY : Number(floor.boss),
    };
  }

  // The value as a plain list of tiers, whatever Sveltia hands over.
  function toTiers(value) {
    value = plain(value);
    if (!Array.isArray(value)) return [];
    return value.map((tier) => ({
      floors: Array.isArray(tier?.floors) ? tier.floors.map(toFloor) : [],
      boss_light_shards_bonus: Number.isInteger(tier?.boss_light_shards_bonus) ? tier.boss_light_shards_bonus : 0,
    }));
  }

  // The levels of the dungeon, in order, from the collections' data:
  // [{ slug, rooms (room_count), boss (a boss not in draft has its
  // level_number), missing }].
  function levelsFromData(dungeon, levelEntries, bosses) {
    const references = Array.isArray(dungeon?.levels) ? dungeon.levels : [];
    const bossLevels = new Set((bosses ?? []).filter((boss) => boss && !boss.draft).map((boss) => Number(boss.level_number ?? 1)));
    return references.map((reference, index) => {
      const slug = String(reference).trim().replace(/^levels\//, "");
      const level = levelEntries[slug];
      const count = Number(level?.room_count);
      return {
        slug, rooms: Number.isInteger(count) && count >= 1 ? count : DEFAULT_ROOMS,
        boss: bossLevels.has(index + 1), missing: !level,
      };
    });
  }

  // The levels as known without the data: one per floor of the longest tier,
  // as many rooms as saved, a boss on each.
  function levelsFromTiers(tiers) {
    const count = tiers.reduce((most, tier) => Math.max(most, tier.floors.length), 0);
    return Array.from({ length: count }, (_, index) => ({
      slug: `level_${index + 1}`,
      rooms: tiers.reduce((most, tier) => Math.max(most, tier.floors[index]?.rooms.length ?? 0), 0) || DEFAULT_ROOMS,
      boss: true, missing: false,
    }));
  }

  function padded(list, count, fill) {
    const result = list.slice(0, count);
    const last = result.length ? result[result.length - 1] : fill;
    while (result.length < count) result.push(last);
    return result;
  }

  // Every tier with one floor per level and one density per room: cut, or
  // padded with the last floor (or room) of the tier.
  function fitTiers(tiers, levels) {
    return tiers.map((tier) => {
      const lastFloor = tier.floors.length ? tier.floors[tier.floors.length - 1] : { rooms: [], boss: DEFAULT_DENSITY };
      const floors = levels.map((level, index) => {
        const floor = tier.floors[index] ?? { rooms: lastFloor.rooms.slice(), boss: lastFloor.boss };
        return { rooms: padded(floor.rooms, level.rooms, DEFAULT_DENSITY), boss: floor.boss };
      });
      return { ...tier, floors };
    });
  }

  function sameShape(tiers, levels) {
    return tiers.every((tier) => tier.floors.length === levels.length
      && tier.floors.every((floor, index) => floor.rooms.length === levels[index].rooms));
  }

  // A tier added after the last one, as a copy of it.
  function addTier(tiers, levels) {
    const last = tiers[tiers.length - 1];
    const tier = last
      ? { floors: last.floors.map((floor) => ({ rooms: floor.rooms.slice(), boss: floor.boss })), boss_light_shards_bonus: last.boss_light_shards_bonus }
      : { floors: levels.map((level) => ({ rooms: Array(level.rooms).fill(DEFAULT_DENSITY), boss: DEFAULT_DENSITY })), boss_light_shards_bonus: 0 };
    return tiers.concat([tier]);
  }

  function setRoom(tiers, tierIndex, floorIndex, roomIndex, density) {
    return tiers.map((tier, index) => {
      if (index !== tierIndex) return tier;
      const floors = tier.floors.map((floor, f) => {
        if (f !== floorIndex) return floor;
        const rooms = floor.rooms.slice();
        rooms[roomIndex] = density;
        return { ...floor, rooms };
      });
      return { ...tier, floors };
    });
  }

  function setBoss(tiers, tierIndex, floorIndex, density) {
    return tiers.map((tier, index) => (index !== tierIndex ? tier : {
      ...tier, floors: tier.floors.map((floor, f) => (f === floorIndex ? { ...floor, boss: density } : floor)),
    }));
  }

  function setBonus(tiers, tierIndex, bonus) {
    return tiers.map((tier, index) => (index === tierIndex ? { ...tier, boss_light_shards_bonus: bonus } : tier));
  }

  // DifficultyTier.get_floor() then LevelTierDensities.get_room().
  function roomDensity(tiers, tier, level, room) {
    const own = tiers[Math.min(Math.max(tier, 0), tiers.length - 1)];
    if (!own || own.floors.length === 0) return FALLBACK_DENSITY;
    const floor = own.floors[Math.min(Math.max(level, 0), own.floors.length - 1)];
    if (!floor || floor.rooms.length === 0) return FALLBACK_DENSITY;
    return floor.rooms[Math.min(Math.max(room, 0), floor.rooms.length - 1)];
  }

  function bossDensity(tiers, tier, level) {
    const own = tiers[Math.min(Math.max(tier, 0), tiers.length - 1)];
    if (!own || own.floors.length === 0) return FALLBACK_DENSITY;
    return own.floors[Math.min(Math.max(level, 0), own.floors.length - 1)].boss;
  }

  // DifficultySettings.get_level_average(): the rooms to sweep, not the boss.
  function levelAverage(tiers, levels, tier, level) {
    const count = levels[level].rooms;
    let total = 0;
    for (let room = 0; room < count; room++) total += roomDensity(tiers, tier, level, room);
    return count ? total / count : 0;
  }

  // DifficultySettings.get_mean_density().
  function meanDensity(tiers, levels, tier) {
    let total = 0;
    let rooms = 0;
    levels.forEach((level, index) => {
      total += levelAverage(tiers, levels, tier, index) * level.rooms;
      rooms += level.rooms;
    });
    return rooms ? total / rooms : 0;
  }

  // DifficultySettings.get_extra_hazard_percent().
  function extraHazardPercent(tiers, levels, tier) {
    const base = meanDensity(tiers, levels, 0);
    if (base <= 0) return 0;
    return Math.max(Math.round((meanDensity(tiers, levels, tier) / base - 1) * 100), 0);
  }

  // DifficultySettings.get_errors(levels), in French; empty when fine.
  function getErrors(tiers, levels) {
    if (tiers.length === 0) return ["Aucun palier."];
    const errors = [];
    if (tiers.length > MAX_TIERS) errors.push(`${tiers.length} paliers, ${MAX_TIERS} au plus.`);
    tiers.forEach((tier, index) => {
      if (tier.floors.length !== levels.length) errors.push(`Palier ${index} : ${tier.floors.length} étage(s) au lieu de ${levels.length}.`);
      tier.floors.forEach((floor, f) => {
        if (levels[f] && floor.rooms.length !== levels[f].rooms) {
          errors.push(`Palier ${index}, étage ${f + 1} : ${floor.rooms.length} salle(s) au lieu de ${levels[f].rooms}.`);
        }
        if (floor.rooms.concat([floor.boss]).some((density) => !(density >= MIN_DENSITY && density <= MAX_DENSITY))) {
          errors.push(`Palier ${index}, étage ${f + 1} : densité hors de ${MIN_DENSITY}-${MAX_DENSITY}.`);
        }
      });
    });
    return errors;
  }

  function percent(density) {
    return `${(density * 100).toFixed(1).replace(".", ",")} %`;
  }

  // The x columns of the chart: every room of every level, then its boss
  // room, a gap between levels. [{ level, room (-1 for the boss), slot, x }].
  function columns(levels) {
    const result = [];
    let slot = 0;
    levels.forEach((level, levelIndex) => {
      for (let room = 0; room < level.rooms; room++) result.push({ level: levelIndex, room, slot: slot++ });
      if (level.boss) result.push({ level: levelIndex, room: -1, slot: slot++ });
      slot += 1;
    });
    const slots = Math.max(slot - 1, 1);
    const plotWidth = WIDTH - PAD.left - PAD.right;
    return result.map((column) => ({ ...column, x: PAD.left + ((column.slot + 0.5) / slots) * plotWidth }));
  }

  function columnDensity(tiers, column, tier) {
    return column.room < 0 ? bossDensity(tiers, tier, column.level) : roomDensity(tiers, tier, column.level, column.room);
  }

  // Top of the density axis: past the highest value, rounded up to 5 %.
  function maxDensity(tiers, levels) {
    let highest = 0.05;
    for (const column of columns(levels)) {
      for (let tier = 0; tier < tiers.length; tier++) highest = Math.max(highest, columnDensity(tiers, column, tier));
    }
    return Math.min(Math.ceil((highest * 1.1) / 0.05) * 0.05, 0.5);
  }

  // The chart as an SVG string: a curve per tier over the rooms of each
  // level (broken between levels), the boss room as a diamond linked by a
  // dotted line, a dashed segment at the average of each level per tier.
  function chartSvg(tiers, levels) {
    const cols = columns(levels);
    const maximum = maxDensity(tiers, levels);
    const plotHeight = HEIGHT - PAD.top - PAD.bottom;
    const slotWidth = cols.length > 1 ? (cols[1].x - cols[0].x) / Math.max(cols[1].slot - cols[0].slot, 1) : 20;
    const y = (density) => PAD.top + (1 - density / maximum) * plotHeight;
    const parts = [];
    for (let step = 0; step <= maximum + 1e-9; step += 0.05) {
      parts.push(`<line x1="${PAD.left}" x2="${WIDTH - PAD.right}" y1="${y(step)}" y2="${y(step)}" stroke="#888" stroke-opacity="0.25"/>`);
      parts.push(`<text x="${PAD.left - 4}" y="${y(step) + 4}" text-anchor="end" font-size="10" fill="currentColor">${Math.round(step * 100)} %</text>`);
    }
    levels.forEach((level, levelIndex) => {
      const own = cols.filter((column) => column.level === levelIndex);
      if (!own.length) return;
      const left = own[0].x;
      const right = own[own.length - 1].x;
      parts.push(`<text x="${(left + right) / 2}" y="${HEIGHT - PAD.bottom + 28}" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Étage ${levelIndex + 1}</text>`);
      own.forEach((column) => parts.push(`<text x="${column.x}" y="${HEIGHT - PAD.bottom + 13}" text-anchor="middle" font-size="9" fill="currentColor">${column.room < 0 ? "B" : column.room + 1}</text>`));
      if (levelIndex > 0) {
        const gap = left - slotWidth;
        parts.push(`<line x1="${gap}" x2="${gap}" y1="${PAD.top}" y2="${PAD.top + plotHeight}" stroke="#888" stroke-opacity="0.5"/>`);
      }
    });
    for (let tier = 0; tier < tiers.length; tier++) {
      const color = TIER_COLORS[tier % TIER_COLORS.length];
      levels.forEach((level, levelIndex) => {
        const rooms = cols.filter((column) => column.level === levelIndex && column.room >= 0);
        if (!rooms.length) return;
        const points = rooms.map((column) => `${column.x.toFixed(1)},${y(columnDensity(tiers, column, tier)).toFixed(1)}`);
        parts.push(`<polyline points="${points.join(" ")}" fill="none" stroke="${color}" stroke-width="2"/>`);
        rooms.forEach((column) => parts.push(`<circle cx="${column.x.toFixed(1)}" cy="${y(columnDensity(tiers, column, tier)).toFixed(1)}" r="2.5" fill="${color}"/>`));
        const average = y(levelAverage(tiers, levels, tier, levelIndex)).toFixed(1);
        parts.push(`<line x1="${rooms[0].x - 4}" x2="${rooms[rooms.length - 1].x + 4}" y1="${average}" y2="${average}" stroke="${color}" stroke-opacity="0.6" stroke-dasharray="5 4"/>`);
        const boss = cols.find((column) => column.level === levelIndex && column.room < 0);
        if (boss) {
          const last = rooms[rooms.length - 1];
          const by = y(columnDensity(tiers, boss, tier));
          parts.push(`<line x1="${last.x}" x2="${boss.x}" y1="${y(columnDensity(tiers, last, tier))}" y2="${by}" stroke="${color}" stroke-dasharray="1 3"/>`);
          parts.push(`<rect x="${boss.x - 4}" y="${by - 4}" width="8" height="8" fill="${color}" transform="rotate(45 ${boss.x} ${by})"/>`);
        }
      });
    }
    return `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" width="100%" style="max-width:${WIDTH}px;display:block" role="img" aria-label="Densité de dangers de chaque salle, par palier">${parts.join("")}</svg>`;
  }

  window.DifficultyTable = {
    MAX_TIERS, toTiers, levelsFromData, levelsFromTiers, fitTiers, sameShape, addTier, setRoom, setBoss, setBonus,
    roomDensity, bossDensity, levelAverage, meanDensity, extraHazardPercent, getErrors, columns, chartSvg,
  };

  // --- Field type ---

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  const CELL = { padding: "2px 4px", textAlign: "center", border: "1px solid #ccc" };
  const INPUT = { width: "4.5em", textAlign: "right" };
  const BUTTON = { marginRight: "8px", marginTop: "8px" };
  const NOTE = { margin: "8px 0", fontSize: "12px", opacity: 0.8 };

  // --- Levels read through the preview's getCollection(). ---

  const state = { getCollection: null, levels: null, error: null, listeners: new Set() };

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

  async function loadLevels() {
    if (!state.getCollection) return;
    try {
      const [dungeons, levels, bosses] = await Promise.all(
        ["dungeon", "levels", "bosses"].map((name) => state.getCollection(name)));
      const levelEntries = {};
      for (const entry of asList(levels)) levelEntries[entrySlug(entry)] = entryData(entry);
      state.levels = levelsFromData(entryData(asList(dungeons)[0]), levelEntries, asList(bosses).map(entryData));
      state.error = null;
    } catch (error) {
      state.error = String(error?.message ?? error);
    }
    notify();
  }

  function keepGetCollection(getCollection) {
    if (typeof getCollection !== "function" || state.getCollection) return;
    state.getCollection = getCollection;
    loadLevels();
  }

  function useLevels() {
    const [, setVersion] = React.useState(0);
    React.useEffect(() => {
      const listener = () => setVersion((version) => version + 1);
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    }, []);
    return state.levels && state.levels.length ? state.levels : null;
  }

  // A number input that keeps what is being typed and only hands over valid
  // values (an empty or partial input would otherwise be written as 0).
  function NumberCell({ value, min, max, step, isInteger, label, readOnly, onChange, id }) {
    return h("input", {
      id, type: "number", min, max, step, defaultValue: value, disabled: readOnly || !onChange, "aria-label": label,
      style: INPUT,
      onChange: (event) => {
        const number = Number(event.target.value);
        if (!onChange || event.target.value === "" || Number.isNaN(number) || number < min || number > max) return;
        if (isInteger && !Number.isInteger(number)) return;
        onChange(number);
      },
    });
  }

  function densityCell(props) {
    return h(NumberCell, { ...props, min: MIN_DENSITY, max: MAX_DENSITY, step: 0.01 });
  }

  // One tier: its light shards, then a row per level, a column per room.
  function TierTable({ tiers, levels, tierIndex, readOnly, onChange, forID }) {
    const tier = tiers[tierIndex];
    const roomColumns = levels.reduce((most, level) => Math.max(most, level.rooms), 0);
    const rooms = Array.from({ length: roomColumns }, (_, index) => index);
    const edit = onChange && !readOnly;
    const head = h("tr", null,
      h("th", { style: CELL }, "Étage"),
      rooms.map((room) => h("th", { key: room, style: CELL, title: room === 0 ? "Salle de départ" : undefined }, `S${room + 1}`)),
      h("th", { style: CELL, title: "Salle du boss : cases du boss comprises (jamais moins de dangers que ses cases)" }, "Boss"),
      h("th", { style: CELL, title: "Moyenne des salles à déblayer (sans le boss)" }, "Moyenne"));
    const rows = levels.map((level, levelIndex) => {
      const floor = tier.floors[levelIndex];
      return h("tr", { key: levelIndex },
        h("th", { style: CELL, title: level.slug }, `${levelIndex + 1}${level.missing ? " ?" : ""}`),
        rooms.map((room) => h("td", { key: `${room}/${level.rooms}`, style: CELL },
          room < level.rooms && floor ? densityCell({
            id: tierIndex === 0 && levelIndex === 0 && room === 0 ? forID : undefined,
            value: floor.rooms[room] ?? "", readOnly,
            label: `Palier ${tierIndex}, étage ${levelIndex + 1}, salle ${room + 1} : densité de dangers`,
            onChange: edit ? (density) => onChange(setRoom(tiers, tierIndex, levelIndex, room, density)) : null,
          }) : null)),
        h("td", { style: CELL }, floor && level.boss ? densityCell({
          value: floor.boss, readOnly, label: `Palier ${tierIndex}, étage ${levelIndex + 1} : densité de la salle du boss`,
          onChange: edit ? (density) => onChange(setBoss(tiers, tierIndex, levelIndex, density)) : null,
        }) : "—"),
        h("td", { style: CELL }, floor ? percent(levelAverage(tiers, levels, tierIndex, levelIndex)) : "—"));
    });
    const color = TIER_COLORS[tierIndex % TIER_COLORS.length];
    return h("div", { style: { marginBottom: "12px" } },
      h("div", { style: { fontWeight: "bold", borderLeft: `4px solid ${color}`, paddingLeft: "6px", margin: "8px 0 4px" } },
        `Palier ${tierIndex}`,
        h("span", { style: { fontWeight: "normal", marginLeft: "16px" } }, "Éclats en plus par boss ",
          h(NumberCell, {
            value: tier.boss_light_shards_bonus, min: 0, max: MAX_BONUS, step: 1, isInteger: true, readOnly,
            label: `Palier ${tierIndex} : éclats de lumière en plus par boss`,
            onChange: edit ? (bonus) => onChange(setBonus(tiers, tierIndex, bonus)) : null,
          })),
        h("span", { style: { fontWeight: "normal", marginLeft: "16px" } },
          `moyenne ${percent(meanDensity(tiers, levels, tierIndex))}`,
          tierIndex > 0 ? `, +${extraHazardPercent(tiers, levels, tierIndex)} % de dangers` : "")),
      h("table", { style: { borderCollapse: "collapse" } }, h("thead", null, head), h("tbody", null, rows)));
  }

  function Chart({ tiers, levels }) {
    const [hover, setHover] = React.useState(null);
    const cols = columns(levels);
    const svg = chartSvg(tiers, levels);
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
        `Étage ${hover.column.level + 1}, ${hover.column.room < 0 ? "boss" : `salle ${hover.column.room + 1}`}`),
      tiers.map((_, tier) => h("div", { key: tier },
        h("span", { style: { display: "inline-block", width: "10px", height: "10px", background: TIER_COLORS[tier % TIER_COLORS.length], marginRight: "6px" } }),
        `Palier ${tier} : ${percent(columnDensity(tiers, hover.column, tier))}`)));
    return h("div", {
      style: { position: "relative", maxWidth: `${WIDTH}px`, marginTop: "8px" },
      onMouseMove: onMove, onMouseLeave: () => setHover(null),
    }, h("div", { dangerouslySetInnerHTML: { __html: svg } }), tooltip);
  }

  function Status({ tiers, levels }) {
    const errors = getErrors(tiers, levels);
    const ok = errors.length === 0;
    return h("div", { role: "status", style: { marginTop: "8px", color: ok ? "#1a7f2a" : "#b83232" } },
      ok ? `${tiers.length} palier(s) × ${levels.length} étage(s) ✓` : errors.join(" "));
  }

  function DifficultyView({ value, onChange, forID, readOnly }) {
    const loaded = useLevels();
    const tiers = toTiers(value);
    const levels = loaded ?? levelsFromTiers(tiers);
    const fitted = fitTiers(tiers, levels);
    const edit = onChange && !readOnly;
    React.useEffect(() => {
      if (edit && loaded && tiers.length && !sameShape(tiers, loaded)) onChange(fitted);
    }, [loaded, edit]);
    const button = (label, disabled, action) => h("button", {
      type: "button", disabled: !edit || disabled, style: BUTTON, onClick: () => onChange(action()),
    }, label);
    return h("div", { style: { padding: "4px 0", overflowX: "auto" } },
      h("p", { style: NOTE }, loaded
        ? ["Étages et salles lus dans les données (Donjon, Étages, Boss). ", h("button", { key: "reload", type: "button", onClick: loadLevels }, "Relire")]
        : state.error
          ? `Étages illisibles (${state.error}) : lignes et colonnes enregistrées.`
          : "Ouvrir l'aperçu une fois pour lire les étages et leur nombre de salles ; en attendant, lignes et colonnes enregistrées."),
      fitted.map((_, tierIndex) => h(TierTable, {
        key: `${tierIndex}/${levels.map((level) => level.rooms).join(",")}`,
        tiers: fitted, levels, tierIndex, readOnly, onChange: edit ? onChange : null, forID,
      })),
      edit ? h("div", null,
        button("+ Palier", fitted.length >= MAX_TIERS, () => addTier(fitted, levels)),
        button("− Palier", fitted.length <= 1, () => fitted.slice(0, -1))) : null,
      h(Status, { tiers, levels }),
      fitted.length && levels.length ? h(Chart, { tiers: fitted, levels }) : null);
  }

  function Control(props) {
    const { value, onChange, forID } = props;
    const readOnly = !!props.readonly;
    const empty = toTiers(value).length === 0;
    React.useEffect(() => {
      if (empty && !readOnly) onChange(addTier([], state.levels ?? levelsFromTiers([])));
    }, [empty]);
    if (empty) return h("div", null, "…");
    return h(DifficultyView, { value, onChange, forID, readOnly });
  }

  function Preview({ value }) {
    if (toTiers(value).length === 0) return null;
    return h(DifficultyView, { value, onChange: null, readOnly: true });
  }

  CMS.registerWidget("difficulty-table", Control, Preview);

  // Preview of the difficulty settings: the tables and the chart. Its real job
  // is to hand getCollection() over. Registered under the collection and the
  // file name.
  function DifficultyPreview(props) {
    keepGetCollection(props.getCollection);
    const data = entryData(props.entry);
    return h("div", { style: { padding: "16px" } }, h(DifficultyView, { value: data.tiers, onChange: null, readOnly: true }));
  }
  CMS.registerPreviewTemplate("difficulty", DifficultyPreview);
  CMS.registerPreviewTemplate("difficulty_settings", DifficultyPreview);
})();
