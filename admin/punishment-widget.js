// Punishment card of the monsters, editor only (docs/data/editor-punishment.md
// of the game repository). The game never reads any of it.
//
// - editor_data/reference_player.json of the game repository holds a reference
//   player for each floor (hero, weapon, armors, tiers of magic filled) and the
//   health it may lose to one monster of the floor, without and with an error.
//   It is edited in the "Joueur de référence" collection.
// - The preview of a monster (entry-preview-widget.js, which shows the
//   cards of window.DungeonPreviewCards) gets a "Punition" card: for each floor,
//   a one-on-one fight of the monster at the tier of the floor against the
//   reference player of the floor, once with the player striking first
//   (flagged monster: no error), once with the monster striking first
//   (revealed by a click: an error).
//
// The fight is a simplified copy of Combat (scripts/combat/combat.gd): both
// fighters in range from the start, no walk, no dodge, parry nor block, no
// behavior. What it leaves out is listed under the card. Rules copied, to keep
// in step with the game:
// - a monster has its shield (its armor) from the start of the fight; the
//   player raises its own (armor of its equipment and hero) right before its
//   first attack (GD-647);
// - Combatant.take_damage: + weakness, - resistance (unless the weapon ignores
//   it), - damage reduction, at least 1; the shield absorbs it unless the
//   weapon pierces shields;
// - the player's bonus damage (tiers of magic with MagicDamageTrait) goes to
//   the first DamageEffect of each strike; MultiStrikeTrait strikes the same
//   target again (at random with points per tier of magic: counted when their
//   chance reaches 50 %); RecoveryTrait skips turns after each attacking turn;
// - thorns of the armors hit the monster after each of its attacks;
// - a monster uses its attacks in turn; HealEffect heals the monster itself.
(function () {
  "use strict";

  const MAX_ROUNDS = 100;
  const REFERENCE_COLLECTION = "reference";
  const COLLECTIONS = ["reference", "player", "heroes", "weapons", "armors", "levels", "dungeon"];
  const SLOTS = [
    { field: "head", label: "Tête" },
    { field: "chest", label: "Torse" },
    { field: "legs", label: "Jambes" },
    { field: "feet", label: "Pieds" },
  ];
  const ARMOR_STATS = ["max_health", "armor", "damage_reduction", "dodge", "block", "thorns"];
  // Weapon traits the fight takes into account; any other one is listed.
  const MODELED_TRAITS = new Set(["MultiStrikeTrait", "RecoveryTrait", "ShieldPierceTrait", "ResistancePierceTrait", "MagicDamageTrait"]);
  // Traits that only change where the player stands: nothing to list in a fight in place.
  const PLACE_TRAITS = new Set(["KitingTrait", "HitAndRunTrait", "MovementTrait", "MagicGainTrait"]);
  const BEHAVIOR_NAMES = {
    RageBehavior: "rage", SummonBehavior: "invocation", SplitBehavior: "division",
    StealGoldBehavior: "vol d'or et fuite", PriorityTargetBehavior: "cible prioritaire",
  };
  const STATUS_NAMES = { SLOW: "Lenteur", HASTE: "Vitesse", STRENGTH: "Force", FEEBLE: "Dégâts en moins", RESISTANCE: "Résistance", RANGE_UP: "Portée +", RANGE_DOWN: "Portée −", WEAKNESS: "Faiblesse" };

  // --- Pure logic (no DOM), also used by the tests in the browser. ---

  function plain(value) {
    return value && typeof value.toJS === "function" ? value.toJS() : value;
  }

  function toNumber(value, fallback = 0) {
    const number = Number(value);
    return value === undefined || value === null || value === "" || Number.isNaN(number) ? fallback : number;
  }

  function isSet(value) {
    return value !== undefined && value !== null && value !== "";
  }

  // "equipment/weapons/knight_sword" → the data of that entry, or null.
  function resolve(entries, reference) {
    if (!isSet(reference)) return null;
    const slug = String(reference).trim().replace(/^.*\//, "");
    return entries?.[slug] ?? null;
  }

  // The tier of each floor (1-based floor → LevelData.tier), from the dungeon's
  // list of levels; floors past the list take the last level.
  function floorTiers(dungeon, levels) {
    const list = (plain(dungeon?.levels) ?? []).filter(isSet);
    const count = Math.max(toNumber(dungeon?.level_count, list.length), list.length ? 1 : 0);
    const floors = [];
    for (let floor = 1; floor <= count; floor++) {
      const reference = list[Math.min(floor, list.length) - 1];
      const level = resolve(levels, reference);
      floors.push({ floor, level: reference ?? null, tier: Math.max(toNumber(level?.tier, 1), 1), missing: !level });
    }
    return floors;
  }

  // Chance in percent of the strikes after the first, like
  // MinesweeperCharacter.get_strike_chance() and get_avoid_chance(): always
  // without points per tier, else 1 - avoid_factor ^ points, the points capped
  // at max_avoid_points (player.json; same defaults as PlayerData).
  function strikeChance(pointsPerTier, magicTiers, player) {
    if (pointsPerTier <= 0) return 100;
    const points = Math.min(pointsPerTier * magicTiers, toNumber(player.max_avoid_points, 10));
    return Math.round((1 - Math.pow(toNumber(player.avoid_factor, 0.9), points)) * 100);
  }

  // The reference player of a floor, its stats summed like
  // MinesweeperCharacter (equipment, hero passives, weapon or bare hands).
  function buildPlayer(entry, data) {
    entry = plain(entry) ?? {};
    const notes = [];
    const base = plain(data.player) ?? {};
    const hero = resolve(data.heroes, entry.hero);
    if (isSet(entry.hero) && !hero) notes.push(`héros introuvable : ${entry.hero}`);
    const weapon = resolve(data.weapons, entry.weapon);
    if (isSet(entry.weapon) && !weapon) notes.push(`arme introuvable : ${entry.weapon}`);
    const stats = Object.fromEntries(ARMOR_STATS.map((stat) => [stat, 0]));
    const armors = [];
    for (const slot of SLOTS) {
      if (!isSet(entry[slot.field])) continue;
      const armor = resolve(data.armors, entry[slot.field]);
      if (!armor) {
        notes.push(`armure introuvable : ${entry[slot.field]}`);
        continue;
      }
      armors.push(armor.display_name ?? entry[slot.field]);
      for (const stat of ARMOR_STATS) stats[stat] += toNumber(armor[stat]);
      if ((plain(armor.traits) ?? []).length) notes.push(`traits d'armure non comptés (${armor.display_name})`);
    }
    for (const passive of plain(hero?.passives) ?? []) {
      if (passive?.type === "ArmorPassive") stats.armor += toNumber(passive.amount, 1);
      if (passive?.type === "DodgePassive") stats.dodge += toNumber(passive.amount, 1);
    }
    const magicTiers = Math.max(toNumber(entry.magic_tiers), 0);
    const attack = plain(weapon ? weapon.attack : base.attack) ?? {};
    const traits = (plain(weapon?.traits) ?? []).filter((trait) => trait && trait.type);
    const has = (type) => traits.some((trait) => trait.type === type);
    let strikes = 1;
    for (const trait of traits.filter((item) => item.type === "MultiStrikeTrait")) {
      const points = toNumber(trait.points_per_tier);
      const chance = strikeChance(points, magicTiers, base);
      // Points per tier: counted when their chance is at least even with the tiers filled.
      const counted = chance >= 50;
      if (counted) strikes += toNumber(trait.strikes, 2) - 1;
      if (points > 0) notes.push(`frappes multiples au hasard (${points} point${points > 1 ? "s" : ""} par palier de magie, ${chance} % avec ${magicTiers} palier${magicTiers > 1 ? "s" : ""}), comptées ${counted ? "toujours" : "jamais"}`);
    }
    let recovery = 0;
    for (const trait of traits.filter((item) => item.type === "RecoveryTrait")) recovery += toNumber(trait.turns, 1);
    for (const trait of traits) {
      if (!MODELED_TRAITS.has(trait.type) && !PLACE_TRAITS.has(trait.type)) notes.push(`trait d'arme non compté : ${trait.type}${trait.stat ? `.${trait.stat}` : ""}`);
    }
    if (stats.dodge > 0 || stats.block > 0) notes.push("esquive et blocage du joueur non comptés (au hasard)");
    return {
      name: [hero?.display_name, weapon?.display_name ?? "mains nues"].filter(Boolean).join(", "),
      armors,
      maxHealth: Math.max(toNumber(base.max_health, 3) + stats.max_health, 1),
      armor: Math.max(stats.armor, 0),
      damageReduction: stats.damage_reduction,
      thorns: stats.thorns,
      attackEffects: (attack.effects ?? []).filter((effect) => effect && effect.type),
      attackRange: toNumber(weapon ? weapon.attack_range : base.attack_range, 1),
      strikes,
      recovery,
      shieldPierce: has("ShieldPierceTrait"),
      resistancePierce: has("ResistancePierceTrait"),
      bonusDamage: has("MagicDamageTrait") ? magicTiers : 0,
      maxLossFlawless: toNumber(entry.max_loss_flawless),
      maxLossError: toNumber(entry.max_loss_error),
      notes,
    };
  }

  // The stats of a monster at a tier, like MonsterData.at_tier(): the tier's
  // entry (past the end of the list, its last one), else the monster's own.
  function buildMonster(data, tier) {
    data = plain(data) ?? {};
    const tiers = plain(data.tiers) ?? [];
    const stats = tiers.length ? tiers[Math.min(tier, tiers.length) - 1] ?? {} : data;
    const notes = [];
    const behaviors = (plain(data.behaviors) ?? []).filter((behavior) => behavior && behavior.type);
    if (behaviors.length) notes.push(`comportement non compté : ${behaviors.map((behavior) => BEHAVIOR_NAMES[behavior.type] ?? behavior.type).join(", ")}`);
    const attacks = (plain(stats.attacks) ?? []).filter(Boolean).map((attack) => (attack.effects ?? []).filter((effect) => effect && effect.type));
    for (const effects of attacks) {
      for (const effect of effects) {
        if (effect.type === "StatusEffect" && !(effect.status === "WEAKNESS" && !effect.on_source)) {
          notes.push(`statut non compté : ${STATUS_NAMES[effect.status] ?? effect.status}${effect.on_source ? " (sur lui)" : ""}`);
        } else if (!["DamageEffect", "WeaknessEffect", "HealEffect", "StatusEffect"].includes(effect.type)) {
          notes.push(`effet non compté : ${effect.type}`);
        }
      }
    }
    return {
      maxHealth: Math.max(toNumber(stats.max_health, 1), 1),
      armor: Math.max(toNumber(stats.armor), 0),
      resistance: Math.max(toNumber(stats.resistance), 0),
      attackRange: toNumber(stats.attack_range, 1),
      attacks,
      notes: [...new Set(notes)],
    };
  }

  // Combatant.take_damage: what reaches the shield and the health.
  function takeDamage(fighter, amount, options = {}) {
    amount += fighter.weakness;
    if (!options.ignoreResistance) amount -= fighter.resistance;
    amount = Math.max(amount - Math.max(fighter.damageReduction, 0), 1);
    const absorbed = options.shieldPierce ? 0 : Math.min(fighter.shield, amount);
    fighter.shield -= absorbed;
    fighter.health -= amount - absorbed;
    return { shield: absorbed, health: amount - absorbed };
  }

  function weaknessOf(effect) {
    if (effect.type === "WeaknessEffect") return toNumber(effect.amount, 1);
    if (effect.type === "StatusEffect" && effect.status === "WEAKNESS" && !effect.on_source) return toNumber(effect.amount, 1);
    return 0;
  }

  function hitText(hit) {
    const parts = [];
    if (hit.shield) parts.push(`${hit.shield} au bouclier`);
    if (hit.health) parts.push(`${hit.health} aux PV`);
    return parts.join(", ") || "0";
  }

  // One fight in place. playerFirst: the monster was flagged (no error).
  // Returns the health the player lost, its attacking turns, the log.
  function fight(player, monster, playerFirst) {
    const you = { health: player.maxHealth, shield: 0, weakness: 0, resistance: 0, damageReduction: player.damageReduction, raised: false, rest: 0 };
    const foe = { health: monster.maxHealth, shield: monster.armor, weakness: 0, resistance: monster.resistance, damageReduction: 0, next: 0 };
    const log = [`Début : monstre ${foe.health} PV + ${foe.shield} de bouclier ; joueur ${you.health} PV.`];
    let attackTurns = 0;
    let outcome = "draw";
    const playerTurn = () => {
      if (you.rest > 0) {
        you.rest -= 1;
        log.push("Joueur : récupère (passe son tour).");
        return;
      }
      if (!you.raised) {
        you.raised = true;
        you.shield += player.armor;
        if (player.armor) log.push(`Joueur : lève ${player.armor} de bouclier.`);
      }
      attackTurns += 1;
      for (let strike = 0; strike < player.strikes && foe.health > 0; strike++) {
        let bonus = player.bonusDamage;
        for (const effect of player.attackEffects) {
          if (foe.health <= 0) break;
          if (effect.type === "DamageEffect") {
            const hit = takeDamage(foe, toNumber(effect.amount, 1) + bonus, { shieldPierce: player.shieldPierce, ignoreResistance: player.resistancePierce });
            bonus = 0;
            log.push(`Joueur frappe : ${hitText(hit)} → monstre ${Math.max(foe.health, 0)} PV, ${foe.shield} de bouclier.`);
          } else if (weaknessOf(effect)) {
            foe.weakness += weaknessOf(effect);
          } else if (effect.type === "HealEffect") {
            you.health = Math.min(you.health + toNumber(effect.amount, 1), player.maxHealth);
          }
        }
      }
      you.rest = player.recovery;
    };
    const monsterTurn = () => {
      const effects = monster.attacks.length ? monster.attacks[foe.next++ % monster.attacks.length] : [];
      if (!effects.length) {
        log.push("Monstre : n'attaque pas.");
        return;
      }
      for (const effect of effects) {
        if (effect.type === "DamageEffect") {
          const hit = takeDamage(you, toNumber(effect.amount, 1));
          log.push(`Monstre frappe : ${hitText(hit)} → joueur ${Math.max(you.health, 0)} PV, ${you.shield} de bouclier.`);
        } else if (weaknessOf(effect)) {
          you.weakness += weaknessOf(effect);
          log.push(`Monstre : +${weaknessOf(effect)} de faiblesse au joueur.`);
        } else if (effect.type === "HealEffect") {
          foe.health = Math.min(foe.health + toNumber(effect.amount, 1), monster.maxHealth);
          log.push(`Monstre se soigne → ${foe.health} PV.`);
        }
        if (you.health <= 0) return;
      }
      if (player.thorns > 0 && foe.health > 0) {
        const hit = takeDamage(foe, player.thorns);
        log.push(`Épines : ${hitText(hit)} → monstre ${Math.max(foe.health, 0)} PV.`);
      }
    };
    const order = playerFirst ? [playerTurn, monsterTurn] : [monsterTurn, playerTurn];
    for (let round = 1; round <= MAX_ROUNDS && outcome === "draw"; round++) {
      for (const turn of order) {
        turn();
        if (foe.health <= 0) {
          outcome = "won";
          break;
        }
        if (you.health <= 0) {
          outcome = "lost";
          break;
        }
      }
    }
    if (outcome === "draw") log.push(`Aucun vainqueur après ${MAX_ROUNDS} tours.`);
    return { lost: player.maxHealth - Math.max(you.health, 0), attackTurns, outcome, log };
  }

  // The card of a monster: one row per floor of the dungeon. data: entries of
  // each collection by slug ({weapons: {knight_sword: {...}}, ...}), plus
  // reference, player and dungeon as plain data.
  function computePunishment(monsterData, data) {
    const reference = (plain(data.reference?.floors) ?? []).filter(Boolean);
    const floors = floorTiers(data.dungeon, data.levels);
    const rows = floors.map((floor) => {
      const entry = reference.length ? reference[Math.min(floor.floor, reference.length) - 1] : {};
      const player = buildPlayer(entry, data);
      const monster = buildMonster(monsterData, floor.tier);
      const notes = [...player.notes, ...monster.notes];
      if (monster.attackRange > player.attackRange) notes.push(`portée du monstre (${monster.attackRange}) au-delà de celle du joueur (${player.attackRange}) : coups gratuits non comptés`);
      if (floor.missing) notes.push(`étage introuvable : ${floor.level}`);
      return {
        floor: floor.floor, tier: floor.tier, player, monster, notes, fromReference: floor.floor <= reference.length,
        flawless: fight(player, monster, true),
        error: fight(player, monster, false),
      };
    });
    return { rows, hasReference: reference.length > 0 };
  }

  // --- Data read through the preview's getCollection(). ---

  const state = { getCollection: null, data: null, error: null, listeners: new Set() };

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

  async function loadData() {
    if (!state.getCollection) return;
    try {
      const lists = await Promise.all(COLLECTIONS.map((name) => state.getCollection(name)));
      const data = {};
      COLLECTIONS.forEach((name, index) => {
        const entries = asList(lists[index]);
        if (["reference", "player", "dungeon"].includes(name)) {
          data[name] = entryData(entries[0]);
        } else {
          data[name] = {};
          for (const entry of entries) data[name][entrySlug(entry)] = entryData(entry);
        }
      });
      state.data = data;
      state.error = null;
    } catch (error) {
      state.error = String(error?.message ?? error);
    }
    notify();
  }

  function keepGetCollection(getCollection) {
    if (typeof getCollection !== "function" || state.getCollection) return;
    state.getCollection = getCollection;
    loadData();
  }

  // --- Card ---

  const OVER = "#e05252";
  const UNDER = "#2fa84f";
  const CELL = { padding: "3px 8px", border: "1px solid rgba(128,128,128,0.35)" };
  const NUMBER_CELL = { ...CELL, textAlign: "right" };
  const HEAD = { ...CELL, background: "rgba(128,128,128,0.15)", fontWeight: 600 };

  // 1 health point = 1 heart (DS-134).
  function healthText(points) {
    return `${points} cœur${points >= 2 ? "s" : ""}`;
  }

  function killText(result) {
    return result.outcome === "won" ? String(result.attackTurns) : "–";
  }

  function lossCell(h, result, max, key) {
    const over = result.lost > max;
    const text = result.outcome === "lost" ? `${healthText(result.lost)}, mort` : result.outcome === "draw" ? `${healthText(result.lost)}, sans fin` : healthText(result.lost);
    return h("td", { key, style: { ...NUMBER_CELL, color: over || result.outcome !== "won" ? OVER : UNDER, fontWeight: 600 }, title: `Cible : ${max} cœur(s) au plus` }, text);
  }

  // Pure render with any createElement-like h (React's, or a stub in tests).
  function renderCard(h, monsterData, data) {
    const { rows, hasReference } = computePunishment(monsterData, data);
    if (!rows.length) return h("div", { style: { color: "#777" } }, "Aucun étage dans le Donjon.");
    const over = rows.filter((row) => row.flawless.lost > row.player.maxLossFlawless || row.error.lost > row.player.maxLossError
      || row.flawless.outcome !== "won" || row.error.outcome !== "won").length;
    return h("div", { className: "db-table", style: { padding: "4px 0", overflowX: "auto" } },
      hasReference ? null : h("div", { style: { color: OVER, marginBottom: "6px" } }, "Aucun joueur de référence : collection « Joueur de référence » vide, joueur à mains nues."),
      h("div", { role: "status", className: "db-summary", style: { fontWeight: "bold", color: over ? OVER : UNDER } },
        over ? `Punition : ${over} étage${over > 1 ? "s" : ""} sur ${rows.length} au-dessus de la cible` : `Punition : dans la cible aux ${rows.length} étages`),
      h("table", { style: { borderCollapse: "collapse", marginTop: "8px" } },
        h("thead", null, h("tr", null, ["Étage", "Palier", "Attaques pour tuer (sans / avec erreur)", "Cœurs perdus sans erreur", "Cœurs perdus avec erreur"]
          .map((title) => h("th", { key: title, style: HEAD }, title)))),
        h("tbody", null, rows.map((row) => h("tr", { key: row.floor },
          h("td", { style: CELL, title: row.player.name }, `Étage ${row.floor}`),
          h("td", { style: NUMBER_CELL }, String(row.tier)),
          h("td", { style: NUMBER_CELL, title: "– : le joueur ne le tue pas" }, `${killText(row.flawless)} / ${killText(row.error)}`),
          lossCell(h, row.flawless, row.player.maxLossFlawless, "flawless"),
          lossCell(h, row.error, row.player.maxLossError, "error"))))),
      rows.map((row) => h("details", { key: `detail-${row.floor}`, style: { marginTop: "6px" } },
        h("summary", { style: { cursor: "pointer" } }, `Étage ${row.floor} : ${row.player.name}${row.notes.length ? ` (${row.notes.length} approximation${row.notes.length > 1 ? "s" : ""})` : ""}`),
        h("div", { style: { margin: "4px 0 0 12px", fontSize: "13px" } },
          h("div", null, `Joueur : ${row.player.maxHealth} cœurs, armure ${row.player.armor}, réduction ${row.player.damageReduction}, épines ${row.player.thorns}`
            + `${row.player.armors.length ? ` (${row.player.armors.join(", ")})` : ""} ; cibles : ${row.player.maxLossFlawless} cœur(s) perdu(s) au plus sans erreur, ${row.player.maxLossError} avec.`),
          h("div", null, `Monstre (palier ${row.tier}) : ${row.monster.maxHealth} PV, armure ${row.monster.armor}, résistance ${row.monster.resistance}.`),
          row.notes.length ? h("ul", { style: { margin: "4px 0", paddingLeft: "18px", color: "#c47f00" } }, row.notes.map((note, index) => h("li", { key: index }, note))) : null,
          h("div", { style: { marginTop: "4px", fontWeight: 600 } }, "Sans erreur (monstre marqué, le joueur frappe en premier)"),
          h("ol", { style: { margin: "2px 0", paddingLeft: "22px" } }, row.flawless.log.map((line, index) => h("li", { key: index }, line))),
          h("div", { style: { marginTop: "4px", fontWeight: 600 } }, "Avec erreur (monstre révélé, il frappe en premier)"),
          h("ol", { style: { margin: "2px 0", paddingLeft: "22px" } }, row.error.log.map((line, index) => h("li", { key: index }, line)))))),
      h("div", { style: { marginTop: "8px", fontSize: "12px", color: "#888" } },
        "Combat sur place, à 1 contre 1, sans marche, esquive, parade ni comportements : les écarts sont listés dans chaque étage."));
  }

  window.DungeonPunishment = { strikeChance, buildPlayer, buildMonster, floorTiers, fight, computePunishment, renderCard, state, loadData };

  const CMS = window.CMS;
  if (!CMS || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  function PunishmentView({ data, getCollection }) {
    const [, setTick] = React.useState(0);
    keepGetCollection(getCollection);
    React.useEffect(() => {
      const listener = () => setTick((tick) => tick + 1);
      state.listeners.add(listener);
      // The data may have arrived between the first render and now.
      if (state.data || state.error) listener();
      return () => state.listeners.delete(listener);
    }, []);
    if (state.error) return h("div", { style: { color: OVER } }, `Données illisibles : ${state.error}`);
    if (!state.data) return h("div", { style: { color: "#777" } }, "Lecture des données…");
    return h("div", null,
      renderCard(h, data, state.data),
      h("button", { type: "button", style: { marginTop: "8px" }, onClick: () => loadData() }, "Relire les données"));
  }

  // A card in the preview of the monsters (see entry-preview-widget.js).
  window.DungeonPreviewCards = window.DungeonPreviewCards ?? [];
  window.DungeonPreviewCards.push({
    kinds: ["monsters"],
    title: "Punition",
    render: (props, data) => h(PunishmentView, { key: "punishment", data, getCollection: props.getCollection }),
  });
})();
