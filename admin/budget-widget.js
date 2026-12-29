// Balance budget of the editor only (DS-193, docs/data/editor-budget.md of the
// game repository). The game never reads any of it.
//
// - editor_data/budget.json of the game repository holds a cost for each stat,
//   effect and trait ("costs") and a target budget for each kind of item and
//   rarity, and for the monsters by tier ("targets"). It is edited in the "Budget" collection with the
//   field types "budget-costs" and "budget-targets".
// - The field type "budget-score", in weapons, armors, artifacts and monsters,
//   adds up the budget of the entry being edited and compares it to the target
//   of its rarity (of each of its tiers for a monster). It never writes a value: the field stays empty and Sveltia leaves it
//   out of the file (omit_empty_optional_fields).
//
// A field of an entry cannot read another file in Sveltia 0.252.0: only preview
// templates get getCollection(). The preview templates registered here for the
// weapons, armors, artifacts and monsters keep it, then the budget-score field reads the
// Budget collection with it. Until the preview has been shown once, the field
// asks for it.
//
// CATALOG was built from schema/ (effect, weapon_trait, armor_trait,
// artifact_effect) and the labels of config.yml: a new effect, trait or stat
// must be added here, or items carrying it get a line "no cost".
(function () {
  "use strict";

  const SECTIONS = [
    { id: "armor", label: "Stats d'armure" },
    { id: "weapon", label: "Arme" },
    { id: "effect", label: "Effets (attaque des armes, effets des objets)" },
    { id: "weapon_trait", label: "Traits d'arme" },
    { id: "armor_trait", label: "Traits d'armure" },
    { id: "artifact", label: "Effets d'artéfact" },
    { id: "monster", label: "Stats de monstre (par palier)" },
    { id: "monster_behavior", label: "Comportements de monstre" },
  ];

  // One cost each. "field": the value multiplied by the cost (null: a flat
  // cost), "default": its value when left out of the item's file.
  const CATALOG = [
    {"section": "armor", "key": "max_health", "label": "PV max en plus", "field": "amount", "default": 0, "unit": "point"},
    {"section": "armor", "key": "armor", "label": "Armure", "field": "amount", "default": 0, "unit": "point"},
    {"section": "armor", "key": "damage_reduction", "label": "Réduction de dégâts", "field": "amount", "default": 0, "unit": "point"},
    {"section": "armor", "key": "dodge", "label": "Esquive (points)", "field": "amount", "default": 0, "unit": "point"},
    {"section": "armor", "key": "block", "label": "Blocage (points)", "field": "amount", "default": 0, "unit": "point"},
    {"section": "armor", "key": "thorns", "label": "Épines", "field": "amount", "default": 0, "unit": "point"},
    {"section": "armor", "key": "movement", "label": "Déplacement", "field": "amount", "default": 0, "unit": "point"},
    {"section": "armor", "key": "magic_power", "label": "Paliers de magie", "field": "amount", "default": 0, "unit": "point"},
    {"section": "armor", "key": "magic_gain", "label": "Gain de magie", "field": "amount", "default": 0, "unit": "point"},
    {"section": "armor", "key": "luck", "label": "Chance", "field": "amount", "default": 0, "unit": "point"},
    {"section": "weapon", "key": "attack_range", "label": "Portée d'attaque au-delà de 1", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "DamageEffect", "label": "Dégâts", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "HealEffect", "label": "Soin", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "ShieldBreakEffect", "label": "Brise-bouclier", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.STRENGTH", "label": "Statut Force (sur la cible)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.STRENGTH.self", "label": "Statut Force (au porteur), et effet Force", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.FEEBLE", "label": "Statut Dégâts en moins (sur la cible)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.FEEBLE.self", "label": "Statut Dégâts en moins (au porteur)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.WEAKNESS", "label": "Statut Faiblesse (sur la cible), et effet Faiblesse", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.WEAKNESS.self", "label": "Statut Faiblesse (au porteur)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.RESISTANCE", "label": "Statut Résistance (sur la cible)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.RESISTANCE.self", "label": "Statut Résistance (au porteur)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.HASTE", "label": "Statut Vitesse (sur la cible)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.HASTE.self", "label": "Statut Vitesse (au porteur)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.SLOW", "label": "Statut Lenteur (sur la cible)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.SLOW.self", "label": "Statut Lenteur (au porteur)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.RANGE_UP", "label": "Statut Portée + (sur la cible)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.RANGE_UP.self", "label": "Statut Portée + (au porteur)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.RANGE_DOWN", "label": "Statut Portée − (sur la cible)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "effect", "key": "StatusEffect.RANGE_DOWN.self", "label": "Statut Portée − (au porteur)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "HitAndRunTrait", "label": "Coup et repli", "field": null, "default": null, "unit": null},
    {"section": "weapon_trait", "key": "KitingTrait", "label": "Repli", "field": "caution", "default": 1.0, "unit": "point de prudence"},
    {"section": "weapon_trait", "key": "LuckTrait", "label": "Chance", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "MagicDamageTrait", "label": "Dégâts magiques", "field": null, "default": null, "unit": null},
    {"section": "weapon_trait", "key": "MagicGainTrait", "label": "Gain de magie", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "MagicPowerTrait", "label": "Paliers de magie", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "MovementTrait", "label": "Déplacement", "field": "cells", "default": 1, "unit": "case"},
    {"section": "weapon_trait", "key": "MultiStrikeTrait", "label": "Frappes multiples", "field": "strikes", "default": 2, "unit": "frappe"},
    {"section": "weapon_trait", "key": "MultiTargetTrait", "label": "Cibles multiples", "field": "targets", "default": 2, "unit": "cible"},
    {"section": "weapon_trait", "key": "OneShotTrait", "label": "Coup fatal", "field": "chance_per_tier", "default": 10, "unit": "% par palier"},
    {"section": "weapon_trait", "key": "OpeningHitTrait", "label": "Premier coup", "field": "damage", "default": 1, "unit": "dégât"},
    {"section": "weapon_trait", "key": "ParryTrait", "label": "Parade", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "RecoveryTrait", "label": "Récupération", "field": "turns", "default": 1, "unit": "tour"},
    {"section": "weapon_trait", "key": "ResistancePierceTrait", "label": "Ignore la résistance", "field": null, "default": null, "unit": null},
    {"section": "weapon_trait", "key": "RicochetTrait", "label": "Ricochets", "field": "count", "default": 1, "unit": "ricochet"},
    {"section": "weapon_trait", "key": "ShieldBreakTrait", "label": "Brise-bouclier", "field": "chance", "default": 1, "unit": "%"},
    {"section": "weapon_trait", "key": "ShieldGainTrait", "label": "Bouclier par frappe", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "ShieldPierceTrait", "label": "Perce-bouclier", "field": null, "default": null, "unit": null},
    {"section": "weapon_trait", "key": "SplashTrait", "label": "Éclaboussure", "field": "radius", "default": 1, "unit": "case de rayon"},
    {"section": "weapon_trait", "key": "ThornsTrait", "label": "Épines", "field": "damage", "default": 1, "unit": "dégât"},
    {"section": "weapon_trait", "key": "WeaponMagicTierTrait.TARGETS", "label": "Règle par palier de magie : cibles", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "WeaponMagicTierTrait.RICOCHETS", "label": "Règle par palier de magie : ricochets", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "WeaponMagicTierTrait.WEAKNESS", "label": "Règle par palier de magie : vulnérabilité", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "WeaponMagicTierTrait.OPENING_HIT", "label": "Règle par palier de magie : premier coup", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "WeaponMagicTierTrait.SHIELD_GAIN", "label": "Règle par palier de magie : bouclier par attaque", "field": "amount", "default": 1, "unit": "point"},
    {"section": "weapon_trait", "key": "WeaponMagicTierTrait.PARRY", "label": "Règle par palier de magie : parade", "field": "amount", "default": 1, "unit": "point"},
    {"section": "armor_trait", "key": "DamagePerRoomKillTrait", "label": "Dégâts par monstre tué dans la salle", "field": "amount", "default": 1, "unit": "point"},
    {"section": "armor_trait", "key": "GoldOnRoomClearedTrait", "label": "Or par salle terminée", "field": "amount", "default": 1, "unit": "point"},
    {"section": "armor_trait", "key": "MagicTierStatTrait.ARMOR", "label": "Stat par palier de magie : armure", "field": "amount", "default": 1, "unit": "point"},
    {"section": "armor_trait", "key": "MagicTierStatTrait.THORNS", "label": "Stat par palier de magie : épines", "field": "amount", "default": 1, "unit": "point"},
    {"section": "armor_trait", "key": "MagicTierStatTrait.MAX_HEALTH", "label": "Stat par palier de magie : PV max", "field": "amount", "default": 1, "unit": "point"},
    {"section": "armor_trait", "key": "MagicTierStatTrait.MOVEMENT", "label": "Stat par palier de magie : déplacement", "field": "amount", "default": 1, "unit": "point"},
    {"section": "armor_trait", "key": "MagicTierStatTrait.DODGE", "label": "Stat par palier de magie : esquive", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "ArmorArtifactEffect", "label": "Passif : armure", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "BlockArtifactEffect", "label": "Passif : blocage (points)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "BonusDamageArtifactEffect", "label": "Passif : dégâts bonus", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "DamageReductionArtifactEffect", "label": "Passif : réduction de dégâts", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "DodgeArtifactEffect", "label": "Passif : esquive (points)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "EchoArtifactEffect", "label": "Passif : écho", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "ExtraChestRewardsArtifactEffect", "label": "Donjon : récompenses en plus", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "ExtraStrikesArtifactEffect", "label": "Passif : attaques en plus", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "FirstHitArtifactEffect", "label": "Passif : premier coup", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "FreeRerollArtifactEffect", "label": "Donjon : rerolls gratuits par marchand", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "GoldArtifactEffect", "label": "Immédiat : or", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "GoldDamageArtifactEffect", "label": "Passif : dégâts selon l'or", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "GoldPerDisarmedTrapArtifactEffect", "label": "Donjon : or par piège désarmé", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "DamagePerRoomKillArtifactEffect", "label": "Passif : dégâts par monstre tué dans la salle", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "HealOnKillArtifactEffect", "label": "Passif : soin par monstre tué", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "HealOnRoomClearedArtifactEffect", "label": "Donjon : soin par salle terminée", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "LastingShieldArtifactEffect", "label": "Immédiat : bouclier durable", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "LuckArtifactEffect", "label": "Butin : chance", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "MagicGainArtifactEffect", "label": "Magie : gain de magie", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "MagicPowerArtifactEffect", "label": "Magie : paliers de magie", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "MarkOnDisarmArtifactEffect", "label": "Donjon : pièges marqués par piège désarmé", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "MaxHealthArtifactEffect", "label": "Immédiat : PV max", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "MaxHealthLossArtifactEffect", "label": "Immédiat : PV max perdus", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "MonsterWeaknessArtifactEffect", "label": "Passif : faiblesse des monstres", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "MonstersFlaggedArtifactEffect", "label": "Donjon : monstres marqués à l'entrée", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "ParryArtifactEffect", "label": "Passif : parade (points)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "RevealRangeArtifactEffect", "label": "Donjon : portée de révélation", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "ReviveArtifactEffect", "label": "Passif : résurrection", "field": null, "default": null, "unit": null},
    {"section": "artifact", "key": "ShopDiscountArtifactEffect", "label": "Donjon : remise du marchand (%)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "StartingWeaknessArtifactEffect", "label": "Passif : faiblesse au départ", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "StrengthPerHitTakenArtifactEffect", "label": "Passif : force par coup reçu", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "StrengthPerStrikeArtifactEffect", "label": "Passif : force par attaque", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "SurpriseShieldArtifactEffect", "label": "Passif : bouclier si surpris", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "ThornsArtifactEffect", "label": "Passif : épines", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "TrapAvoidArtifactEffect", "label": "Donjon : pièges évités (%)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "artifact", "key": "TrapsFlaggedArtifactEffect", "label": "Donjon : pièges marqués à l'entrée", "field": "amount", "default": 1, "unit": "point"},
    // Monsters (follow-up of DS-193): stats of one tier, attack effects
    // priced with the "effect" section, behaviors below.
    {"section": "monster", "key": "monster.max_health", "label": "PV", "field": "amount", "default": 1, "unit": "point"},
    {"section": "monster", "key": "monster.armor", "label": "Armure", "field": "amount", "default": 0, "unit": "point"},
    {"section": "monster", "key": "monster.resistance", "label": "Résistance", "field": "amount", "default": 0, "unit": "point"},
    {"section": "monster", "key": "monster.movement", "label": "Déplacement au-delà de 1", "field": "amount", "default": 1, "unit": "case"},
    {"section": "monster", "key": "monster.attack_range", "label": "Portée d'attaque au-delà de 1", "field": "amount", "default": 1, "unit": "case"},
    {"section": "monster_behavior", "key": "StealGoldBehavior.amount", "label": "Vol d'or : or fixe", "field": "amount", "default": 0, "unit": "or"},
    {"section": "monster_behavior", "key": "StealGoldBehavior.percent", "label": "Vol d'or : % de l'or détenu", "field": "percent", "default": 0, "unit": "%"},
    {"section": "monster_behavior", "key": "RageBehavior", "label": "Rage (force par coup)", "field": "amount", "default": 1, "unit": "point"},
    {"section": "monster_behavior", "key": "SummonBehavior", "label": "Invocation (par monstre invoqué)", "field": "count", "default": 1, "unit": "monstre"},
    {"section": "monster_behavior", "key": "SplitBehavior", "label": "Division (par monstre créé)", "field": "count", "default": 2, "unit": "monstre"},
    {"section": "monster_behavior", "key": "PriorityTargetBehavior", "label": "Cible prioritaire", "field": null, "default": null, "unit": null},
  ];
  const BY_KEY = new Map(CATALOG.map((item) => [item.key, item]));

  const RARITIES = [
    { value: "R0_COMMON", name: "Commun" },
    { value: "R1_UNCOMMON", name: "Peu commun" },
    { value: "R2_RARE", name: "Rare" },
    { value: "R3_EPIC", name: "Épique" },
    { value: "R4_LEGENDARY", name: "Légendaire" },
  ];
  // Monsters have no rarity: one target per tier of level (LevelData.tier).
  const TIERS = [1, 2, 3, 4, 5].map((tier) => ({ value: `T${tier}`, name: `Palier ${tier}`, tier }));
  // "levels": what the targets of the kind are given for.
  const KINDS = [
    { id: "weapons", label: "Armes", levels: RARITIES },
    { id: "armors", label: "Armures", levels: RARITIES },
    { id: "artifacts", label: "Artéfacts", levels: RARITIES },
    { id: "monsters", label: "Monstres", levels: TIERS },
  ];
  const MONSTER_STATS = ["max_health", "armor", "resistance", "movement", "attack_range"];
  // Stats counted beyond a base value (1 cell of movement or range is free).
  const MONSTER_STAT_BASE = { movement: 1, attack_range: 1 };
  const MONSTER_STAT_DEFAULT = { max_health: 1, armor: 0, resistance: 0, movement: 1, attack_range: 1 };
  const ARMOR_STATS = CATALOG.filter((item) => item.section === "armor").map((item) => item.key);
  // Defaults of the "stat" and "status" fields in the schemas.
  const DEFAULT_STAT = { WeaponMagicTierTrait: "TARGETS", MagicTierStatTrait: "ARMOR" };
  const DEFAULT_STATUS = "WEAKNESS";
  const BUDGET_COLLECTION = "budget";

  // --- Pure logic (no DOM), also used by the tests in the browser console. ---

  function plain(value) {
    return value && typeof value.toJS === "function" ? value.toJS() : value;
  }

  function toNumber(value) {
    const number = Number(value);
    return value === undefined || value === null || value === "" || Number.isNaN(number) ? 0 : number;
  }

  // Every cost of the catalog in order (0 when missing), then the keys the
  // catalog no longer knows, kept so that nothing typed is lost.
  function normalizeCosts(value) {
    const costs = plain(value) ?? {};
    const result = {};
    for (const item of CATALOG) result[item.key] = toNumber(costs[item.key]);
    // Old costs of the aliased effects are dropped: their status cost counts.
    for (const key of Object.keys(costs)) if (!(key in result) && !(key in EFFECT_ALIASES)) result[key] = toNumber(costs[key]);
    return result;
  }

  // A target for each kind and rarity (tier for monsters), 0 when missing.
  function normalizeTargets(value) {
    const targets = plain(value) ?? {};
    const result = {};
    for (const kind of KINDS) {
      result[kind.id] = {};
      for (const level of kind.levels) result[kind.id][level.value] = toNumber(targets[kind.id]?.[level.value]);
    }
    return result;
  }

  // Effects that do what a status effect does: they share its cost.
  // StrengthEffect = strength to the source, WeaknessEffect = weakness to the target.
  const EFFECT_ALIASES = { StrengthEffect: "StatusEffect.STRENGTH.self", WeaknessEffect: "StatusEffect.WEAKNESS" };

  function effectKey(effect) {
    if (effect.type in EFFECT_ALIASES) return EFFECT_ALIASES[effect.type];
    if (effect.type === "StatusEffect") return `StatusEffect.${effect.status || DEFAULT_STATUS}${effect.on_source ? ".self" : ""}`;
    return effect.type;
  }

  function traitKey(trait) {
    if (trait.type in DEFAULT_STAT) return `${trait.type}.${trait.stat || DEFAULT_STAT[trait.type]}`;
    return trait.type;
  }

  // What the cost of an effect or trait is multiplied by.
  function quantity(key, object) {
    const item = BY_KEY.get(key);
    if (!item || !item.field) return 1;
    const value = object[item.field];
    return value === undefined || value === null || value === "" ? item.default ?? 1 : toNumber(value);
  }

  // The parts of an item that cost something: [{key, quantity}].
  function itemParts(kind, data) {
    data = plain(data) ?? {};
    const parts = [];
    const objects = (list, keyOf) => {
      for (const object of plain(list) ?? []) {
        if (!object || !object.type) continue;
        const key = keyOf(object);
        parts.push({ key, quantity: quantity(key, object) });
      }
    };
    if (kind === "weapons") {
      const range = data.attack_range === undefined || data.attack_range === null || data.attack_range === "" ? 1 : toNumber(data.attack_range);
      if (range > 1) parts.push({ key: "attack_range", quantity: range - 1 });
      objects(data.attack?.effects, effectKey);
    }
    if (kind === "armors") {
      for (const stat of ARMOR_STATS) {
        const value = toNumber(data[stat]);
        if (value !== 0) parts.push({ key: stat, quantity: value });
      }
    }
    if (kind === "artifacts") {
      objects(data.effects, (effect) => effect.type);
    } else {
      objects(data.effects, effectKey);
      objects(data.traits, traitKey);
    }
    return parts;
  }

  function isSet(value) {
    return value !== undefined && value !== null && value !== "";
  }

  // Tier entries of a monster, like MonsterData.at_tier(): as many as its
  // longest list (stats or a behavior's tiers), at least one; past the end of
  // a list, its last entry.
  function monsterTierCount(data) {
    let count = (plain(data.tiers) ?? []).length;
    for (const behavior of plain(data.behaviors) ?? []) count = Math.max(count, (behavior?.tiers ?? []).length);
    return Math.max(count, 1);
  }

  function atTier(list, tier) {
    return list && list.length ? list[Math.min(tier, list.length) - 1] : null;
  }

  // The parts of a monster at one tier (1-based). Several attacks are used in
  // turn: their effects count for their average.
  function monsterParts(data, tier) {
    data = plain(data) ?? {};
    const stats = atTier(plain(data.tiers), tier) ?? data;
    const parts = [];
    for (const stat of MONSTER_STATS) {
      const value = isSet(stats[stat]) ? toNumber(stats[stat]) : MONSTER_STAT_DEFAULT[stat];
      const quantity = value - (MONSTER_STAT_BASE[stat] ?? 0);
      if (quantity !== 0) parts.push({ key: `monster.${stat}`, quantity });
    }
    const attacks = (plain(stats.attacks) ?? []).filter(Boolean);
    for (const attack of attacks) {
      for (const effect of attack.effects ?? []) {
        if (!effect || !effect.type) continue;
        const key = effectKey(effect);
        parts.push({ key, quantity: quantity(key, effect) / attacks.length });
      }
    }
    for (const behavior of plain(data.behaviors) ?? []) {
      if (!behavior || !behavior.type) continue;
      if (behavior.type === "StealGoldBehavior") {
        const values = atTier(behavior.tiers, tier) ?? behavior;
        for (const field of ["amount", "percent"]) {
          const value = toNumber(values[field]);
          if (value !== 0) parts.push({ key: `StealGoldBehavior.${field}`, quantity: value });
        }
        continue;
      }
      parts.push({ key: behavior.type, quantity: quantity(behavior.type, behavior) });
    }
    return parts;
  }

  function priceParts(parts, costs) {
    const lines = parts.map((part) => {
      const item = BY_KEY.get(part.key);
      const known = part.key in costs && !!item;
      const cost = costs[part.key] ?? 0;
      return { key: part.key, label: item ? item.label : part.key, unit: item?.unit ?? null, known, quantity: part.quantity, cost, points: cost * part.quantity };
    });
    return { lines, total: lines.reduce((sum, line) => sum + line.points, 0) };
  }

  // The budget of an item against the target of its rarity.
  function computeBudget(kind, data, settings) {
    data = plain(data) ?? {};
    const costs = normalizeCosts(settings?.costs);
    const targets = normalizeTargets(settings?.targets);
    const { lines, total } = priceParts(itemParts(kind, data), costs);
    const rarity = RARITIES.find((entry) => entry.value === data.rarity) ?? null;
    const target = rarity ? targets[kind]?.[rarity.value] ?? 0 : 0;
    return { total, target, rarity, lines };
  }

  // The budget of a monster at each of its tiers, against the target of the
  // tier (a tier past the targets uses the last target).
  function computeMonsterBudget(data, settings) {
    data = plain(data) ?? {};
    const costs = normalizeCosts(settings?.costs);
    const targets = normalizeTargets(settings?.targets).monsters;
    const tiers = [];
    for (let tier = 1; tier <= monsterTierCount(data); tier++) {
      const { lines, total } = priceParts(monsterParts(data, tier), costs);
      const level = TIERS[Math.min(tier, TIERS.length) - 1];
      tiers.push({ tier, total, target: targets[level.value] ?? 0, level, lines });
    }
    return { tiers };
  }

  function format(number) {
    return String(Math.round(number * 100) / 100).replace(".", ",");
  }

  // --- Budget settings read through the preview's getCollection(). ---

  const state = { getCollection: null, settings: null, error: null, listeners: new Set() };

  function notify() {
    for (const listener of state.listeners) listener();
  }

  async function loadSettings() {
    if (!state.getCollection) return;
    try {
      const entries = await state.getCollection(BUDGET_COLLECTION);
      const entry = Array.isArray(entries) ? entries[0] : entries;
      const data = entry && (typeof entry.get === "function" ? entry.get("data") : entry.data);
      state.settings = plain(data) ?? {};
      state.error = null;
    } catch (error) {
      state.error = String(error?.message ?? error);
    }
    notify();
  }

  function keepGetCollection(getCollection) {
    if (typeof getCollection !== "function" || state.getCollection) return;
    state.getCollection = getCollection;
    loadSettings();
  }

  window.DungeonBudget = {
    SECTIONS, CATALOG, KINDS, RARITIES, TIERS, normalizeCosts, normalizeTargets, itemParts, computeBudget,
    monsterParts, computeMonsterBudget, state, loadSettings,
  };

  // --- Field types ---

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  // Colors readable on Sveltia's light and dark themes alike.
  const CELL = { padding: "3px 8px", border: "1px solid rgba(128,128,128,0.35)" };
  const NUMBER_CELL = { ...CELL, textAlign: "right" };
  const INPUT = { width: "5em", textAlign: "right" };
  const OVER = "#e05252";
  const UNDER = "#2fa84f";

  // A number input that keeps what is being typed and only hands over numbers.
  function NumberInput({ value, label, readOnly, onChange, id }) {
    // The preview shows text: an input keeps its first value.
    if (!onChange) return h("span", { "aria-label": label }, format(value));
    return h("input", {
      id, type: "number", step: "any", min: -9999, max: 9999, defaultValue: value, disabled: readOnly, "aria-label": label,
      style: INPUT,
      onChange: (event) => {
        const number = Number(event.target.value);
        if (event.target.value === "" || Number.isNaN(number)) return;
        onChange(number);
      },
    });
  }

  function unitText(item) {
    return item.field ? `par ${item.unit}` : "forfait";
  }

  function CostsTable({ costs, readOnly, onChange, forID }) {
    const rows = [];
    SECTIONS.forEach((section) => {
      rows.push(h("tr", { key: `section-${section.id}` }, h("th", { colSpan: 3, style: { ...CELL, textAlign: "left", background: "rgba(128,128,128,0.15)" } }, section.label)));
      CATALOG.filter((item) => item.section === section.id).forEach((item, index) => {
        rows.push(h("tr", { key: item.key },
          h("td", { style: CELL }, item.label),
          h("td", { style: { ...CELL, color: "#777" } }, unitText(item)),
          h("td", { style: NUMBER_CELL }, h(NumberInput, {
            id: section.id === SECTIONS[0].id && index === 0 ? forID : undefined,
            value: costs[item.key], readOnly, label: `Coût : ${item.label}`,
            onChange: onChange ? (number) => onChange({ ...costs, [item.key]: number }) : undefined,
          }))));
      });
    });
    const unknown = Object.keys(costs).filter((key) => !BY_KEY.has(key));
    if (unknown.length) {
      rows.push(h("tr", { key: "unknown" }, h("td", { colSpan: 3, style: { ...CELL, color: OVER } }, `Coûts inconnus de l'éditeur, gardés : ${unknown.join(", ")}`)));
    }
    return h("table", { style: { borderCollapse: "collapse" } },
      h("thead", null, h("tr", null, h("th", { style: CELL }, "Stat, effet ou trait"), h("th", { style: CELL }, "Unité"), h("th", { style: CELL }, "Coût"))),
      h("tbody", null, rows));
  }

  function CostsControl(props) {
    const costs = normalizeCosts(props.value);
    return h("div", { style: { padding: "4px 0", overflowX: "auto" } },
      h(CostsTable, { costs, readOnly: !!props.readonly, onChange: props.onChange, forID: props.forID }));
  }

  // One table per kind of level: rarities (items), then tiers (monsters).
  function TargetsTable({ targets, readOnly, onChange, forID }) {
    const groups = [
      { title: "Rareté", levels: RARITIES, kinds: KINDS.filter((kind) => kind.levels === RARITIES) },
      { title: "Palier", levels: TIERS, kinds: KINDS.filter((kind) => kind.levels === TIERS) },
    ];
    return h("div", { style: { display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "flex-start" } }, groups.map((group, groupIndex) => {
      const head = h("tr", null, h("th", { style: CELL }, group.title), group.kinds.map((kind) => h("th", { key: kind.id, style: CELL }, kind.label)));
      const rows = group.levels.map((level, levelIndex) => h("tr", { key: level.value },
        h("th", { style: { ...CELL, textAlign: "left" } }, level.name),
        group.kinds.map((kind, kindIndex) => h("td", { key: kind.id, style: NUMBER_CELL }, h(NumberInput, {
          id: groupIndex === 0 && levelIndex === 0 && kindIndex === 0 ? forID : undefined,
          value: targets[kind.id][level.value], readOnly, label: `Budget cible : ${kind.label}, ${level.name}`,
          onChange: onChange ? (number) => onChange({ ...targets, [kind.id]: { ...targets[kind.id], [level.value]: number } }) : undefined,
        })))));
      return h("table", { key: group.title, style: { borderCollapse: "collapse" } }, h("thead", null, head), h("tbody", null, rows));
    }));
  }

  function TargetsControl(props) {
    const targets = normalizeTargets(props.value);
    return h("div", { style: { padding: "4px 0", overflowX: "auto" } },
      h(TargetsTable, { targets, readOnly: !!props.readonly, onChange: props.onChange, forID: props.forID }));
  }

  function useSettings() {
    const [, setTick] = React.useState(0);
    React.useEffect(() => {
      const listener = () => setTick((tick) => tick + 1);
      state.listeners.add(listener);
      loadSettings();
      return () => state.listeners.delete(listener);
    }, []);
    return state;
  }

  function entryData(entry) {
    if (!entry) return {};
    const data = typeof entry.get === "function" ? entry.get("data") : entry.data;
    return plain(data) ?? {};
  }

  function fieldOption(field, name) {
    if (!field) return undefined;
    return typeof field.get === "function" ? field.get(name) : field[name];
  }

  // "2 points", "3 cases de rayon": French plural from 2 on, on the first word.
  function unitFor(unit, quantity) {
    if (Math.abs(quantity) < 2 || !/^[a-zé]/.test(unit) || unit === "or") return unit;
    return unit.replace(/^(\S+?)s?(?=\s|$)/, "$1s");
  }

  function LinesTable({ lines }) {
    const HEAD = { ...CELL, background: "rgba(128,128,128,0.15)", fontWeight: 600 };
    if (!lines.length) return h("div", { style: { color: "#888", marginTop: "6px" } }, "Rien qui coûte.");
    return h("table", { style: { borderCollapse: "collapse", marginTop: "8px" } },
      h("thead", null, h("tr", null, ["Élément", "Valeur", "Coût", "Points"].map((title) => h("th", { key: title, style: HEAD }, title)))),
      h("tbody", null, lines.map((line, index) => h("tr", { key: index },
        h("td", { style: CELL }, line.label),
        h("td", { style: NUMBER_CELL }, line.unit ? `${format(line.quantity)} ${unitFor(line.unit, line.quantity)}` : "forfait"),
        h("td", { style: NUMBER_CELL }, line.known ? `× ${format(line.cost)}` : "pas de coût"),
        h("td", { style: NUMBER_CELL }, format(line.points))))));
  }

  function gapText(total, target) {
    return `${total > target ? "+" : ""}${format(total - target)}`;
  }

  // A monster: one line per tier (budget, target, gap), its detail folded.
  function MonsterBudgetView({ data, settings }) {
    const HEAD = { ...CELL, background: "rgba(128,128,128,0.15)", fontWeight: 600 };
    const { tiers } = computeMonsterBudget(data, settings);
    const over = tiers.filter((entry) => entry.total > entry.target).length;
    return h("div", { className: "db-budget", style: { padding: "4px 0", overflowX: "auto" } },
      h("div", { role: "status", className: "db-summary", style: { fontWeight: "bold", color: over ? OVER : UNDER } },
        over ? `Budget : ${over} palier${over > 1 ? "s" : ""} sur ${tiers.length} au-dessus de la cible` : `Budget : dans la cible aux ${tiers.length} paliers`),
      h("table", { style: { borderCollapse: "collapse", marginTop: "8px" } },
        h("thead", null, h("tr", null, ["Palier", "Budget", "Cible", "Écart"].map((title) => h("th", { key: title, style: HEAD }, title)))),
        h("tbody", null, tiers.map((entry) => h("tr", { key: entry.tier },
          h("td", { style: CELL }, entry.level.tier === entry.tier ? entry.level.name : `Palier ${entry.tier} (cible du ${entry.level.tier})`),
          h("td", { style: NUMBER_CELL }, format(entry.total)),
          h("td", { style: NUMBER_CELL }, format(entry.target)),
          h("td", { style: { ...NUMBER_CELL, color: entry.total > entry.target ? OVER : UNDER, fontWeight: 600 } }, gapText(entry.total, entry.target)))))),
      tiers.map((entry) => h("details", { key: entry.tier, style: { marginTop: "6px" } },
        h("summary", { style: { cursor: "pointer" } }, `Détail du palier ${entry.tier} : ${format(entry.total)} ${unitFor("point", entry.total)}`),
        h(LinesTable, { lines: entry.lines }))),
      h("button", { type: "button", style: { marginTop: "8px" }, onClick: () => loadSettings() }, "Relire les coûts"));
  }

  function BudgetView({ kind, data }) {
    const current = useSettings();
    if (current.error) return h("div", { style: { color: OVER } }, `Budget illisible : ${current.error}`);
    if (!current.settings) {
      return h("div", { style: { color: "#777" } }, "Ouvrir l'aperçu (volet de droite) une fois pour calculer le budget : seul l'aperçu peut lire la collection « Budget ».");
    }
    if (kind === "monsters") return h(MonsterBudgetView, { data, settings: current.settings });
    const budget = computeBudget(kind, data, current.settings);
    const over = budget.total > budget.target;
    const summary = !budget.rarity
      ? `Budget : ${format(budget.total)} (pas de rareté, pas de cible)`
      : budget.target === 0 && budget.total === 0
        ? `Budget : 0 (cible ${budget.rarity.name} : 0)`
        : `Budget : ${format(budget.total)} / cible ${budget.rarity.name} ${format(budget.target)} (${over ? "+" : ""}${format(budget.total - budget.target)})`;
    return h("div", { className: "db-budget", style: { padding: "4px 0", overflowX: "auto" } },
      h("div", { role: "status", className: "db-summary", style: { fontWeight: "bold", color: budget.rarity ? (over ? OVER : UNDER) : "inherit" } }, summary),
      h(LinesTable, { lines: budget.lines }),
      h("button", { type: "button", style: { marginTop: "8px" }, onClick: () => loadSettings() }, "Relire les coûts"));
  }

  function ScoreControl(props) {
    return h(BudgetView, { kind: fieldOption(props.field, "budget_kind"), data: entryData(props.entry) });
  }

  function ScorePreview() {
    return null;
  }

  CMS.registerWidget("budget-costs", CostsControl, (props) => h(CostsTable, { costs: normalizeCosts(props.value), readOnly: true }));
  CMS.registerWidget("budget-targets", TargetsControl, (props) => h(TargetsTable, { targets: normalizeTargets(props.value), readOnly: true }));
  CMS.registerWidget("budget-score", ScoreControl, ScorePreview);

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
    .db-budget table { font-size: 14px; }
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

  // Preview of the weapons, armors, artifacts and monsters: the budget, then the filled
  // fields. Its real job is to hand getCollection() over.
  function previewTemplate(kind) {
    return function BudgetPreview(props) {
      keepGetCollection(props.getCollection);
      const data = entryData(props.entry);
      const hidden = new Set(["budget", "display_name"]);
      // In the order of the form (LABELS follows config.yml), unknown fields last.
      const order = Object.keys(LABELS);
      const rank = (name) => (order.includes(name) ? order.indexOf(name) : order.length);
      const fields = Object.keys(data).filter((name) => !hidden.has(name) && !isBlank(data[name]))
        .sort((a, b) => rank(a) - rank(b));
      const value = (name) => h("div", { className: "db-value" }, props.widgetFor ? props.widgetFor(name) : String(data[name]));
      return h("div", { className: "db-preview" },
        h("style", null, PREVIEW_CSS),
        h("p", { className: "db-title" }, data.display_name || "Sans nom", data.draft ? " (brouillon)" : ""),
        h("section", { className: "db-card" }, h("h2", null, "Budget"), h(BudgetView, { kind, data })),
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
  for (const kind of KINDS) CMS.registerPreviewTemplate(kind.id, previewTemplate(kind.id));
})();
