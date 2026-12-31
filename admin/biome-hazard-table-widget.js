// Custom Sveltia CMS field type "biome-hazard-table" for the "hazards" of the
// biomes of the game repository (data/biomes/*.json, BiomeData,
// docs/data/format-biomes.md, DS-189): a table with a row per trap or monster
// (weight, tiers, rules) and a column per floor tier with its real chance
// among the hazards of its kind at that tier, to see the whole biome at a
// glance. The stored value is unchanged: the list of TrapSpawn and
// MonsterSpawn objects the game reads. Only the touched values change: the
// order of the keys and of the entries is kept, a new trap goes after the
// last trap. The checks mirror BiomeData.get_errors() and
// HazardSpawn.get_rule_errors() of the game: keep them in step.
(function () {
  "use strict";

  // HazardSpawn bounds (schema/trap_spawn.schema.json, monster_spawn).
  const MAX_WEIGHT = 9999;
  const MAX_TIER = 20;
  const MAX_LIMIT = 99;
  // Floor tiers shown at least (data/levels/: tiers 1 to 5).
  const SHOWN_TIERS = 5;
  const KINDS = {
    TrapSpawn: { field: "trap", folder: "traps", label: "Piège", plural: "Pièges" },
    MonsterSpawn: { field: "monster", folder: "monsters", label: "Monstre", plural: "Monstres" },
  };
  const RULE_LABELS = { MaxPerRoomRule: "par salle", MaxPerGroupRule: "par groupe" };
  // Traps and monsters offered by « + Piège » and « + Monstre » (data/traps/,
  // data/monsters/ on 2026-12-16): to keep up to date by hand, like
  // « hazard_types » of the dungeon. Another one can be typed as a reference.
  const KNOWN = {
    TrapSpawn: {
      "traps/spike_trap": "Spike trap",
      "traps/glue_trap": "Glue trap",
      "traps/blade_trap": "Blade trap",
      "traps/fire_trap": "Fire trap",
      "traps/shield_break_trap": "Shield break trap",
      "traps/blinding_flash": "Blinding Flash",
    },
    MonsterSpawn: {
      "monsters/chort": "Chort",
      "monsters/doc": "Doc",
      "monsters/goblin": "Goblin",
      "monsters/ice_zombie": "Frost Mandrake",
      "monsters/imp": "Imp",
      "monsters/masked_orc": "Masked Orc",
      "monsters/muddy": "Muddy",
      "monsters/necromancer": "Necromancer",
      "monsters/orc_shaman": "Orc Shaman",
      "monsters/orc_warrior": "Orc Warrior",
      "monsters/skeleton": "Skeleton",
      "monsters/slug": "Slug",
      "monsters/small_swampy": "Small Swampy",
      "monsters/tiny_slug": "Tiny Slug",
      "monsters/tiny_swampy": "Tiny Swampy",
      "monsters/tiny_zombie": "Tiny Mandrake",
      "monsters/wogol": "Wogol",
      "monsters/zombie": "Mandrake",
    },
  };

  // --- Pure logic (no DOM), also used by the tests in the browser console. ---

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function plain(value) {
    return value && typeof value.toJS === "function" ? value.toJS() : value;
  }

  // The value as a plain list of hazard objects, whatever Sveltia hands over.
  function toHazards(value) {
    value = plain(value);
    if (!Array.isArray(value)) return [];
    return value.filter((hazard) => hazard && typeof hazard === "object").map(clone);
  }

  function isMonster(hazard) {
    return hazard.type === "MonsterSpawn";
  }

  function referenceOf(hazard) {
    const kind = KINDS[hazard.type];
    return kind ? String(hazard[kind.field] || "") : "";
  }

  // The display name of a reference: known name, else its id in words.
  function nameOf(reference) {
    for (const names of Object.values(KNOWN)) {
      if (reference in names) return names[reference];
    }
    const id = String(reference).split("/").pop() || "?";
    const words = id.replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  // HazardSpawn defaults: weight 1, tiers 0 (no limit), no rules.
  function weightOf(hazard) {
    return typeof hazard.weight === "number" && hazard.weight >= 0 ? hazard.weight : 1;
  }

  function tierOf(hazard, field) {
    return Number.isInteger(hazard[field]) ? hazard[field] : 0;
  }

  function rulesOf(hazard) {
    return isMonster(hazard) && Array.isArray(hazard.rules) ? hazard.rules : [];
  }

  function limitOf(rule) {
    return Number.isInteger(rule.limit) && rule.limit >= 1 ? rule.limit : 1;
  }

  // HazardSpawn.is_available.
  function isAvailable(hazard, tier) {
    const low = tierOf(hazard, "min_tier");
    const high = tierOf(hazard, "max_tier");
    return (low <= 0 || tier >= low) && (high <= 0 || tier <= high);
  }

  // HazardSpawn.get_weight: 0 without a trap or monster.
  function effectiveWeight(hazard) {
    return referenceOf(hazard) ? weightOf(hazard) : 0;
  }

  // The tier columns: 1 to SHOWN_TIERS, or to the highest tier written.
  function tierCount(hazards) {
    return hazards.reduce((count, hazard) =>
      Math.max(count, tierOf(hazard, "min_tier"), tierOf(hazard, "max_tier")), SHOWN_TIERS);
  }

  // The chance (0 to 1) of the hazard at index among the available hazards of
  // its kind at tier, or null when it does not come out at that tier.
  function chanceAt(hazards, index, tier) {
    const hazard = hazards[index];
    if (!isAvailable(hazard, tier)) return null;
    const total = hazards
      .filter((other) => other.type === hazard.type && isAvailable(other, tier))
      .reduce((sum, other) => sum + effectiveWeight(other), 0);
    return total > 0 ? effectiveWeight(hazard) / total : 0;
  }

  // BiomeData.get_errors(tier), in words.
  function errorsAt(hazards, tier) {
    const available = hazards.filter((hazard) => isAvailable(hazard, tier) && effectiveWeight(hazard) > 0);
    if (available.length === 0) return ["aucun danger de poids > 0"];
    const monsters = available.filter(isMonster);
    if (monsters.length > 0 && !monsters.some((hazard) => rulesOf(hazard).length === 0)) {
      return ["tous les monstres ont une règle, il en faut un sans règle"];
    }
    return [];
  }

  function withHazard(hazards, index, change) {
    return hazards.map((hazard, position) => {
      if (position !== index) return hazard;
      const copy = clone(hazard);
      change(copy);
      return copy;
    });
  }

  // Sets weight, min_tier or max_tier; null removes the key (the default).
  function setField(hazards, index, field, value) {
    return withHazard(hazards, index, (hazard) => {
      if (value === null) delete hazard[field];
      else hazard[field] = value;
    });
  }

  function setRule(hazards, index, ruleIndex, type, limit) {
    return withHazard(hazards, index, (hazard) => {
      if (!Array.isArray(hazard.rules)) return;
      const rule = hazard.rules[ruleIndex];
      if (!rule) return;
      rule.type = type;
      rule.limit = limit;
    });
  }

  function addRule(hazards, index) {
    return withHazard(hazards, index, (hazard) => {
      if (!Array.isArray(hazard.rules)) hazard.rules = [];
      hazard.rules.push({ type: "MaxPerRoomRule", limit: 1 });
    });
  }

  // The last rule removed takes the « rules » key with it.
  function removeRule(hazards, index, ruleIndex) {
    return withHazard(hazards, index, (hazard) => {
      if (!Array.isArray(hazard.rules)) return;
      hazard.rules.splice(ruleIndex, 1);
      if (hazard.rules.length === 0) delete hazard.rules;
    });
  }

  function removeHazard(hazards, index) {
    return hazards.filter((_, position) => position !== index);
  }

  // A new entry of weight 1: a trap after the last trap (or first), a
  // monster at the end.
  function addHazard(hazards, type, reference) {
    const kind = KINDS[type];
    const entry = { type, [kind.field]: reference, weight: 1 };
    if (type === "MonsterSpawn") return hazards.concat([entry]);
    let insertAt = 0;
    hazards.forEach((hazard, position) => { if (hazard.type === "TrapSpawn") insertAt = position + 1; });
    const result = hazards.slice();
    result.splice(insertAt, 0, entry);
    return result;
  }

  // The indexes of the entries of one kind, in their order in the list.
  function indexesOf(hazards, type) {
    return hazards.map((hazard, index) => (hazard.type === type ? index : -1)).filter((index) => index >= 0);
  }

  // The errors of tiers, each once with its tiers: "paliers 1, 2 : …".
  function problemsByError(hazards, tiers) {
    const byError = new Map();
    tiers.forEach((tier) => errorsAt(hazards, tier).forEach((error) => {
      if (!byError.has(error)) byError.set(error, []);
      byError.get(error).push(tier);
    }));
    return Array.from(byError, ([error, list]) =>
      `palier${list.length > 1 ? "s" : ""} ${list.join(", ")} : ${error}`);
  }

  function percent(chance) {
    if (chance === null) return "·";
    if (chance > 0 && chance < 0.01) return "<1%";
    return `${Math.round(chance * 100)}%`;
  }

  window.BiomeHazardTable = {
    toHazards, nameOf, isAvailable, tierCount, chanceAt, errorsAt, setField,
    setRule, addRule, removeRule, removeHazard, addHazard, indexesOf, problemsByError, percent,
  };

  // --- Field type ---

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  const CELL = { padding: "2px 4px", textAlign: "center", border: "1px solid #ccc", whiteSpace: "nowrap" };
  const HEAD = { ...CELL, textAlign: "left", fontWeight: "normal" };
  const SECTION = { ...CELL, textAlign: "left", fontWeight: "bold" };
  // Translucent: readable in the light and the dark theme of Sveltia.
  const OFF = { ...CELL, opacity: 0.35 };
  const ERROR = "rgba(220, 40, 40, 0.25)";
  const INPUT = { width: "3.5em", textAlign: "right", background: "transparent", color: "inherit" };
  const SELECT = { background: "transparent", color: "inherit" };
  const SMALL_BUTTON = { marginLeft: "4px", padding: "0 4px" };

  // A number input that keeps what is being typed and only hands over valid
  // values; it follows the stored value while not being typed in. Emptied, it
  // hands over null when leaving the cell. Read-only: text.
  function NumberCell({ value, label, min, max, step, integer, readOnly, onChange }) {
    const shown = value ?? "";
    const [text, setText] = React.useState(String(shown));
    const [editing, setEditing] = React.useState(false);
    React.useEffect(() => {
      if (!editing) setText(String(shown));
    }, [shown, editing]);
    if (readOnly) return h("span", { "aria-label": label }, value === null ? "–" : String(shown));
    return h("input", {
      type: "number", min, max, step, value: text, "aria-label": label, placeholder: "–", style: INPUT,
      onFocus: () => setEditing(true),
      onChange: (event) => {
        setText(event.target.value);
        const number = Number(event.target.value);
        if (event.target.value === "" || !Number.isFinite(number) || number < min || number > max) return;
        if (integer && !Number.isInteger(number)) return;
        onChange(number);
      },
      onBlur: (event) => {
        setEditing(false);
        if (event.target.value === "" && value !== null) onChange(null);
        else setText(String(shown));
      },
    });
  }

  function RulesCell({ hazards, index, readOnly, onChange }) {
    const hazard = hazards[index];
    if (!isMonster(hazard)) return null;
    const name = nameOf(referenceOf(hazard));
    const rules = rulesOf(hazard).map((rule, ruleIndex) => {
      const type = rule.type in RULE_LABELS ? rule.type : "MaxPerRoomRule";
      if (readOnly) return h("div", { key: ruleIndex }, `≤ ${limitOf(rule)} ${RULE_LABELS[type]}`);
      return h("div", { key: ruleIndex },
        "≤ ",
        h(NumberCell, {
          value: limitOf(rule), label: `${name} : maximum`, min: 1, max: MAX_LIMIT, step: 1, integer: true,
          onChange: (limit) => onChange(setRule(hazards, index, ruleIndex, type, limit ?? 1)),
        }),
        " ",
        h("select", {
          value: type, style: SELECT, "aria-label": `${name} : sorte de règle`,
          onChange: (event) => onChange(setRule(hazards, index, ruleIndex, event.target.value, limitOf(rule))),
        }, Object.entries(RULE_LABELS).map(([key, text]) => h("option", { key, value: key }, text))),
        h("button", {
          type: "button", style: SMALL_BUTTON, title: "Retirer la règle", "aria-label": `${name} : retirer la règle`,
          onClick: () => onChange(removeRule(hazards, index, ruleIndex)),
        }, "×"));
    });
    return h("div", null, rules,
      readOnly ? null : h("button", {
        type: "button", style: { padding: "0 4px" }, title: "Ajouter une règle (au plus 1 par salle)",
        onClick: () => onChange(addRule(hazards, index)),
      }, "+ Règle"));
  }

  function HazardRow({ hazards, index, tiers, errorTiers, readOnly, onChange }) {
    const hazard = hazards[index];
    const name = nameOf(referenceOf(hazard));
    const number = (field, value, label, props) => h("td", { style: CELL }, h(NumberCell, {
      value, label: `${name} : ${label}`, readOnly, ...props,
      onChange: (next) => onChange(setField(hazards, index, field, next)),
    }));
    return h("tr", null,
      h("th", { style: HEAD, title: referenceOf(hazard) }, name,
        readOnly ? null : h("button", {
          type: "button", style: SMALL_BUTTON, title: `Retirer « ${name} » du biome`,
          "aria-label": `Retirer ${name}`, onClick: () => onChange(removeHazard(hazards, index)),
        }, "×")),
      number("weight", "weight" in hazard ? weightOf(hazard) : null, "poids (vide = 1)",
        { min: 0, max: MAX_WEIGHT, step: 0.1, integer: false }),
      number("min_tier", tierOf(hazard, "min_tier") || null, "palier min (vide = dès le palier 1)",
        { min: 0, max: MAX_TIER, step: 1, integer: true }),
      number("max_tier", tierOf(hazard, "max_tier") || null, "palier max (vide = sans limite)",
        { min: 0, max: MAX_TIER, step: 1, integer: true }),
      h("td", { style: { ...CELL, textAlign: "left" } }, h(RulesCell, { hazards, index, readOnly, onChange })),
      tiers.map((tier) => {
        const chance = chanceAt(hazards, index, tier);
        const style = chance === null ? OFF : CELL;
        return h("td", {
          key: tier, style: errorTiers.includes(tier) ? { ...style, background: ERROR } : style,
          title: chance === null ? `Absent au palier ${tier}` : `Palier ${tier} : chance parmi les ${KINDS[hazard.type].plural.toLowerCase()} du biome`,
        }, percent(chance));
      }));
  }

  function Table({ hazards, readOnly, onChange }) {
    const tiers = Array.from({ length: tierCount(hazards) }, (_, index) => index + 1);
    const errorTiers = tiers.filter((tier) => errorsAt(hazards, tier).length > 0);
    const head = h("tr", null,
      h("th", { style: HEAD }, ""),
      h("th", { style: CELL }, "Poids"),
      h("th", { style: CELL }, "Min"),
      h("th", { style: CELL }, "Max"),
      h("th", { style: CELL }, "Règles"),
      tiers.map((tier) => h("th", {
        key: tier, style: errorTiers.includes(tier) ? { ...CELL, background: ERROR } : CELL,
      }, `P${tier}`)));
    const body = [];
    Object.entries(KINDS).forEach(([type, kind]) => {
      body.push(h("tr", { key: type }, h("td", { style: SECTION, colSpan: tiers.length + 5 }, kind.plural)));
      const indexes = indexesOf(hazards, type);
      if (indexes.length === 0) {
        body.push(h("tr", { key: `${type}-empty` }, h("td", { style: { ...CELL, textAlign: "left" }, colSpan: tiers.length + 5 }, "Aucun")));
      }
      indexes.forEach((index) => body.push(h(HazardRow, {
        key: `${index}/${hazards.length}`, hazards, index, tiers, errorTiers, readOnly, onChange,
      })));
    });
    return h("table", { style: { borderCollapse: "collapse" } }, h("thead", null, head), h("tbody", null, body));
  }

  // The choice of a new trap or monster: a known one not in the biome yet,
  // or a typed reference.
  function AddHazard({ hazards, type, onChange }) {
    const kind = KINDS[type];
    const used = hazards.map(referenceOf);
    const offered = Object.entries(KNOWN[type]).filter(([reference]) => !used.includes(reference));
    const [choice, setChoice] = React.useState("");
    const [typed, setTyped] = React.useState("");
    const reference = choice === "other" ? typed.trim() : choice;
    const valid = reference.startsWith(`${kind.folder}/`) && reference.length > kind.folder.length + 1;
    return h("span", { style: { marginRight: "16px", display: "inline-block", marginTop: "8px" } },
      h("select", {
        value: choice, style: { ...SELECT, marginRight: "4px" }, "aria-label": `${kind.label} à ajouter`,
        onChange: (event) => setChoice(event.target.value),
      },
      h("option", { value: "" }, `${kind.label}…`),
      offered.map(([key, text]) => h("option", { key, value: key }, text)),
      h("option", { value: "other" }, "Autre (référence)")),
      choice === "other" ? h("input", {
        type: "text", value: typed, placeholder: `${kind.folder}/id`, style: { marginRight: "4px" },
        "aria-label": `Référence du ${kind.label.toLowerCase()}`, onChange: (event) => setTyped(event.target.value),
      }) : null,
      h("button", {
        type: "button", disabled: !valid, onClick: () => {
          onChange(addHazard(hazards, type, reference));
          setChoice("");
          setTyped("");
        },
      }, `+ ${kind.label}`));
  }

  function Status({ hazards }) {
    const tiers = Array.from({ length: tierCount(hazards) }, (_, index) => index + 1);
    const problems = problemsByError(hazards, tiers);
    const help = "% = chance parmi les dangers de sa sorte à ce palier (chaque case tire d'abord piège ou monstre selon la chance de monstre du donjon) · « · » = absent · vide = valeur par défaut";
    return h("div", { role: "status", style: { marginTop: "8px" } },
      problems.length > 0
        ? h("div", { style: { background: ERROR, padding: "2px 6px", marginBottom: "4px" } }, `⚠ ${problems.join(" ; ")} (seulement grave sur un étage de ce palier qui liste ce biome)`)
        : null,
      h("div", { style: { opacity: 0.8 } }, help));
  }

  function Control(props) {
    const { value, onChange } = props;
    const readOnly = !!props.readonly;
    const hazards = toHazards(value);
    // Sveltia ignores an empty list: null clears the field.
    const change = (next) => onChange(next.length > 0 ? next : null);
    return h("div", { style: { padding: "4px 0", overflowX: "auto" } },
      h(Table, { hazards, readOnly, onChange: change }),
      readOnly ? null : h("div", null,
        h(AddHazard, { hazards, type: "TrapSpawn", onChange: change }),
        h(AddHazard, { hazards, type: "MonsterSpawn", onChange: change })),
      h(Status, { hazards }));
  }

  function Preview({ value }) {
    const hazards = toHazards(value);
    if (hazards.length === 0) return null;
    return h("div", { style: { overflowX: "auto" } }, h(Table, { hazards, readOnly: true, onChange: () => {} }));
  }

  CMS.registerWidget("biome-hazard-table", Control, Preview);
})();
