# dungeon-sweeper-editor

Éditeur web des données d'équilibrage de DungeonSweeper, basé sur
[Sveltia CMS](https://github.com/sveltia/sveltia-cms) (licence MIT,
`admin/sveltia-cms.LICENSE.txt`). Ce dépôt public ne contient que l'interface
et sa configuration : **aucune donnée de jeu, aucun secret**. Les données sont
les fichiers JSON du dépôt privé `Haibo14/DungeonSweeper` (format :
`docs/data.md` de ce dépôt).

Pour l'instant : armes (`data/equipment/weapons/*.json`), armures
(`data/equipment/armors/*.json`), monstres (`data/monsters/*.json`), pièges
(`data/traps/*.json`), biomes (`data/biomes/*.json`), artéfacts (`data/artifacts/*.json`), potions
(`data/potions/*.json`), étages
(`data/levels/*.json`, sans création ni suppression : leur ordre est dans
la collection « Donjon »), réglages du donjon (`data/dungeon/dungeon.json`), prix
(`data/prices/equipment_prices.json`), joueur (`data/player/player.json`), héros
(`data/heroes/*.json`), boss (`data/bosses/*.json`), sons du jeu
(`data/sounds/*.json`, sans création ni suppression) et bibliothèque de sons
(`editor_data/sound_library.json`).

## Contenu

- `admin/index.html` : charge Sveltia et lui indique sa config (chemins
  relatifs : sur GitHub Pages, le site vit sous `/dungeon-sweeper-editor/`).
- `admin/config.yml` : collections rangées en groupes séparés par des
  `- divider: true`, chacune avec une icône Material Symbols (`icon`) :
  Personnage (héros, joueur), Objets (armes, armures, artéfacts, potions),
  Dangers (monstres, boss, pièges), Donjon (donjon, étages, biomes),
  Réglages (prix) ; `backend: github`,
  `repo: Haibo14/DungeonSweeper`, `branch: balance`.
- `admin/sveltia-cms.js` et `admin/chunks/` : Sveltia CMS **0.252.0**, copié
  dans le dépôt plutôt que chargé depuis un CDN (un script externe modifié
  pourrait voler le token GitHub).
- `admin/puzzle-grid-widget.js` : notre type de champ `puzzle-grid` (grille
  cliquable des puzzles, deux sortes selon le champ « Sorte » : dangers et
  contrôle d'une seule disposition, ou chiffres et cases sûres calculées ;
  cases « ? »), écrit à la main sans dépendance. Il recopie
  `PuzzleData.get_errors()` et `PuzzleSolver` du jeu : les garder en phase.
- `admin/difficulty-table-widget.js` : notre type de champ `difficulty-table`
  (paliers de difficulté en tableau : une ligne par palier, une colonne par
  étage, puis les éclats en plus par boss), sans dépendance. Il recopie
  `DifficultySettings.get_errors()` et `get_extra_hazard_percent()` du jeu :
  les garder en phase.
- `admin/monster-tier-table-widget.js` : notre type de champ
  `monster-tier-table` (paliers des monstres en tableau : une colonne par
  palier, une ligne par stat puis par effet d'attaque, cases changées
  surlignées), sans dépendance. Il suit les bornes de
  `schema/monster_tier.schema.json` et les sortes d'effets du jeu : les garder
  en phase. Le format écrit ne change pas.
- `admin/trap-tier-table-widget.js` : notre type de champ `trap-tier-table`
  (paliers des pièges en tableau, sur le modèle du précédent : une colonne
  par palier, une ligne par effet, case à cocher pour les effets sans
  montant), sans dépendance. Liste vide permise (effets du piège à tous les
  paliers). Mêmes bornes et sortes d'effets à garder en phase.
- `admin/luck-chart-widget.js` : notre type de champ `luck-chart` (DS-192),
  graphique seulement : chances de chaque rareté selon la chance, chance de
  chaque étage en pointillés et tableau par étage, calculés depuis les autres
  champs de la fiche « Chance » pendant qu'on les change. N'écrit jamais de
  valeur (champ vide, omis du fichier). Il recopie `LuckSettings.get_odds()`
  du jeu : les garder en phase.
- `admin/sound-widget.js` : nos types de champ `sound-files` (sons d'un moment
  du jeu, avec écoute et choix dans la bibliothèque) et `sound-library` (tous
  les fichiers, avec écoute, note et usages), sans dépendance. Les sons sont
  achetés : **ne jamais en copier ici** (dépôt public), ils sont lus dans le
  dépôt privé avec le jeton de la personne connectée. Détail :
  `docs/data/editor-sounds.md` du dépôt du jeu.
- `admin/vendor/immutable.es.js` : Immutable.js **5.1.9** (licence MIT,
  `admin/vendor/immutable.LICENSE.txt`). Sveltia l'importe depuis
  `unpkg.com/immutable@5.1.9/dist/immutable.es.js` dès qu'un type de champ
  maison existe ; l'import map de `index.html` le redirige vers cette copie.
  Copie tirée du commit `00ba7d3` de la branche `npm` de
  `github.com/immutable-js/immutable-js` (le build de la release 5.1.9),
  SHA-512 commençant par `37dcc1ff74ea28fd`, **non comparée à l'archive npm**
  (registre inaccessible depuis la VM) : à vérifier avec la méthode de
  « Mettre à jour Sveltia » (paquet `immutable`, fichier
  `package/dist/immutable.es.js`). Après une mise à jour de Sveltia, relire la
  version d'Immutable qu'il importe (`grep -o 'immutable@[0-9.]*'
  admin/sveltia-cms.js`) et mettre à jour la copie et l'import map.
