// Custom Sveltia CMS field type "trap-tier-table" for the "tiers" of the traps
// of the game repository (data/traps/*.json, TrapTier,
// docs/data/format-entities.md, DS-163), on the model of
// monster-tier-table-widget.js (DS-161): a table with a column per tier and a
// row per effect, to compare the tiers at a glance. The stored value is
// unchanged: the list of TrapTier objects the game reads, possibly empty (the
// trap's own effects at every tier). Only the touched values change: the
// order of the keys and of the effects of each tier is kept.
(function () {
  "use strict";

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
    BossStatusEffect: "Statut du boss",
    RoomResetEffect: "Recommencer la salle",
    MonsterSpawnEffect: "Faire apparaître",
  };
  // Effects without an amount: their cell is a check box (present or absent).
  const FLAG_EFFECTS = ["RoomResetEffect", "MonsterSpawnEffect"];
  // MonsterSpawnEffect needs a monster: added with the list « Effets du piège ».
  const ADDABLE = Object.fromEntries(Object.entries(EFFECT_LABELS).filter(([type]) => type !== "MonsterSpawnEffect"));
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
  const BOSS_STATUS_LABELS = {
    SPLIT: "Division",
    HORDE: "Horde",
    REVIVE: "Revive",
    STRENGTH: "Force",
    RESISTANCE: "Résistance",
    HASTE: "Vitesse",
    RANGE_UP: "Portée +",
  };
  const DURATION_LABELS = { FIGHT: "combat", FLOOR: "étage" };

  // --- Pure logic (no DOM), also used by the tests in the browser console. ---

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function plain(value) {
    return value && typeof value.toJS === "function" ? value.toJS() : value;
  }

  // The value as a plain list of tier objects, whatever Sveltia hands over.
  function toTiers(value) {
    value = plain(value);
    if (!Array.isArray(value)) return [];
    return value.filter((tier) => tier && typeof tier === "object").map(clone);
  }

  function effectsOf(tier) {
    return Array.isArray(tier.effects) ? tier.effects : [];
  }

  function hasAmount(type) {
    return !FLAG_EFFECTS.includes(type);
  }

  // What makes two effects the same row: their class, and the fields other
  // than the amount (status, duration, who gets it, maximum, monster).
  function signature(effect) {
    switch (effect.type) {
      case "StatusEffect":
        return ["StatusEffect", effect.status, effect.duration || "FIGHT", effect.on_source ? "source" : "target"].join("|");
      case "BossStatusEffect":
        return ["BossStatusEffect", effect.status || "SPLIT", effect.max_stacks || 0].join("|");
      case "MonsterSpawnEffect":
        return ["MonsterSpawnEffect", effect.monster].join("|");
      default:
        return String(effect.type);
    }
  }

  // Row key of each effect of one tier: its signature and its rank among the
  // effects of the same signature ("DamageEffect#0").
  function effectKeys(effects) {
    const seen = {};
    return effects.map((effect) => {
      const sig = signature(effect);
      const rank = seen[sig] || 0;
      seen[sig] = rank + 1;
      return `${sig}#${rank}`;
    });
  }

  // The effect rows, in the order of their first appearance, each with a
  // template (the effect without its amount) for new cells.
  function effectRows(tiers) {
    const rows = [];
    const index = {};
    tiers.forEach((tier) => {
      const effects = effectsOf(tier);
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
    if (template.type === "StatusEffect") {
      const status = STATUS_LABELS[template.status] || template.status || "?";
      const duration = DURATION_LABELS[template.duration || "FIGHT"] || template.duration;
      return `${name} ${status} (${duration})`;
    }
    if (template.type === "BossStatusEffect") {
      const status = BOSS_STATUS_LABELS[template.status || "SPLIT"] || template.status;
      return `${name} ${status} (max ${template.max_stacks ? template.max_stacks : "∞"})`;
    }
    if (template.type === "MonsterSpawnEffect") {
      return `${name} ${String(template.monster || "?").replace(/^monsters\//, "")}`;
    }
    return name;
  }

  // The amount of the effect of this row in this tier (true for an effect
  // without amount), or null when absent.
  function effectValue(tier, key) {
    const effects = effectsOf(tier);
    const position = effectKeys(effects).indexOf(key);
    if (position < 0) return null;
    const effect = effects[position];
    if (!hasAmount(effect.type)) return true;
    return Number.isInteger(effect.amount) ? effect.amount : 1;
  }

  function withTier(tiers, tierIndex, change) {
    return tiers.map((tier, index) => {
      if (index !== tierIndex) return tier;
      const copy = clone(tier);
      change(copy);
      return copy;
    });
  }

  function newEffect(template, amount) {
    const effect = { type: template.type };
    if (hasAmount(template.type)) effect.amount = amount;
    Object.keys(template).forEach((field) => {
      if (field !== "type" && field !== "amount") effect[field] = template[field];
    });
    return effect;
  }

  // Sets the amount of an effect (true for an effect without amount); an
  // absent effect is added after the effects of the rows above it (rowKeys:
  // the keys of every row, in order).
  function setEffect(tiers, tierIndex, rowKeys, key, template, amount) {
    return withTier(tiers, tierIndex, (tier) => {
      if (!Array.isArray(tier.effects)) tier.effects = [];
      const effects = tier.effects;
      const keys = effectKeys(effects);
      const position = keys.indexOf(key);
      if (position >= 0) {
        if (hasAmount(effects[position].type)) effects[position].amount = amount;
        return;
      }
      const above = rowKeys.slice(0, rowKeys.indexOf(key));
      let insertAt = 0;
      keys.forEach((other, index) => { if (above.includes(other)) insertAt = index + 1; });
      effects.splice(insertAt, 0, newEffect(template, amount));
    });
  }

  function removeEffect(tiers, tierIndex, key) {
    return withTier(tiers, tierIndex, (tier) => {
      const effects = effectsOf(tier);
      const position = effectKeys(effects).indexOf(key);
      if (position >= 0) effects.splice(position, 1);
    });
  }

  function removeEffectRow(tiers, key) {
    return tiers.reduce((result, _, tierIndex) => removeEffect(result, tierIndex, key), tiers);
  }

  // A new effect row: the effect added at the end of every tier.
  function addEffectRow(tiers, template) {
    return tiers.map((tier) => {
      const copy = clone(tier);
      if (!Array.isArray(copy.effects)) copy.effects = [];
      copy.effects.push(newEffect(template, 1));
      return copy;
    });
  }

  // A tier added after the last one, as a copy of it; the first one copies
  // the trap's own effects (« Effets du piège »), or deals 1 damage.
  function addTier(tiers, trapEffects) {
    const last = tiers[tiers.length - 1];
    if (last) return tiers.concat([clone(last)]);
    const effects = Array.isArray(trapEffects) && trapEffects.length > 0
      ? clone(trapEffects) : [{ type: "DamageEffect", amount: 1 }];
    return [{ effects }];
  }

  // Down to an empty list: the trap's own effects at every tier.
  function removeLastTier(tiers) {
    return tiers.slice(0, -1);
  }

  window.TrapTierTable = {
    toTiers, signature, effectKeys, effectRows, effectLabel, effectValue,
    setEffect, removeEffect, removeEffectRow, addEffectRow, addTier, removeLastTier,
  };

  // --- Field type ---

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  const CELL = { padding: "2px 4px", textAlign: "center", border: "1px solid #ccc" };
  const HEAD = { ...CELL, textAlign: "left", fontWeight: "normal", whiteSpace: "nowrap" };
  // Translucent: readable in the light and the dark theme of Sveltia.
  const CHANGED = "rgba(255, 190, 0, 0.3)";
  const INPUT = { width: "3.5em", textAlign: "right", background: "transparent", color: "inherit" };
  const BUTTON = { marginRight: "8px", marginTop: "8px" };
  const SMALL_BUTTON = { marginLeft: "6px", padding: "0 4px" };

  // A number input that keeps what is being typed and only hands over valid
  // values; it follows the stored value while not being typed in. Emptied, it
  // hands over null when leaving the cell. Read-only: text.
  function NumberCell({ value, label, readOnly, onChange }) {
    const shown = value ?? "";
    const [text, setText] = React.useState(String(shown));
    const [editing, setEditing] = React.useState(false);
    React.useEffect(() => {
      if (!editing) setText(String(shown));
    }, [shown, editing]);
    if (readOnly) return h("span", { "aria-label": label }, value === null ? "–" : String(shown));
    return h("input", {
      type: "number", min: MIN_AMOUNT, max: MAX_AMOUNT, step: 1, value: text,
      "aria-label": label, placeholder: "–", style: INPUT,
      onFocus: () => setEditing(true),
      onChange: (event) => {
        setText(event.target.value);
        const number = Number(event.target.value);
        if (event.target.value === "" || !Number.isInteger(number) || number < MIN_AMOUNT || number > MAX_AMOUNT) return;
        onChange(number);
      },
      onBlur: (event) => {
        setEditing(false);
        if (event.target.value === "" && value !== null) onChange(null);
        else setText(String(shown));
      },
    });
  }

  // Present or absent, for an effect without amount.
  function FlagCell({ value, label, readOnly, onChange }) {
    if (readOnly) return h("span", { "aria-label": label }, value ? "✓" : "–");
    return h("input", {
      type: "checkbox", checked: value === true, "aria-label": label,
      onChange: (event) => onChange(event.target.checked ? true : null),
    });
  }

  function Table({ tiers, readOnly, onChange }) {
    const columns = tiers.map((_, index) => index);
    const rows = effectRows(tiers);
    const rowKeys = rows.map((row) => row.key);
    const head = h("tr", null,
      h("th", { style: HEAD }, ""),
      columns.map((index) => h("th", { key: index, style: CELL }, `Palier ${index + 1}`)));
    const body = rows.length === 0
      ? [h("tr", { key: "empty" }, h("td", { style: { ...CELL, textAlign: "left" }, colSpan: tiers.length + 1 }, "Aucun effet"))]
      : rows.map((row) => {
        const label = effectLabel(row.template);
        const Cell = hasAmount(row.template.type) ? NumberCell : FlagCell;
        return h("tr", { key: row.key },
          h("th", { style: HEAD }, label,
            readOnly ? null : h("button", {
              type: "button", style: SMALL_BUTTON, title: `Retirer « ${label} » de tous les paliers`,
              "aria-label": `Retirer ${label}`, onClick: () => onChange(removeEffectRow(tiers, row.key)),
            }, "×")),
          columns.map((index) => {
            const value = effectValue(tiers[index], row.key);
            const changed = index > 0 && value !== effectValue(tiers[index - 1], row.key);
            return h("td", { key: `${index}/${tiers.length}`, style: changed ? { ...CELL, background: CHANGED } : CELL },
              h(Cell, {
                value, readOnly,
                label: `Palier ${index + 1} : ${label} (vide = absent)`,
                onChange: (amount) => onChange(amount === null
                  ? removeEffect(tiers, index, row.key)
                  : setEffect(tiers, index, rowKeys, row.key, row.template, amount)),
              }));
          }));
      });
    return h("table", { style: { borderCollapse: "collapse" } }, h("thead", null, head), h("tbody", null, body));
  }

  // The choice of a new effect row: its class, and the status fields.
  function AddEffect({ tiers, onChange }) {
    const [type, setType] = React.useState("DamageEffect");
    const [status, setStatus] = React.useState("SLOW");
    const [duration, setDuration] = React.useState("FIGHT");
    const [bossStatus, setBossStatus] = React.useState("SPLIT");
    const [maxStacks, setMaxStacks] = React.useState("0");
    const select = (value, set, options, label) => h("select", {
      value, "aria-label": label, style: { marginRight: "6px" }, onChange: (event) => set(event.target.value),
    }, Object.entries(options).map(([key, text]) => h("option", { key, value: key }, text)));
    const add = () => {
      const template = { type };
      if (type === "StatusEffect") {
        template.status = status;
        template.duration = duration;
        template.on_source = false;
      } else if (type === "BossStatusEffect") {
        template.status = bossStatus;
        const max = Number(maxStacks);
        template.max_stacks = Number.isInteger(max) && max >= 0 && max <= 99 ? max : 0;
      }
      onChange(addEffectRow(tiers, template));
    };
    return h("div", { style: { marginTop: "8px" } },
      select(type, setType, ADDABLE, "Sorte d'effet"),
      type === "StatusEffect" ? select(status, setStatus, STATUS_LABELS, "Statut") : null,
      type === "StatusEffect" ? select(duration, setDuration, { FIGHT: "Jusqu'à la fin du combat", FLOOR: "Jusqu'à la fin de l'étage" }, "Durée") : null,
      type === "BossStatusEffect" ? select(bossStatus, setBossStatus, BOSS_STATUS_LABELS, "Statut du boss") : null,
      type === "BossStatusEffect" ? h("label", { style: { marginRight: "6px" } }, "Maximum ",
        h("input", { type: "number", min: 0, max: 99, step: 1, value: maxStacks, style: INPUT,
          onChange: (event) => setMaxStacks(event.target.value) })) : null,
      h("button", { type: "button", onClick: add }, "+ Effet"));
  }

  function Status({ tiers }) {
    const text = tiers.length === 0
      ? "Aucun palier : « Effets du piège » à tous les paliers. « + Palier » part de ces effets."
      : `${tiers.length} palier${tiers.length > 1 ? "s" : ""} · à la place de « Effets du piège » · surligné = différent du palier précédent · effet vide = absent`;
    return h("div", { role: "status", style: { marginTop: "8px", opacity: 0.8 } }, text);
  }

  // The trap's own effects, when Sveltia hands over the entry.
  function trapEffects(entry) {
    try {
      const data = plain(entry && (typeof entry.get === "function" ? entry.get("data") : entry.data));
      return data && Array.isArray(plain(data.effects)) ? plain(data.effects) : [];
    } catch (error) {
      return [];
    }
  }

  function Control(props) {
    const { value, onChange, entry } = props;
    const readOnly = !!props.readonly;
    const tiers = toTiers(value);
    const button = (label, disabled, action) => h("button", {
      type: "button", disabled: readOnly || disabled, style: BUTTON, onClick: () => onChange(action()),
    }, label);
    return h("div", { style: { padding: "4px 0", overflowX: "auto" } },
      tiers.length > 0 ? h(Table, { tiers, readOnly, onChange }) : null,
      readOnly ? null : h("div", null,
        button("+ Palier", false, () => addTier(tiers, trapEffects(entry))),
        // Sveltia ignores an empty list: null clears the field.
        button("− Palier", tiers.length === 0, () => {
          const rest = removeLastTier(tiers);
          return rest.length > 0 ? rest : null;
        })),
      readOnly || tiers.length === 0 ? null : h(AddEffect, { tiers, onChange }),
      h(Status, { tiers }));
  }

  function Preview({ value }) {
    const tiers = toTiers(value);
    if (tiers.length === 0) return null;
    return h("div", { style: { overflowX: "auto" } }, h(Table, { tiers, readOnly: true, onChange: () => {} }));
  }

  CMS.registerWidget("trap-tier-table", Control, Preview);
})();
