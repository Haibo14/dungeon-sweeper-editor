// Custom Sveltia CMS field type "difficulty-table" for the "tiers" of
// data/difficulty/difficulty_settings.json of the game repository
// (docs/data/format-player.md, « Les paliers de difficulté », DS-152): a table
// with a row per difficulty tier and a column per level (share of hazard
// cells), then the light shards added to each beaten boss. The stored value is
// the list the game reads: [{ "mine_densities": [0.13, ...], "boss_light_shards_bonus": 0 }, ...].
// The checks mirror DifficultySettings.get_errors() of the game: keep them in step.
(function () {
  "use strict";

  // DifficultyTier.mine_densities and boss_light_shards_bonus bounds.
  const MIN_DENSITY = 0;
  const MAX_DENSITY = 0.5;
  const MAX_BONUS = 999;
  const DEFAULT_DENSITY = 0.15;
  const DEFAULT_LEVELS = 5;
  // DifficultySettings.MAX_TIERS (GD-631: three tiers).
  const MAX_TIERS = 3;

  // --- Pure logic (no DOM), also used by the tests in the browser console. ---

  // The value as a plain list of tiers, whatever Sveltia hands over.
  function toTiers(value) {
    if (value && typeof value.toJS === "function") value = value.toJS();
    if (!Array.isArray(value)) return [];
    return value.map((tier) => ({
      mine_densities: Array.isArray(tier?.mine_densities) ? tier.mine_densities.map(Number) : [],
      boss_light_shards_bonus: Number.isInteger(tier?.boss_light_shards_bonus) ? tier.boss_light_shards_bonus : 0,
    }));
  }

  // The number of level columns: the longest list of densities.
  function levelCount(tiers) {
    return tiers.reduce((count, tier) => Math.max(count, tier.mine_densities.length), 0);
  }

  // Every tier padded to count densities (its last one, or the default),
  // longer lists cut.
  function setLevelCount(tiers, count) {
    return tiers.map((tier) => {
      const densities = tier.mine_densities.slice(0, count);
      const fill = densities.length ? densities[densities.length - 1] : DEFAULT_DENSITY;
      while (densities.length < count) densities.push(fill);
      return { ...tier, mine_densities: densities };
    });
  }

  // A tier added after the last one, as a copy of it (or the default).
  function addTier(tiers) {
    const last = tiers[tiers.length - 1];
    const tier = last
      ? { mine_densities: last.mine_densities.slice(), boss_light_shards_bonus: last.boss_light_shards_bonus }
      : { mine_densities: Array(DEFAULT_LEVELS).fill(DEFAULT_DENSITY), boss_light_shards_bonus: 0 };
    return tiers.concat([tier]);
  }

  function setDensity(tiers, tierIndex, levelIndex, density) {
    return tiers.map((tier, index) => {
      if (index !== tierIndex) return tier;
      const densities = tier.mine_densities.slice();
      densities[levelIndex] = density;
      return { ...tier, mine_densities: densities };
    });
  }

  function setBonus(tiers, tierIndex, bonus) {
    return tiers.map((tier, index) => (index === tierIndex ? { ...tier, boss_light_shards_bonus: bonus } : tier));
  }

  // DifficultySettings.get_extra_hazard_percent(): how many more hazards than
  // tier 0 over every level, as a whole percentage, 0 when not more.
  function extraHazardPercent(tiers, tierIndex) {
    const sum = (tier) => tier.mine_densities.reduce((total, density) => total + density, 0);
    const base = tiers.length ? sum(tiers[0]) : 0;
    if (base <= 0) return 0;
    return Math.max(Math.round((sum(tiers[tierIndex]) / base - 1) * 100), 0);
  }

  // DifficultySettings.get_errors(), in French for the editor; empty when fine.
  // The number of levels of the dungeon is not known here: every tier needs as
  // many densities as the others (the data checks compare it with the dungeon).
  function getErrors(tiers) {
    if (tiers.length === 0) return ["Aucun palier."];
    const errors = [];
    if (tiers.length > MAX_TIERS) errors.push(`${tiers.length} paliers, ${MAX_TIERS} au plus.`);
    const count = levelCount(tiers);
    tiers.forEach((tier, index) => {
      if (tier.mine_densities.length !== count) errors.push(`Palier ${index} : ${tier.mine_densities.length} étage(s) au lieu de ${count}.`);
      if (tier.mine_densities.some((density) => !(density >= MIN_DENSITY && density <= MAX_DENSITY))) {
        errors.push(`Palier ${index} : densité hors de ${MIN_DENSITY}-${MAX_DENSITY}.`);
      }
    });
    return errors;
  }

  window.DifficultyTable = { MAX_TIERS, toTiers, levelCount, setLevelCount, addTier, setDensity, setBonus, extraHazardPercent, getErrors };

  // --- Field type ---

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  const CELL = { padding: "2px 4px", textAlign: "center", border: "1px solid #ccc" };
  const INPUT = { width: "4.5em", textAlign: "right" };
  const BUTTON = { marginRight: "8px", marginTop: "8px" };

  // A number input that keeps what is being typed and only hands over valid
  // values (an empty or partial input would otherwise be written as 0).
  function NumberCell({ value, min, max, step, isInteger, label, readOnly, onChange, id }) {
    return h("input", {
      id, type: "number", min, max, step, defaultValue: value, disabled: readOnly, "aria-label": label,
      style: INPUT,
      onChange: (event) => {
        const number = Number(event.target.value);
        if (event.target.value === "" || Number.isNaN(number) || number < min || number > max) return;
        if (isInteger && !Number.isInteger(number)) return;
        onChange(number);
      },
    });
  }

  function Table({ tiers, readOnly, onChange, forID }) {
    const count = levelCount(tiers);
    const levels = Array.from({ length: count }, (_, index) => index);
    const head = h("tr", null,
      h("th", { style: CELL }, "Palier"),
      levels.map((level) => h("th", { key: level, style: CELL }, `Étage ${level + 1}`)),
      h("th", { style: CELL }, "Éclats en plus par boss"),
      h("th", { style: CELL }, "Dangers"));
    const rows = tiers.map((tier, tierIndex) => h("tr", { key: tierIndex },
      h("th", { style: CELL }, String(tierIndex)),
      levels.map((level) => h("td", { key: `${level}/${count}`, style: CELL },
        h(NumberCell, {
          id: tierIndex === 0 && level === 0 ? forID : undefined,
          value: tier.mine_densities[level] ?? "", min: MIN_DENSITY, max: MAX_DENSITY, step: 0.01, readOnly,
          label: `Palier ${tierIndex}, étage ${level + 1} : densité de dangers`,
          onChange: onChange ? (density) => onChange(setDensity(tiers, tierIndex, level, density)) : undefined,
        }))),
      h("td", { style: CELL },
        h(NumberCell, {
          value: tier.boss_light_shards_bonus, min: 0, max: MAX_BONUS, step: 1, isInteger: true, readOnly,
          label: `Palier ${tierIndex} : éclats de lumière en plus par boss`,
          onChange: onChange ? (bonus) => onChange(setBonus(tiers, tierIndex, bonus)) : undefined,
        })),
      h("td", { style: CELL }, tierIndex === 0 ? "—" : `+${extraHazardPercent(tiers, tierIndex)} %`)));
    return h("table", { style: { borderCollapse: "collapse" } }, h("thead", null, head), h("tbody", null, rows));
  }

  function plural(count, word) {
    return `${count} ${word}${count > 1 ? "s" : ""}`;
  }

  function Status({ tiers }) {
    const errors = getErrors(tiers);
    const ok = errors.length === 0;
    return h("div", { role: "status", style: { marginTop: "8px", color: ok ? "#1a7f2a" : "#b83232" } },
      ok ? `${plural(tiers.length, "palier")} × ${plural(levelCount(tiers), "étage")} ✓` : errors.join(" "));
  }

  function Control(props) {
    const { value, onChange, forID } = props;
    const readOnly = !!props.readonly;
    const tiers = toTiers(value);
    const empty = tiers.length === 0;
    React.useEffect(() => {
      if (empty && !readOnly) onChange(addTier([]));
    }, [empty]);
    if (empty) return h("div", null, "…");
    const count = levelCount(tiers);
    const button = (label, disabled, action) => h("button", {
      type: "button", disabled: readOnly || disabled, style: BUTTON, onClick: () => onChange(action()),
    }, label);
    return h("div", { style: { padding: "4px 0", overflowX: "auto" } },
      h(Table, { tiers, readOnly, onChange, forID }),
      h("div", null,
        button("+ Palier", tiers.length >= MAX_TIERS, () => addTier(tiers)),
        button("− Palier", tiers.length <= 1, () => tiers.slice(0, -1)),
        button("+ Étage", false, () => setLevelCount(tiers, count + 1)),
        button("− Étage", count <= 1, () => setLevelCount(tiers, count - 1))),
      h(Status, { tiers }));
  }

  function Preview({ value }) {
    const tiers = toTiers(value);
    if (tiers.length === 0) return null;
    return h("div", null, h(Table, { tiers, readOnly: true }), h(Status, { tiers }));
  }

  CMS.registerWidget("difficulty-table", Control, Preview);
})();