- `.nojekyll` : GitHub Pages sert les fichiers tels quels.

## Ce qui vient encore de l'extérieur

Le script principal et ses morceaux de code (`chunks/`) sont servis par ce
dépôt. Sveltia télécharge encore, depuis des CDN :

- la traduction de son interface (`unpkg.com/@sveltia/cms@0.252.0/locales/…`,
  fichier JSON) et une vérification de nouvelle version (`package.json`) ;
- ses polices (`cdn.jsdelivr.net/fontsource/…`) ;
- des bibliothèques propres à certains widgets (carte, code, PDF…), que la
  config actuelle n'utilise pas.

Pour bloquer tout script externe, il faudrait une Content Security Policy
(`<meta http-equiv="Content-Security-Policy">`), à mettre au point et tester
avec une vraie connexion GitHub.

## Mettre à jour Sveltia

Sans Node.js, à la main (ce que fait `npm i @sveltia/cms`) :

1. Lire la version et l'empreinte publiées :
   `https://registry.npmjs.org/@sveltia/cms/<version>` (champs `dist.tarball`
   et `dist.integrity`).
2. Télécharger l'archive `.tgz` et vérifier son empreinte SHA-512 :
   `openssl dgst -sha512 -binary cms-<version>.tgz | openssl base64 -A` doit
   donner la valeur de `dist.integrity` (sans le préfixe `sha512-`).
3. Copier depuis l'archive : `package/dist/sveltia-cms.js` → `admin/`,
   `package/dist/chunks/*.js` → `admin/chunks/`,
   `package/dist/chunks/assets/*.js` → `admin/chunks/assets/` (supprimer les
   anciens), `package/LICENSE.txt` → `admin/sveltia-cms.LICENSE.txt`.
4. Mettre à jour le numéro de version dans ce README et dans `index.html`.
5. Vérifier la version d'Immutable.js importée par Sveltia (voir « Contenu »,
   `admin/vendor/`).

## Publier sur GitHub Pages

Une fois ce dépôt poussé : Settings → Pages → « Deploy from a branch », branche
`main`, dossier `/ (root)`. L'éditeur est alors à
`https://haibo14.github.io/dungeon-sweeper-editor/admin/`.

Connexion : « Sign In with GitHub » demande un serveur d'authentification
OAuth (`backend.base_url`, non configuré). Sans lui, utiliser « Sign In Using
Access Token » avec un jeton GitHub à accès limité au dépôt `DungeonSweeper`
(contenu en lecture et écriture). Le jeton reste dans le navigateur ; ne
jamais l'écrire dans ce dépôt.

## Tester en local

1. Servir ce dépôt avec n'importe quel serveur statique sur `localhost`,
   depuis sa racine, par exemple `python -m http.server 8080` ou l'extension
   « Live Server » de VS Code.
2. Ouvrir `http://localhost:8080/admin/` dans **Chrome, Edge ou Brave**. Le
   mode local utilise l'API File System Access, absente de Firefox et Safari.
   Le navigateur intégré de l'application Claude ne convient pas : il annule
   la fenêtre de choix de dossier.
3. Cliquer sur **« Work with Local Repository »** et choisir la **racine du
   dépôt du jeu** (le dossier qui contient `project.godot`). Sveltia travaille
   sur la branche sortie dans ce dossier.
4. Les modifications sont écrites directement dans les fichiers, sans commit.
   Les relire avec `git diff` dans le dépôt du jeu, puis les commiter
   soi-même sur une branche.

## À observer pendant le test

- Formatage écrit par le CMS : indentation de 2 espaces, fins de ligne LF,
  saut de ligne final, clés dans l'ordre des champs de la config.
- Champs laissés vides : absents du fichier
  (`output.omit_empty_optional_fields`), le jeu prend la valeur par défaut.
- Nom du fichier d'une nouvelle arme : tiré du nom (« Hache de guerre » →
  `hache_de_guerre.json`).
- Effets de l'attaque : ajout, suppression, changement de type.
- Liste des armes : tri, filtres et groupes par type et rareté ; liste des
  armures : par emplacement et rareté.
- Icône : vignette et choix dans la grille des PNG de `assets/icons/weapons/`
  (armes) ou `assets/icons/equipment/` (armures).
- Apparence des monstres : choix dans la grille des aperçus de
  `assets/icons/sprites/dungeon_tileset_ii/`, vignette de la liste des
  monstres ; même grille pour l'apparence d'un boss (champ « Apparence »
  de « Boss », vignette de leur liste).
- Apparence des héros : choix dans la grille des aperçus de
  `assets/icons/heroes/` (personnages jouables seulement), vignette de la
  liste des héros.
