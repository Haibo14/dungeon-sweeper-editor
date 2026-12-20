// Custom Sveltia CMS field type "room-density-table" for the "tier_densities"
// of each data/levels/level_N.json of the game repository
// (docs/data/format-entities.md, docs/game-design/difficulty.md): a table with a
// row per difficulty tier and a column per room to sweep of the level, in
// order along its path (the start room first), then one for the boss room.
// The number of room columns follows « Salles : nombre » (room_count) of the
// entry as it is being typed: a new room takes the value of the last one. The
// stored value is the list the game reads:
// [{ "rooms": [0.1, 0.12, ...], "boss": 0.15 }, ...], tier 0 first.
// The checks mirror LevelData.get_density_errors() of the game: keep them in
// step. The number of tiers is that of the « Difficulté » collection: the
// data checks compare them.
(function () {
  "use strict";

  // LevelTierDensities bounds (0-0.5).
  const MIN_DENSITY = 0;
  const MAX_DENSITY = 0.5;
  const DEFAULT_DENSITY = 0.15;
  // DifficultySettings.MAX_TIERS.
  const MAX_TIERS = 3;
  // LevelData.room_count when left out of the file.
  const DEFAULT_ROOM_COUNT = 6;
  const MAX_ROOMS = 50;

  // --- Pure logic (no DOM), also used by the tests in the browser console. ---

  function plain(value) {
    return value && typeof value.toJS === "function" ? value.toJS() : value;
  }

  // The value as a plain list of tiers, whatever Sveltia hands over.
  function toTiers(value) {
    value = plain(value);
    if (!Array.isArray(value)) return [];
    return value.map((tier) => ({
      rooms: Array.isArray(tier?.rooms) ? tier.rooms.map(Number) : [],
      boss: tier?.boss === undefined || tier?.boss === null || Number.isNaN(Number(tier.boss)) ? DEFAULT_DENSITY : Number(tier.boss),
    }));
  }

  // room_count of the entry's data, its default when missing.
  function roomCountOf(data) {
    const count = Number(plain(data)?.room_count);
    return Number.isInteger(count) && count >= 1 ? Math.min(count, MAX_ROOMS) : DEFAULT_ROOM_COUNT;
  }

  // Every tier with exactly count rooms: cut, or padded with its last value.
  function fitRooms(tiers, count) {
    return tiers.map((tier) => {
      const rooms = tier.rooms.slice(0, count);
      const fill = rooms.length ? rooms[rooms.length - 1] : DEFAULT_DENSITY;
      while (rooms.length < count) rooms.push(fill);
      return { ...tier, rooms };
    });
  }

  // A tier added after the last one, as a copy of it (or the default).
  function addTier(tiers, count) {
    const last = tiers[tiers.length - 1];
    const tier = last ? { rooms: last.rooms.slice(), boss: last.boss } : { rooms: Array(count).fill(DEFAULT_DENSITY), boss: DEFAULT_DENSITY };
    return tiers.concat([tier]);
  }

  function setRoom(tiers, tierIndex, roomIndex, density) {
    return tiers.map((tier, index) => {
      if (index !== tierIndex) return tier;
      const rooms = tier.rooms.slice();
      rooms[roomIndex] = density;
      return { ...tier, rooms };
    });
  }

  function setBoss(tiers, tierIndex, density) {
    return tiers.map((tier, index) => (index === tierIndex ? { ...tier, boss: density } : tier));
  }

  function average(rooms) {
    return rooms.length ? rooms.reduce((sum, density) => sum + density, 0) / rooms.length : 0;
  }

  // LevelData.get_density_errors(), in French; empty when fine. The tier
  // count of the dungeon is checked by the data checks.
  function getErrors(tiers, roomCount) {
    const errors = [];
    if (tiers.length > MAX_TIERS) errors.push(`${tiers.length} paliers, ${MAX_TIERS} au plus.`);
    tiers.forEach((tier, index) => {
      if (tier.rooms.length !== roomCount) errors.push(`Palier ${index} : ${tier.rooms.length} salle(s) au lieu de ${roomCount}.`);
      if (tier.rooms.concat([tier.boss]).some((density) => !(density >= MIN_DENSITY && density <= MAX_DENSITY))) {
        errors.push(`Palier ${index} : densité hors de ${MIN_DENSITY}-${MAX_DENSITY}.`);
      }
    });
    return errors;
  }

  window.RoomDensityTable = { MAX_TIERS, toTiers, roomCountOf, fitRooms, addTier, setRoom, setBoss, average, getErrors };

  // --- Field type ---

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  const CELL = { padding: "2px 4px", textAlign: "center", border: "1px solid #ccc" };
  const INPUT = { width: "4.5em", textAlign: "right" };
  const BUTTON = { marginRight: "8px", marginTop: "8px" };

  function entryData(entry) {
    if (!entry) return {};
    const data = typeof entry.get === "function" ? entry.get("data") : entry.data;
    return plain(data) ?? {};
  }

  // A number input that keeps what is being typed and only hands over valid
  // values (an empty or partial input would otherwise be written as 0).
  function NumberCell({ value, label, readOnly, onChange, id }) {
    return h("input", {
      id, type: "number", min: MIN_DENSITY, max: MAX_DENSITY, step: 0.01, defaultValue: value, disabled: readOnly,
      "aria-label": label, style: INPUT,
      onChange: (event) => {
        const number = Number(event.target.value);
        if (event.target.value === "" || Number.isNaN(number) || number < MIN_DENSITY || number > MAX_DENSITY) return;
        onChange(number);
      },
    });
  }

  function percent(density) {
    return `${(density * 100).toFixed(1).replace(".", ",")} %`;
  }

  function Table({ tiers, roomCount, readOnly, onChange, forID }) {
    const rooms = Array.from({ length: roomCount }, (_, index) => index);
    const head = h("tr", null,
      h("th", { style: CELL }, "Palier"),
      rooms.map((room) => h("th", { key: room, style: CELL, title: room === 0 ? "Salle de départ" : undefined }, room === 0 ? "S1 (départ)" : `S${room + 1}`)),
      h("th", { style: CELL, title: "Salle du boss, si l'étage en a un : dangers en plus des cases du boss" }, "Boss"),
      h("th", { style: CELL, title: "Moyenne des salles à déblayer (sans le boss)" }, "Moyenne"));
    const rows = tiers.map((tier, tierIndex) => h("tr", { key: tierIndex },
      h("th", { style: CELL }, String(tierIndex)),
      rooms.map((room) => h("td", { key: `${room}/${roomCount}`, style: CELL },
        h(NumberCell, {
          id: tierIndex === 0 && room === 0 ? forID : undefined,
          value: tier.rooms[room] ?? "", readOnly,
          label: `Palier ${tierIndex}, salle ${room + 1} : densité de dangers`,
          onChange: onChange ? (density) => onChange(setRoom(tiers, tierIndex, room, density)) : undefined,
        }))),
      h("td", { style: CELL },
        h(NumberCell, {
          value: tier.boss, readOnly, label: `Palier ${tierIndex} : densité de la salle du boss`,
          onChange: onChange ? (density) => onChange(setBoss(tiers, tierIndex, density)) : undefined,
        })),
      h("td", { style: CELL }, percent(average(tier.rooms)))));
    return h("table", { style: { borderCollapse: "collapse" } }, h("thead", null, head), h("tbody", null, rows));
  }

  function Status({ tiers, roomCount }) {
    const errors = getErrors(tiers, roomCount);
    const ok = errors.length === 0;
    return h("div", { role: "status", style: { marginTop: "8px", color: ok ? "#1a7f2a" : "#b83232" } },
      ok ? `${tiers.length} palier(s) × ${roomCount} salle(s) + boss ✓` : errors.join(" "));
  }

  function Control(props) {
    const { value, onChange, forID } = props;
    const readOnly = !!props.readonly;
    const roomCount = roomCountOf(entryData(props.entry));
    const tiers = toTiers(value);
    const fitted = fitRooms(tiers, roomCount);
    const needsFit = tiers.length === 0 || tiers.some((tier) => tier.rooms.length !== roomCount);
    React.useEffect(() => {
      if (!needsFit || readOnly) return;
      onChange(tiers.length === 0 ? [addTier([], roomCount)] : fitted);
    }, [needsFit, roomCount]);
    if (tiers.length === 0) return h("div", null, "…");
    const button = (label, disabled, action) => h("button", {
      type: "button", disabled: readOnly || disabled, style: BUTTON, onClick: () => onChange(action()),
    }, label);
    return h("div", { style: { padding: "4px 0", overflowX: "auto" } },
      h(Table, { key: roomCount, tiers: fitted, roomCount, readOnly, onChange, forID }),
      h("div", null,
        button("+ Palier", fitted.length >= MAX_TIERS, () => addTier(fitted, roomCount)),
        button("− Palier", fitted.length <= 1, () => fitted.slice(0, -1))),
      h(Status, { tiers: fitted, roomCount }));
  }

  function Preview(props) {
    const tiers = toTiers(props.value);
    if (tiers.length === 0) return null;
    const roomCount = roomCountOf(entryData(props.entry));
    return h("div", null, h(Table, { tiers, roomCount: Math.max(roomCount, ...tiers.map((tier) => tier.rooms.length)), readOnly: true }));
  }

  CMS.registerWidget("room-density-table", Control, Preview);
})();
