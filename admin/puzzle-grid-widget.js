// Custom Sveltia CMS field type "puzzle-grid" for the "rows" of a puzzle
// (data/puzzles/<id>.json of the game repository, docs/data/format-mystery.md).
// A clickable grid instead of lines of text; the stored value is unchanged: a
// list of strings, one character per cell. Two kinds of puzzle (field "kind"
// of the entry, DS-175):
// - MARK, drawn from the dangers: "*" danger, "#" hidden safe cell, "." cell
//   shown with its number, "?" cell shown without its number. A single layout
//   of the dangers next to a number must fit the numbers.
// - SAFE, drawn from the numbers: "#" hidden cell, "0"-"8" cell shown with
//   that number, "?" cell shown without its number. The cells safe in every
//   layout are computed and highlighted.
// The total danger count is never known. The checks mirror
// PuzzleData.get_errors() and PuzzleSolver of the game: keep them in step.
(function () {
  "use strict";

  const MINE = "*";
  const HIDDEN = "#";
  const REVEALED = ".";
  const QUESTION = "?";
  const DIGITS = "012345678";
  const MARK = "MARK";
  const SAFE = "SAFE";
  // PuzzleData.MAX_SIZE.
  const MAX_SIZE = 5;
  const DEFAULT_SIZE = 4;
  // PuzzleSolver.LAYOUT_CAP.
  const LAYOUT_CAP = 65536;
  // Click order of a cell, per kind (right click: the other way).
  const ORDER = {
    [MARK]: [REVEALED, HIDDEN, MINE, QUESTION],
    [SAFE]: [HIDDEN, "1", "2", "3", "4", "5", "6", "7", "8", "0", QUESTION],
  };
  const ALLOWED = { [MARK]: /^[*#.?]*$/, [SAFE]: /^[#0-8?]*$/ };
  const FILL = { [MARK]: REVEALED, [SAFE]: HIDDEN };

  // --- Pure logic (no DOM), also used by the tests in the browser console. ---

  // The value as a plain list of strings, whatever Sveltia hands over.
  function toRows(value) {
    if (value && typeof value.toJS === "function") value = value.toJS();
    if (!Array.isArray(value)) return [];
    return value.map((row) => (typeof row === "string" ? row : String(row ?? "")));
  }

  function makeRows(width, height, fill) {
    return Array.from({ length: height }, () => (fill ?? REVEALED).repeat(width));
  }

  function isDigit(cell) {
    return cell !== undefined && cell.length === 1 && DIGITS.includes(cell);
  }

  // The kind of the entry (its "kind" field, MARK when empty); without an entry,
  // guessed from the characters (a digit: SAFE).
  function kindOf(entry, rows) {
    try {
      let data = entry && (typeof entry.get === "function" ? entry.get("data") : entry.data);
      if (data && typeof data.toJS === "function") data = data.toJS();
      if (data && typeof data === "object") return data.kind === SAFE ? SAFE : MARK;
    } catch (error) {
      // Fall back on the rows.
    }
    return (rows ?? []).some((row) => /[0-8]/.test(row)) ? SAFE : MARK;
  }

  // The rows resized to width x height, keeping the cells that still fit.
  function resize(rows, width, height, kind) {
    kind = kind ?? MARK;
    const result = [];
    for (let y = 0; y < height; y++) {
      let row = "";
      for (let x = 0; x < width; x++) {
        const cell = rows[y]?.[x];
        row += cell !== undefined && ALLOWED[kind].test(cell) ? cell : FILL[kind];
      }
      result.push(row);
    }
    return result;
  }

  function setCell(rows, x, y, cell) {
    return rows.map((row, index) => (index === y ? row.slice(0, x) + cell + row.slice(x + 1) : row));
  }

  // The next character of a cell on a click (step 1) or a right click (-1).
  function nextCell(kind, cell, step) {
    const order = ORDER[kind];
    const index = order.indexOf(cell);
    return order[(index < 0 ? 0 : index + (step ?? 1) + order.length) % order.length];
  }

  function cells(rows, test) {
    const match = typeof test === "function" ? test : (cell) => cell === test;
    const found = [];
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (match(row[x])) found.push([x, y]);
    });
    return found;
  }

  function isNeighbor(a, b) {
    return Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1 && (a[0] !== b[0] || a[1] !== b[1]);
  }

  // The rows drawn in the other kind: MARK -> SAFE writes the numbers of the
  // dangers and hides them; SAFE -> MARK shows the numbers as "." (no danger).
  function convert(rows, kind) {
    if (kind === SAFE) {
      return rows.map((row, y) => Array.from(row, (cell, x) => {
        if (cell === REVEALED) return String(cells(rows, MINE).filter((mine) => isNeighbor(mine, [x, y])).length);
        return cell === MINE ? HIDDEN : cell;
      }).join(""));
    }
    return rows.map((row) => Array.from(row, (cell) => (isDigit(cell) ? REVEALED : cell)).join(""));
  }

  // True when rows use characters of the other kind (to convert).
  function needsConversion(rows, kind) {
    return rows.some((row) => (kind === SAFE ? /[*.]/.test(row) : /[0-8]/.test(row)));
  }

  // PuzzleData.get_number(): the number shown on a cell, -1 on "?" or hidden.
  function numberAt(rows, x, y, kind) {
    const cell = rows[y][x];
    if ((kind ?? MARK) === SAFE) return isDigit(cell) ? Number(cell) : -1;
    if (cell !== REVEALED) return -1;
    return cells(rows, MINE).filter((mine) => isNeighbor(mine, [x, y])).length;
  }

  // PuzzleData.get_numbers(): [[x, y], number] of the cells showing a number.
  function getNumbers(rows, kind) {
    const numbers = [];
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const number = numberAt(rows, x, y, kind);
        if (number >= 0) numbers.push([[x, y], number]);
      }
    });
    return numbers;
  }

  function getHidden(rows) {
    return cells(rows, (cell) => cell === MINE || cell === HIDDEN);
  }

  // PuzzleSolver.get_near_cells(): the hidden cells next to a number.
  function getNearCells(hidden, numbers) {
    return hidden.filter((cell) => numbers.some(([number]) => isNeighbor(number, cell)));
  }

  // PuzzleSolver.get_layouts(): every layout of the dangers among the hidden
  // cells next to a number that gives each number its value (danger count
  // unknown), up to LAYOUT_CAP; each layout is the list of its dangers.
  function getLayouts(hidden, numbers) {
    const near = getNearCells(hidden, numbers).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const needed = numbers.map(([, number]) => number);
    const open = numbers.map(() => 0);
    const touches = near.map((cell) => {
      const touched = [];
      numbers.forEach(([number], index) => {
        if (isNeighbor(number, cell)) {
          touched.push(index);
          open[index]++;
        }
      });
      return touched;
    });
    if (needed.some((target, index) => target < 0 || target > open[index])) return [];
    const layouts = [];
    const assigned = [];
    function run(position) {
      if (layouts.length >= LAYOUT_CAP) return;
      if (position === near.length) {
        layouts.push(near.filter((cell, index) => assigned[index] === 1));
        return;
      }
      for (const mine of [1, 0]) {
        let fits = true;
        for (const index of touches[position]) {
          open[index]--;
          needed[index] -= mine;
          if (needed[index] < 0 || needed[index] > open[index]) fits = false;
        }
        assigned[position] = mine;
        if (fits) run(position + 1);
        for (const index of touches[position]) {
          open[index]++;
          needed[index] += mine;
        }
      }
    }
    run(0);
    return layouts;
  }

  function sameCell(a, b) {
    return a[0] === b[0] && a[1] === b[1];
  }

  // PuzzleSolver.get_safe_cells(): the cells next to a number free of danger in
  // every layout (none when no layout fits).
  function getSafeCells(rows, kind) {
    const hidden = getHidden(rows);
    const numbers = getNumbers(rows, kind);
    const layouts = getLayouts(hidden, numbers);
    if (layouts.length === 0) return [];
    return getNearCells(hidden, numbers)
      .filter((cell) => layouts.every((layout) => !layout.some((mine) => sameCell(mine, cell))));
  }

  // PuzzleData.get_errors(), in French for the editor; empty when playable.
  function getErrors(rows, kind) {
    kind = kind ?? MARK;
    if (rows.length === 0) return ["Aucune ligne."];
    const width = rows[0].length;
    const errors = [];
    if (width === 0) errors.push("Ligne vide.");
    if (width > MAX_SIZE || rows.length > MAX_SIZE) errors.push(`Plus grand que ${MAX_SIZE} × ${MAX_SIZE}.`);
    rows.forEach((row, y) => {
      if (row.length !== width) errors.push(`Ligne ${y + 1} : ${row.length} cases au lieu de ${width}.`);
      if (!ALLOWED[kind].test(row)) errors.push(`Ligne ${y + 1} : caractère inconnu.`);
    });
    if (errors.length) return errors;
    const hidden = getHidden(rows);
    const numbers = getNumbers(rows, kind);
    if (hidden.length === 0) errors.push("Aucune case cachée.");
    if (numbers.length === 0) errors.push("Aucun chiffre affiché.");
    if (errors.length) return errors;
    const layouts = getLayouts(hidden, numbers);
    if (kind === MARK) {
      const mines = cells(rows, MINE);
      const near = getNearCells(hidden, numbers);
      const far = mines.find((mine) => !near.some((cell) => sameCell(cell, mine)));
      if (mines.length === 0) errors.push("Aucun danger.");
      else if (far) errors.push(`Danger en ${far[0] + 1}, ${far[1] + 1} loin de tout chiffre : introuvable.`);
      else if (layouts.length !== 1) errors.push("Plusieurs dispositions des dangers : le joueur devrait deviner.");
      return errors;
    }
    if (layouts.length === 0) return ["Aucune disposition des dangers ne donne ces chiffres."];
    const safe = getSafeCells(rows, kind);
    if (safe.length === 0) errors.push("Aucune case cachée n'est sûre à coup sûr.");
    else if (safe.length === hidden.length) errors.push("Toutes les cases cachées sont sûres : rien à chercher.");
    return errors;
  }

  window.PuzzleGrid = {
    MINE, HIDDEN, REVEALED, QUESTION, MARK, SAFE, MAX_SIZE, toRows, makeRows, kindOf, resize, setCell, nextCell,
    convert, needsConversion, numberAt, getNumbers, getNearCells, getLayouts, getSafeCells, getErrors,
  };

  // --- Field type ---

  const CMS = window.CMS;
  if (!CMS || typeof CMS.registerWidget !== "function" || !CMS.React) return;
  const React = CMS.React;
  const h = React.createElement;

  const CELL_STYLE = {
    width: "44px", height: "44px", margin: 0, padding: 0, border: "1px solid #555",
    borderRadius: "4px", font: "bold 20px/1 monospace", cursor: "pointer",
  };
  const SHOWN = { background: "#e8e4d8", color: "#222" };
  const LOOKS = {
    [HIDDEN]: { background: "#4a5568", color: "#fff" },
    [MINE]: { background: "#b83232", color: "#fff" },
    [QUESTION]: { background: "#e8e4d8", color: "#6b5d3e" },
  };
  const SAFE_LOOK = { background: "#2f6b3a", color: "#fff", border: "3px solid #7bd88f" };
  const NAMES = { [REVEALED]: "révélée", [HIDDEN]: "cachée", [MINE]: "danger", [QUESTION]: "« ? »" };
  const TITLES = {
    [MARK]: "Clic : révélée → cachée → danger → « ? » (clic droit : l'inverse)",
    [SAFE]: "Clic : cachée → 1 … 8 → 0 → « ? » (clic droit : l'inverse)",
  };
  const NUMBER_COLORS = ["", "#1f4fd1", "#1a7f2a", "#c62828", "#4a148c", "#7f1d1d", "#00838f", "#222", "#555"];

  function cellLabel(rows, x, y, kind, isSafe) {
    const cell = rows[y][x];
    if (cell === MINE) return "✸";
    if (cell === QUESTION) return "?";
    if (cell === HIDDEN) return isSafe ? "✓" : "";
    const number = numberAt(rows, x, y, kind);
    return number > 0 ? String(number) : "";
  }

  function Grid({ rows, kind, onCell, readOnly }) {
    const safe = kind === SAFE ? getSafeCells(rows, kind) : [];
    return h("div", { style: { display: "inline-grid", gap: "3px", gridTemplateColumns: `repeat(${rows[0]?.length ?? 0}, 44px)` } },
      rows.flatMap((row, y) => Array.from(row, (cell, x) => {
        const isSafe = safe.some((c) => c[0] === x && c[1] === y);
        const look = isSafe ? SAFE_LOOK : LOOKS[cell] ?? SHOWN;
        const number = numberAt(rows, x, y, kind);
        const name = isDigit(cell) ? `chiffre ${cell}` : NAMES[cell] ?? cell;
        return h("button", {
          key: `${x},${y}`,
          type: "button",
          disabled: readOnly,
          "aria-label": `Case ${x + 1}, ${y + 1} : ${name}${isSafe ? ", sûre" : ""}`,
          title: TITLES[kind],
          onClick: onCell ? () => onCell(x, y, 1) : undefined,
          onContextMenu: onCell ? (event) => { event.preventDefault(); onCell(x, y, -1); } : undefined,
          style: { ...CELL_STYLE, ...look, color: number > 0 && !isSafe ? NUMBER_COLORS[number] : look.color, cursor: readOnly ? "default" : "pointer" },
        }, cellLabel(rows, x, y, kind, isSafe));
      })));
  }

  function SizeInput({ label, value, onChange, id, readOnly }) {
    return h("label", { style: { marginRight: "12px" } }, `${label} `,
      h("input", {
        id, type: "number", min: 1, max: MAX_SIZE, step: 1, value, disabled: readOnly,
        style: { width: "4em" },
        onChange: (event) => {
          // Ignore an empty or partial input: resizing would drop cells.
          const size = parseInt(event.target.value, 10);
          if (size >= 1 && size <= MAX_SIZE) onChange(size);
        },
      }));
  }

  function Status({ rows, kind }) {
    const errors = getErrors(rows, kind);
    const ok = errors.length === 0;
    let text;
    if (kind === MARK) {
      const mines = cells(rows, MINE).length;
      text = `Marquer les dangers · ${mines} danger${mines > 1 ? "s" : ""} · `
        + (ok ? "Une seule disposition ✓" : errors.join(" "));
    } else {
      const safe = getSafeCells(rows, kind).length;
      const layouts = getLayouts(getHidden(rows), getNumbers(rows, kind)).length;
      text = `Case sûre · ${layouts} disposition${layouts > 1 ? "s" : ""} · ${safe} case${safe > 1 ? "s" : ""} sûre${safe > 1 ? "s" : ""} (✓) · `
        + (ok ? "Jouable ✓" : errors.join(" "));
    }
    return h("div", { role: "status", style: { marginTop: "8px", color: ok ? "#1a7f2a" : "#b83232" } }, text);
  }

  function Control(props) {
    const { value, onChange, forID, entry } = props;
    const readOnly = !!props.readonly;
    const rows = toRows(value);
    const kind = kindOf(entry, rows);
    const empty = rows.length === 0;
    const convertNeeded = !empty && needsConversion(rows, kind);
    React.useEffect(() => {
      if (readOnly) return;
      if (empty) onChange(makeRows(DEFAULT_SIZE, DEFAULT_SIZE, FILL[kind]));
      // The "kind" field changed: the grid follows it.
      else if (convertNeeded) onChange(convert(rows, kind));
    }, [empty, convertNeeded, kind]);
    if (empty) return h("div", null, "…");
    const width = rows[0].length;
    const height = rows.length;
    return h("div", { style: { padding: "4px 0" } },
      h("div", { style: { marginBottom: "8px" } },
        h(SizeInput, { label: "Largeur", value: width, id: forID, readOnly, onChange: (w) => onChange(resize(rows, w, height, kind)) }),
        h(SizeInput, { label: "Hauteur", value: height, readOnly, onChange: (hh) => onChange(resize(rows, width, hh, kind)) })),
      h(Grid, { rows, kind, readOnly, onCell: (x, y, step) => onChange(setCell(rows, x, y, nextCell(kind, rows[y][x], step))) }),
      h(Status, { rows, kind }));
  }

  function Preview({ value, entry }) {
    const rows = toRows(value);
    if (rows.length === 0) return null;
    const kind = kindOf(entry, rows);
    return h("div", null, h(Grid, { rows, kind, readOnly: true }), h(Status, { rows, kind }));
  }

  CMS.registerWidget("puzzle-grid", Control, Preview);
})();
