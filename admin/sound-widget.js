// Sounds of the game (docs/data/editor-sounds.md of the game repository).
//
// - Field type "sound-files": the files of a moment (data/sounds/*.json, key
//   "files"), each with a play button; "Ajouter un son" opens the library with a
//   search, a filter by pack and a play button on every line.
// - Field type "sound-library": every sound file (editor_data/sound_library.json,
//   key "sounds"), with a play button, its note (editable) and the moments that
//   use it.
//
// The sounds were bought: this repository is public and holds NONE of them.
// They are read from the private game repository by Sveltia itself (getAsset),
// with the token of the person signed in.
//
// A field cannot read another file in Sveltia 0.252.0: only preview templates
// get getCollection(). As in luck-chart-widget.js, the ones registered here
// keep it: the library shows up once the preview has been opened.
(function () {
  "use strict";

  const LIBRARY = "sound_library";
  const SOUNDS = "sounds";
  const PACKS = {
    music: "Musiques", battle: "Combat", ui: "Interface", movement: "Déplacements", magic: "Magie", heal: "Soins et statuts",
  };

  // --- Pure functions. ---

  function plain(value) {
    return value && typeof value.toJS === "function" ? value.toJS() : value;
  }

  function toFiles(value) {
    const files = plain(value);
    return Array.isArray(files) ? files.filter((file) => typeof file === "string" && file) : [];
  }

  function toSounds(value) {
    const sounds = plain(value);
    return Array.isArray(sounds) ? sounds.filter((sound) => sound && sound.file) : [];
  }

  // "/assets/audio/sfx/ui/011_Confirm_01.wav" gives "011 Confirm 01".
  function fileName(file) {
    return String(file).replace(/^.*\//, "").replace(/\.[^.]*$/, "").replace(/_/g, " ").trim();
  }

  // Lowercase, without accents: "Épée" is found by "epee".
  function normalize(text) {
    return String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  // The sounds of a pack ("" for all) whose name, note or moments hold every word.
  function search(sounds, words, pack, usages) {
    const wanted = normalize(words).split(/\s+/).filter(Boolean);
    return sounds.filter((sound) => {
      if (pack && sound.pack !== pack) return false;
      const text = normalize(`${fileName(sound.file)} ${sound.note} ${(usages?.[sound.file] ?? []).join(" ")}`);
      return wanted.every((word) => text.includes(word));
    });
  }

  // File -> labels of the moments that play it.
  function usagesOf(cues) {
    const usages = {};
    for (const cue of cues) for (const file of new Set(toFiles(cue.files))) (usages[file] ??= []).push(cue.label);
    return usages;
  }

  function gainOf(volumeDb) {
    const db = Number(volumeDb);
    return Number.isFinite(db) ? 10 ** (db / 20) : 1;
  }

  window.SoundWidget = { toFiles, toSounds, fileName, search, usagesOf, gainOf };

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  // --- Listening: one sound at a time, on every field and preview. ---

  const player = { context: null, source: null, file: null, loading: null, errors: {}, buffers: new Map(), listeners: new Set() };

  function notify(listeners) {
    for (const listener of listeners) listener();
  }

  function useStore(listeners) {
    const [, setVersion] = React.useState(0);
    React.useEffect(() => {
      const listener = () => setVersion((version) => version + 1);
      listeners.add(listener);
      return () => listeners.delete(listener);
    }, []);
  }

  function stop() {
    const source = player.source;
    player.source = null;
    player.file = null;
    player.loading = null;
    if (source) {
      source.onended = null;
      source.stop();
    }
  }

  async function loadBuffer(file, getAsset) {
    if (player.buffers.has(file)) return player.buffers.get(file);
    const asset = typeof getAsset === "function" ? getAsset(file) : null;
    if (!asset || typeof asset.toBase64 !== "function") throw new Error("fichier introuvable");
    const text = await asset.toBase64();
    const bytes = Uint8Array.from(atob(String(text).replace(/^data:[^,]*,/, "")), (character) => character.charCodeAt(0));
    const buffer = await player.context.decodeAudioData(bytes.buffer);
    player.buffers.set(file, buffer);
    // Decoded sounds are heavy: keep the last ones only.
    if (player.buffers.size > 30) player.buffers.delete(player.buffers.keys().next().value);
    return buffer;
  }

  // Music loops, as in the game: the seam can be judged here.
  async function play(file, getAsset, volumeDb) {
    // Created and resumed in the click itself: Safari refuses it later.
    player.context ??= new (window.AudioContext || window.webkitAudioContext)();
    player.context.resume();
    stop();
    player.loading = file;
    delete player.errors[file];
    notify(player.listeners);
    try {
      const buffer = await loadBuffer(file, getAsset);
      if (player.loading !== file) return;
      const source = player.context.createBufferSource();
      const gain = player.context.createGain();
      source.buffer = buffer;
      source.loop = file.includes("/music/");
      gain.gain.value = gainOf(volumeDb);
      source.connect(gain).connect(player.context.destination);
      source.onended = () => {
        stop();
        notify(player.listeners);
      };
      source.start();
      player.source = source;
      player.file = file;
    } catch (error) {
      player.errors[file] = String(error?.message ?? error);
    }
    if (player.loading === file) player.loading = null;
    notify(player.listeners);
  }

  // --- Library and moments, read through the preview's getCollection(). ---

  const store = { getCollection: null, sounds: null, usages: {}, error: null, listeners: new Set() };

  function asList(entries) {
    return Array.isArray(entries) ? entries : entries ? [entries] : [];
  }

  function entryData(entry) {
    if (!entry) return {};
    return plain(typeof entry.get === "function" ? entry.get("data") : entry.data) ?? {};
  }

  async function loadStore() {
    if (!store.getCollection) return;
    try {
      const [library, cues] = await Promise.all([LIBRARY, SOUNDS].map((name) => store.getCollection(name)));
      store.sounds = toSounds(entryData(asList(library)[0]).sounds);
      store.usages = usagesOf(asList(cues).map(entryData));
      store.error = null;
    } catch (error) {
      store.error = String(error?.message ?? error);
    }
    notify(store.listeners);
  }

  function useCollections(getCollection) {
    // Read again each time a preview opens: the moments may have been changed.
    React.useEffect(() => {
      if (typeof getCollection !== "function") return;
      store.getCollection = getCollection;
      loadStore();
    }, []);
  }

  // --- Views (colors readable on the light and dark themes alike). ---

  const LINE = "1px solid rgba(128,128,128,0.35)";
  const ROW = { display: "flex", alignItems: "center", gap: "8px", padding: "6px 4px", borderBottom: LINE };
  const BUTTON = {
    padding: "4px 10px", border: LINE, borderRadius: "4px", background: "rgba(128,128,128,0.15)", color: "inherit",
    cursor: "pointer", flex: "none", font: "inherit",
  };
  const FIELD = { padding: "4px 8px", border: LINE, borderRadius: "4px", background: "transparent", color: "inherit", font: "inherit" };
  const SMALL = { fontSize: "12px", opacity: 0.8 };

  function Button({ label, title, onClick, disabled }) {
    return h("button", { type: "button", style: { ...BUTTON, opacity: disabled ? 0.4 : 1 }, title, "aria-label": title, onClick, disabled }, label);
  }

  function PlayButton({ file, getAsset, volumeDb }) {
    useStore(player.listeners);
    const playing = player.file === file;
    const name = fileName(file);
    return h(React.Fragment, null,
      h(Button, {
        label: player.loading === file ? "…" : playing ? "■" : "▶",
        title: playing ? `Arrêter ${name}` : `Écouter ${name}`,
        onClick: () => {
          if (!playing) return void play(file, getAsset, volumeDb);
          stop();
          notify(player.listeners);
        },
      }),
      player.errors[file] ? h("span", { role: "alert", style: { ...SMALL, color: "#e05252" } }, `Illisible : ${player.errors[file]}`) : null);
  }

  function SoundText({ sound, usages, hideNote }) {
    const used = usages?.[sound.file] ?? [];
    return h("div", { style: { flex: "1 1 200px", minWidth: 0 } },
      h("div", null, h("strong", null, fileName(sound.file)),
        h("span", { style: SMALL }, ` · ${PACKS[sound.pack] ?? sound.pack ?? "?"}${sound.seconds ? ` · ${String(sound.seconds).replace(".", ",")} s` : ""}`)),
      hideNote || !sound.note ? null : h("div", { style: SMALL }, sound.note),
      used.length ? h("div", { style: SMALL }, `Utilisé par : ${used.join(" ; ")}`) : null);
  }

  // Search and filter over the library; action(sound) draws the end of a line.
  function Browser({ sounds, usages, getAsset, action, hideNote, height }) {
    const [words, setWords] = React.useState("");
    const [pack, setPack] = React.useState("");
    const found = search(sounds, words, pack, usages);
    const packs = [...new Set(sounds.map((sound) => sound.pack))];
    return h("div", null,
      h("div", { style: { display: "flex", flexWrap: "wrap", gap: "8px", margin: "8px 0", alignItems: "center" } },
        h("input", {
          type: "search", placeholder: "Chercher : épée, porte, soin…", "aria-label": "Chercher un son", style: { ...FIELD, flex: "1 1 180px" },
          value: words, onChange: (event) => setWords(event.target.value),
        }),
        h("select", { "aria-label": "Pack", style: FIELD, value: pack, onChange: (event) => setPack(event.target.value) },
          h("option", { value: "" }, "Tous les packs"),
          packs.map((name) => h("option", { key: name, value: name }, PACKS[name] ?? name))),
        h("span", { style: SMALL }, `${found.length} son${found.length > 1 ? "s" : ""}`)),
      h("div", { style: { maxHeight: height, overflowY: "auto", border: LINE, borderRadius: "4px" } },
        found.map((sound) => h("div", { key: sound.file, style: { ...ROW, flexWrap: "wrap" } },
          h(PlayButton, { file: sound.file, getAsset }),
          h(SoundText, { sound, usages, hideNote }),
          action ? action(sound) : null))));
  }

  function soundOf(file) {
    return store.sounds?.find((sound) => sound.file === file) ?? { file, pack: String(file).split("/").at(-2) };
  }

  function FilesControl(props) {
    useStore(store.listeners);
    const [open, setOpen] = React.useState(false);
    const files = toFiles(props.value);
    const volumeDb = entryData(props.entry).volume_db;
    // Sveltia ignores an empty list: null empties the field.
    const change = (next) => props.onChange(next.length ? next : null);
    return h("div", { id: props.forID },
      files.length ? null : h("p", { style: SMALL }, "Aucun fichier : ce moment est muet."),
      files.map((file, index) => h("div", { key: `${file}-${index}`, style: ROW },
        h(PlayButton, { file, getAsset: props.getAsset, volumeDb }),
        h(SoundText, { sound: soundOf(file) }),
        h(Button, { label: "Retirer", title: `Retirer ${fileName(file)}`, onClick: () => change(files.filter((_, other) => other !== index)) }))),
      h("div", { style: { marginTop: "8px" } },
        h(Button, { label: open ? "Fermer la bibliothèque" : "Ajouter un son", onClick: () => setOpen(!open) })),
      !open ? null : store.sounds
        ? h(Browser, {
          sounds: store.sounds, usages: store.usages, getAsset: props.getAsset, height: "420px",
          action: (sound) => h(Button, {
            label: files.includes(sound.file) ? "Choisi" : "Ajouter", title: `Ajouter ${fileName(sound.file)}`,
            disabled: files.includes(sound.file), onClick: () => change([...files, sound.file]),
          }),
        })
        : h("p", { style: SMALL }, store.error
          ? `Bibliothèque illisible : ${store.error}`
          : "Ouvrir l'aperçu une fois (l'œil, en haut) pour charger la bibliothèque."));
  }

  function LibraryControl(props) {
    useStore(store.listeners);
    const sounds = toSounds(props.value);
    // Notes typed one after the other: always start from the last list sent.
    const latest = React.useRef(sounds);
    latest.current = sounds;
    const setNote = (file, note) => {
      latest.current = latest.current.map((sound) => (sound.file === file ? { ...sound, note } : sound));
      props.onChange(latest.current);
    };
    return h("div", { id: props.forID },
      store.sounds ? null : h("p", { style: SMALL }, "Ouvrir l'aperçu une fois (l'œil, en haut) pour voir quels moments utilisent chaque son."),
      h(Browser, {
        sounds, usages: store.usages, getAsset: props.getAsset, hideNote: true, height: "70vh",
        action: (sound) => h("input", {
          type: "text", defaultValue: sound.note ?? "", placeholder: "Note", "aria-label": `Note de ${fileName(sound.file)}`,
          style: { ...FIELD, flex: "2 1 260px" },
          onBlur: (event) => {
            if (event.target.value !== (sound.note ?? "")) setNote(sound.file, event.target.value);
          },
        }),
      }));
  }

  function FilesList({ files, getAsset, volumeDb }) {
    useStore(store.listeners);
    return h("div", null, files.map((file, index) => h("div", { key: `${file}-${index}`, style: ROW },
      h(PlayButton, { file, getAsset, volumeDb }), h(SoundText, { sound: soundOf(file) }))));
  }

  CMS.registerWidget("sound-files", FilesControl, (props) => h(FilesList, { files: toFiles(props.value), getAsset: props.getAsset }));
  CMS.registerWidget("sound-library", LibraryControl, (props) => h("p", null, `${toSounds(props.value).length} sons`));

  // Previews. Their other job is to hand getCollection() over.
  function CuePreview(props) {
    useCollections(props.getCollection);
    const data = entryData(props.entry);
    const files = toFiles(data.files);
    return h("div", { style: { padding: "16px" } },
      h("h2", null, data.label), h("p", null, data.context),
      data.silent ? h("p", null, "Muet exprès.") : files.length
        ? h(FilesList, { files, getAsset: props.getAsset, volumeDb: data.volume_db })
        : h("p", null, "Aucun fichier : ce moment est muet."));
  }

  function LibraryPreview(props) {
    useCollections(props.getCollection);
    useStore(store.listeners);
    const sounds = toSounds(entryData(props.entry).sounds);
    const unused = sounds.filter((sound) => !store.usages[sound.file]).length;
    return h("div", { style: { padding: "16px" } },
      h("h2", null, "Bibliothèque de sons"),
      h("p", null, `${sounds.length} sons, dont ${sounds.length - unused} utilisés dans le jeu.`),
      h("p", null, "Sons et musiques : Leohpaz."));
  }

  CMS.registerPreviewTemplate(SOUNDS, CuePreview);
  CMS.registerPreviewTemplate(LIBRARY, LibraryPreview);
})();
