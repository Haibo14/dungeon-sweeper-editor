// Preview of the weapons, armors, artifacts and monsters (docs/data/editor.md of
// the game repository): the name, the cards other scripts add to
// window.DungeonPreviewCards (punishment-widget.js), then the filled fields
// only, in the order of the form. It follows the light or dark system theme.
(function () {
  "use strict";

  const KINDS = ["weapons", "armors", "artifacts", "monsters"];

  const CMS = window.CMS;
  if (!CMS || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  // Sveltia hands Immutable.js values over: back to plain objects.
  function plain(value) {
    return value && typeof value.toJS === "function" ? value.toJS() : value;
  }

  function entryData(entry) {
    if (!entry) return {};
    const data = typeof entry.get === "function" ? entry.get("data") : entry.data;
    return plain(data) ?? {};
  }

  // Labels of the fields in config.yml: widgetFor() shows a value without it.
  const LABELS = {
    design_notes: "À implémenter", draft: "Brouillon", display_name: "Nom", texture: "Icône", projectile_texture: "Projectile",
    rarity: "Rareté", category: "Type", attack: "Attaque", attack_range: "Portée", traits: "Traits", effects: "Effets",
    slot: "Emplacement", max_health: "PV max en plus", armor: "Armure", damage_reduction: "Réduction de dégâts",
    dodge: "Esquive (points)", block: "Blocage (points)", thorns: "Épines", movement: "Déplacement",
    magic_power: "Paliers de magie", magic_gain: "Gain de magie", luck: "Chance",
    sprite_frames: "Apparence", sprite_scale: "Taille du sprite", tiers: "Paliers", behaviors: "Comportements",
    spawn_weight: "Poids hors liste d'étage",
  };

  // Fields shown on their own line under their label (lists, images, long text).
  const WIDE_FIELDS = new Set(["design_notes", "texture", "projectile_texture", "attack", "traits", "effects", "sprite_frames", "tiers", "behaviors"]);

  // The preview frame is a bare white page: this sheet follows the system theme.
  const PREVIEW_CSS = `
    :root { color-scheme: light dark; --bg: #f6f7f9; --card: #fff; --text: #1d2026; --muted: #6b7280; --line: rgba(128,128,128,0.25); }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #1b1d22; --card: #24272e; --text: #e4e6eb; --muted: #9aa0ab; --line: rgba(255,255,255,0.12); }
    }
    html, body { margin: 0; background: var(--bg) !important; color: var(--text) !important; }
    body { font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    .db-preview { padding: 16px; display: flex; flex-direction: column; gap: 14px; }
    .db-card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; }
    .db-card h2 { margin: 0 0 8px; font-size: 13px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); }
    .db-title { margin: 0; font-size: 20px; font-weight: 650; }
    .db-summary { font-size: 16px; }
    .db-table table { font-size: 14px; }
    .db-preview button { font: inherit; font-size: 13px; color: var(--text); background: transparent; border: 1px solid var(--line); border-radius: 6px; padding: 3px 10px; cursor: pointer; }
    .db-preview button:hover { background: var(--line); }
    .db-fields { display: grid; grid-template-columns: minmax(8em, max-content) 1fr; gap: 6px 16px; align-items: baseline; }
    .db-label { color: var(--muted); font-size: 13px; }
    .db-wide { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 4px; padding-top: 6px; border-top: 1px solid var(--line); }
    .db-value, .db-value * { color: var(--text); }
    .db-value p { margin: 0; }
    .db-value img { max-width: 64px; image-rendering: pixelated; background: repeating-conic-gradient(var(--line) 0 25%, transparent 0 50%) 0 0 / 12px 12px; border-radius: 4px; }
    .db-empty { color: var(--muted); font-size: 13px; }
  `;

  // Zero, "no" and empty values are left out of the preview: the form shows them.
  function isBlank(value) {
    if (value === undefined || value === null || value === "" || value === false || value === 0) return true;
    if (Array.isArray(value)) return value.length === 0;
    if (typeof value === "object") return Object.keys(value).length === 0;
    return false;
  }

  // The name, the cards of the collection, then the filled fields.
  function previewTemplate(kind) {
    return function EntryPreview(props) {
      const data = entryData(props.entry);
      const hidden = new Set(["display_name"]);
      // In the order of the form (LABELS follows config.yml), unknown fields last.
      const order = Object.keys(LABELS);
      const rank = (name) => (order.includes(name) ? order.indexOf(name) : order.length);
      const fields = Object.keys(data).filter((name) => !hidden.has(name) && !isBlank(data[name]))
        .sort((a, b) => rank(a) - rank(b));
      const value = (name) => h("div", { className: "db-value" }, props.widgetFor ? props.widgetFor(name) : String(data[name]));
      return h("div", { className: "db-preview" },
        h("style", null, PREVIEW_CSS),
        h("p", { className: "db-title" }, data.display_name || "Sans nom", data.draft ? " (brouillon)" : ""),
        // Cards added by other scripts (punishment-widget.js): {kinds, title, render(props, data)}.
        (window.DungeonPreviewCards ?? []).filter((card) => card.kinds.includes(kind)).map((card) =>
          h("section", { key: card.title, className: "db-card" }, h("h2", null, card.title), card.render(props, data))),
        h("section", { className: "db-card" }, h("h2", null, "Fiche"),
          fields.length
            ? h("div", { className: "db-fields" }, fields.filter((name) => name !== "draft").map((name) => WIDE_FIELDS.has(name)
              ? h("div", { key: name, className: "db-wide" }, h("span", { className: "db-label" }, LABELS[name] ?? name), value(name))
              : h(React.Fragment, { key: name }, h("span", { className: "db-label" }, LABELS[name] ?? name), value(name))))
            : h("div", { className: "db-empty" }, "Aucun champ rempli.")));
    };
  }
  for (const kind of KINDS) CMS.registerPreviewTemplate(kind, previewTemplate(kind));
})();
