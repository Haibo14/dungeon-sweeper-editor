// Custom Sveltia CMS field type "monster-tier-table" for the "tiers" of the
// monsters of the game repository (data/monsters/*.json, MonsterTier,
// docs/data/format-entities.md, « Un monstre », DS-161): a table with a column
// per tier and a row per stat, then a row per attack effect, to compare the
// tiers at a glance. The stored value is unchanged: the list of MonsterTier
// objects the game reads. Only the touched values change: the order of the
// keys and of the effects of each tier is kept.
(function () {
  "use strict";

  // MonsterTier fields: [key, label, min, max, default] (schema/monster_tier.schema.json).
  const STATS = [
    ["max_health", "PV max", 1, 99, 1],
    ["armor", "Armure", 0, 99, 0],
    ["resistance", "Résistance", 0, 99, 0],
    ["attack_range", "Portée", 1, 10, 1],
    ["movement", "Déplacement", 1, 10, 1],
  ];
  const STAT_HINTS = {
    max_health: "Vide = 1.",
    armor: "Points de bouclier reçus juste avant sa première attaque.",
    resistance: "Dégâts retirés de chaque coup reçu (jamais sous 1), en statut « Résistance » au début du combat.",
    attack_range: "En cases : 1 = les 8 cases autour, au-delà sans diagonales.",
    movement: "Cases parcourues par tour de combat, diagonales comprises.",
  };
  // Effect amount bounds (schema/effect.schema.json).
  const MIN_AMOUNT = 1;
  const MAX_AMOUNT = 99;
  const EFFECT_LABELS = {
    DamageEffect: "Dégâts",
    HealEffect: "Soin",
    StrengthEffect: "Force",
    WeaknessEffect: "Faiblesse",
    ShieldBreakEffect: "Brise-bouclier",
    StatusEffect: "Statut",
  };
  const STATUS_LABELS = {
    STRENGTH: "Force",
    FEEBLE: "Dégâts en moins",
    WEAKNESS: "Faiblesse",
    RESISTANCE: "Résistance",
    HASTE: "Vitesse",
    SLOW: "Lenteur",
    RANGE_UP: "Portée +",
    RANGE_DOWN: "Portée −",
  };
  const DURATION_LABELS = { FIGHT: "combat", FLOOR: "étage" };

  // --- Pure logic (no DOM), also used by the tests in the browser console. ---

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  // The value as a plain list of tier objects, whatever Sveltia hands over.
  function toTiers(value) {
    if (value && typeof value.toJS === "function") value = value.toJS();
    if (!Array.isArray(value)) return [];
    return value.filter((tier) => tier && typeof tier === "object").map(clone);
  }

  function defaultTier() {
    return {
      max_health: 1,
      attacks: [{ effects: [{ type: "DamageEffect", amount: 1 }] }],
      attack_range: 1,
      movement: 1,
      armor: 0,
      resistance: 0,
    };
  }

  function attacksOf(tier) {
    return Array.isArray(tier.attacks) ? tier.attacks : [];
  }

  function effectsOf(tier, attackIndex) {
    const attack = attacksOf(tier)[attackIndex];
    return attack && Array.isArray(attack.effects) ? attack.effects : [];
  }

  // What makes two effects the same row: their class, and for a status the
  // status, its duration and who gets it.
  function signature(effect) {
    if (effect.type !== "StatusEffect") return String(effect.type);
    return ["StatusEffect", effect.status, effect.duration || "FIGHT", effect.on_source ? "source" : "target"].join("|");
  }

  // Row key of each effect of one attack of one tier: its signature and its
  // rank among the effects of the same signature ("DamageEffect#0").
  function effectKeys(effects) {
    const seen = {};
    return effects.map((effect) => {
      const sig = signature(effect);
      const rank = seen[sig] || 0;
      seen[sig] = rank + 1;
      return `${sig}#${rank}`;
    });
  }

  function attackCount(tiers) {
    return tiers.reduce((count, tier) => Math.max(count, attacksOf(tier).length), 0);
  }

  // The effect rows of one attack, in the order of their first appearance,
  // each with a template (the effect without its amount) for new cells.
  function effectRows(tiers, attackIndex) {
    const rows = [];
    const index = {};
    tiers.forEach((tier) => {
      const effects = effectsOf(tier, attackIndex);
      effectKeys(effects).forEach((key, position) => {
        if (key in index) return;
        const template = clone(effects[position]);
        delete template.amount;
        index[key] = rows.length;
        rows.push({ key, template });
      });
    });
    return rows;
  }

  function effectLabel(template) {
    const name = EFFECT_LABELS[template.type] || template.type;
    if (template.type !== "StatusEffect") return name;
    const status = STATUS_LABELS[template.status] || template.status || "?";
    const duration = DURATION_LABELS[template.duration || "FIGHT"] || template.duration;
    return `${name} ${status} (${duration}${template.on_source ? ", au porteur" : ""})`;
  }

  function statValue(tier, stat) {
    const [key, , , , fallback] = stat;
    return Number.isInteger(tier[key]) ? tier[key] : fallback;
  }

  // The amount of the effect of this row in this tier, or null when absent.
  function effectValue(tier, attackIndex, key) {
    const effects = effectsOf(tier, attackIndex);
    const position = effectKeys(effects).indexOf(key);
    if (position < 0) return null;
    return Number.isInteger(effects[position].amount) ? effects[position].amount : 1;
  }

  function withTier(tiers, tierIndex, change) {
    return tiers.map((tier, index) => {
      if (index !== tierIndex) return tier;
      const copy = clone(tier);
      change(copy);
      return copy;
    });
  }

  function setStat(tiers, tierIndex, key, value) {
    return withTier(tiers, tierIndex, (tier) => { tier[key] = value; });
  }

  // Pads the attacks of a tier up to attackIndex with empty attacks.
  function ensureAttack(tier, attackIndex) {
    if (!Array.isArray(tier.attacks)) tier.attacks = [];
    while (tier.attacks.length <= attackIndex) tier.attacks.push({ effects: [] });
    if (!Array.isArray(tier.attacks[attackIndex].effects)) tier.attacks[attackIndex].effects = [];
    return tier.attacks[attackIndex].effects;
  }

  // Sets the amount of an effect; an absent effect is added after the effects
  // of the rows above it (rowKeys: the keys of every row of the attack, in order).
  function setEffect(tiers, tierIndex, attackIndex, rowKeys, key, template, amount) {
    return withTier(tiers, tierIndex, (tier) => {
      const effects = ensureAttack(tier, attackIndex);
      const keys = effectKeys(effects);
      const position = keys.indexOf(key);
      if (position >= 0) {
        effects[position].amount = amount;
        return;
      }
      const above = rowKeys.slice(0, rowKeys.indexOf(key));
      let insertAt = 0;
      keys.forEach((other, index) => { if (above.includes(other)) insertAt = index + 1; });
      const effect = { type: template.type, amount };
      Object.keys(template).forEach((field) => { if (field !== "type") effect[field] = template[field]; });
      effects.splice(insertAt, 0, effect);
    });
  }

  function removeEffect(tiers, tierIndex, attackIndex, key) {
    return withTier(tiers, tierIndex, (tier) => {
      const effects = effectsOf(tier, attackIndex);
      const position = effectKeys(effects).indexOf(key);
      if (position >= 0) effects.splice(position, 1);
    });
  }

  function removeEffectRow(tiers, attackIndex, key) {
    return tiers.reduce((result, _, tierIndex) => removeEffect(result, tierIndex, attackIndex, key), tiers);
  }

  // A new effect row: the effect added at the end of the attack in every tier.
  function addEffectRow(tiers, attackIndex, template) {
    return tiers.map((tier) => {
      const copy = clone(tier);
      const effect = { type: template.type, amount: 1 };
      Object.keys(template).forEach((field) => { if (field !== "type" && field !== "amount") effect[field] = template[field]; });
      ensureAttack(copy, attackIndex).push(effect);
      return copy;
    });
  }

  function addAttack(tiers) {
    const count = attackCount(tiers);
    return tiers.map((tier) => {
      const copy = clone(tier);
      if (count > 0) ensureAttack(copy, count - 1);
      else if (!Array.isArray(copy.attacks)) copy.attacks = [];
      copy.attacks.push({ effects: [{ type: "DamageEffect", amount: 1 }] });
      return copy;
    });
  }

  function removeLastAttack(tiers) {
    const count = attackCount(tiers);
    return tiers.map((tier) => {
      if (attacksOf(tier).length < count) return tier;
      const copy = clone(tier);
      copy.attacks.splice(count - 1, 1);
      return copy;
    });
  }

  // A tier added after the last one, as a copy of it (or the default).
  function addTier(tiers) {
    const last = tiers[tiers.length - 1];
    return tiers.concat([last ? clone(last) : defaultTier()]);
  }

  function removeLastTier(tiers) {
    return tiers.length > 1 ? tiers.slice(0, -1) : tiers;
  }

  window.MonsterTierTable = {
    STATS, toTiers, defaultTier, signature, effectKeys, attackCount, effectRows, effectLabel,
    statValue, effectValue, setStat, setEffect, removeEffect, removeEffectRow, addEffectRow,
    addAttack, removeLastAttack, addTier, removeLastTier,
  };

  // --- Field type ---

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  const CELL = { padding: "2px 4px", textAlign: "center", border: "1px solid #ccc" };
  const HEAD = { ...CELL, textAlign: "left", fontWeight: "normal", whiteSpace: "nowrap" };
  const SECTION = { ...CELL, textAlign: "left", fontWeight: "bold" };
  // Translucent: readable in the light and the dark theme of Sveltia.
  const CHANGED = "rgba(255, 190, 0, 0.3)";
  const INPUT = { width: "3.5em", textAlign: "right", background: "transparent", color: "inherit" };
  const BUTTON = { marginRight: "8px", marginTop: "8px" };
  const SMALL_BUTTON = { marginLeft: "6px", padding: "0 4px" };

  // A number input that keeps what is being typed and only hands over valid
  // values; it follows the stored value while not being typed in. Emptied
  // (allowEmpty), it hands over null when leaving the cell. Read-only: text.
  function NumberCell({ value, min, max, label, readOnly, allowEmpty, onChange, id }) {
    const shown = value ?? "";
    const [text, setText] = React.useState(String(shown));
    const [editing, setEditing] = React.useState(false);
    React.useEffect(() => {
      if (!editing) setText(String(shown));
    }, [shown, editing]);
    if (readOnly) return h("span", { "aria-label": label }, value === null ? "–" : String(shown));
    return h("input", {
      id, type: "number", min, max, step: 1, value: text,
      "aria-label": label, placeholder: allowEmpty ? "–" : undefined, style: INPUT,
      onFocus: () => setEditing(true),
      onChange: (event) => {
        setText(event.target.value);
        const number = Number(event.target.value);
        if (event.target.value === "" || !Number.isInteger(number) || number < min || number > max) return;
        onChange(number);
      },
      onBlur: (event) => {
        setEditing(false);
        if (allowEmpty && event.target.value === "" && value !== null) onChange(null);
        else setText(String(shown));
      },
    });
  }

  function cellStyle(changed) {
    return changed ? { ...CELL, background: CHANGED } : CELL;
  }

  function Table({ tiers, readOnly, onChange, forID }) {
    const columns = tiers.map((_, index) => index);
    const width = tiers.length + 1;
    const head = h("tr", null,
      h("th", { style: HEAD }, ""),
      columns.map((index) => h("th", { key: index, style: CELL }, `Palier ${index + 1}`)));

    const statRows = STATS.map((stat, statIndex) => h("tr", { key: stat[0] },
      h("th", { style: HEAD, title: STAT_HINTS[stat[0]] }, stat[1]),
      columns.map((index) => {
        const value = statValue(tiers[index], stat);
        const changed = index > 0 && value !== statValue(tiers[index - 1], stat);
        return h("td", { key: `${index}/${tiers.length}`, style: cellStyle(changed) },
          h(NumberCell, {
            id: statIndex === 0 && index === 0 ? forID : undefined,
            value, min: stat[2], max: stat[3], readOnly,
            label: `Palier ${index + 1} : ${stat[1]}`,
            onChange: (number) => onChange(setStat(tiers, index, stat[0], number)),
          }));
      })));

    const attackRows = [];
    const count = attackCount(tiers);
    for (let attack = 0; attack < count; attack++) {
      const rows = effectRows(tiers, attack);
      const rowKeys = rows.map((row) => row.key);
      attackRows.push(h("tr", { key: `attack${attack}` },
        h("th", { style: SECTION, colSpan: width }, count > 1 ? `Attaque ${attack + 1}` : "Attaque")));
      if (rows.length === 0) {
        attackRows.push(h("tr", { key: `attack${attack}/empty` },
          h("td", { style: { ...CELL, textAlign: "left" }, colSpan: width }, "Aucun effet")));
      }
      rows.forEach((row) => {
        const label = effectLabel(row.template);
        attackRows.push(h("tr", { key: `attack${attack}/${row.key}` },
          h("th", { style: HEAD }, label,
            readOnly ? null : h("button", {
              type: "button", style: SMALL_BUTTON, title: `Retirer « ${label} » de tous les paliers`,
              "aria-label": `Retirer ${label}`, onClick: () => onChange(removeEffectRow(tiers, attack, row.key)),
            }, "×")),
          columns.map((index) => {
            const value = effectValue(tiers[index], attack, row.key);
            const changed = index > 0 && value !== effectValue(tiers[index - 1], attack, row.key);
            return h("td", { key: `${index}/${tiers.length}`, style: cellStyle(changed) },
              h(NumberCell, {
                value, min: MIN_AMOUNT, max: MAX_AMOUNT, readOnly, allowEmpty: true,
                label: `Palier ${index + 1} : ${label} (vide = absent)`,
                onChange: (number) => onChange(number === null
                  ? removeEffect(tiers, index, attack, row.key)
                  : setEffect(tiers, index, attack, rowKeys, row.key, row.template, number)),
              }));
          })));
      });
    }

    return h("table", { style: { borderCollapse: "collapse" } },
      h("thead", null, head), h("tbody", null, statRows, attackRows));
  }

  // The choice of a new effect row: its class, and the status fields.
  function AddEffect({ tiers, onChange }) {
    const [type, setType] = React.useState("DamageEffect");
    const [status, setStatus] = React.useState("SLOW");
    const [duration, setDuration] = React.useState("FIGHT");
    const [onSource, setOnSource] = React.useState(false);
    const [attack, setAttack] = React.useState(0);
    const count = attackCount(tiers);
    const select = (value, set, options, label) => h("select", {
      value, "aria-label": label, style: { marginRight: "6px" }, onChange: (event) => set(event.target.value),
    }, Object.entries(options).map(([key, text]) => h("option", { key, value: key }, text)));
    const attacks = {};
    for (let index = 0; index < Math.max(count, 1); index++) attacks[index] = `Attaque ${index + 1}`;
    const add = () => {
      const template = { type };
      if (type === "StatusEffect") {
        template.status = status;
        template.duration = duration;
        template.on_source = onSource;
      }
      onChange(addEffectRow(tiers, Math.min(Number(attack), Math.max(count - 1, 0)), template));
    };
    return h("div", { style: { marginTop: "8px" } },
      count > 1 ? select(attack, setAttack, attacks, "Attaque") : null,
      select(type, setType, EFFECT_LABELS, "Sorte d'effet"),
      type === "StatusEffect" ? select(status, setStatus, STATUS_LABELS, "Statut") : null,
      type === "StatusEffect" ? select(duration, setDuration, { FIGHT: "Jusqu'à la fin du combat", FLOOR: "Jusqu'à la fin de l'étage" }, "Durée") : null,
      type === "StatusEffect" ? h("label", { style: { marginRight: "6px" } },
        h("input", { type: "checkbox", checked: onSource, onChange: (event) => setOnSource(event.target.checked) }),
        " Au porteur") : null,
      h("button", { type: "button", onClick: add }, "+ Effet"));
  }

  function plural(count, word) {
    return `${count} ${word}${count > 1 ? "s" : ""}`;
  }

  function Status({ tiers }) {
    return h("div", { role: "status", style: { marginTop: "8px", opacity: 0.8 } },
      `${plural(tiers.length, "palier")} · surligné = différent du palier précédent · effet vide = absent`);
  }

  function Control(props) {
    const { value, onChange, forID } = props;
    const readOnly = !!props.readonly;
    const tiers = toTiers(value);
    const empty = tiers.length === 0;
    React.useEffect(() => {
      if (empty && !readOnly) onChange([defaultTier()]);
    }, [empty]);
    if (empty) return h("div", null, "…");
    const count = attackCount(tiers);
    const button = (label, disabled, action) => h("button", {
      type: "button", disabled: readOnly || disabled, style: BUTTON, onClick: () => onChange(action()),
    }, label);
    return h("div", { style: { padding: "4px 0", overflowX: "auto" } },
      h(Table, { tiers, readOnly, onChange, forID }),
      readOnly ? null : h("div", null,
        button("+ Palier", false, () => addTier(tiers)),
        button("− Palier", tiers.length <= 1, () => removeLastTier(tiers)),
        button("+ Attaque", false, () => addAttack(tiers)),
        button("− Attaque", count === 0, () => removeLastAttack(tiers))),
      readOnly ? null : h(AddEffect, { tiers, onChange }),
      h(Status, { tiers }));
  }

  function Preview({ value }) {
    const tiers = toTiers(value);
    if (tiers.length === 0) return null;
    return h("div", { style: { overflowX: "auto" } }, h(Table, { tiers, readOnly: true, onChange: () => {} }));
  }

  CMS.registerWidget("monster-tier-table", Control, Preview);
})();
