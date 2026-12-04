// The home page's daily puzzle, "Name that commit", plus unlimited practice rounds.
// The daily game and its streak are kept in localStorage; practice rounds aren't.
import { dailyRound, dayNumber, rounds, makeRound, grade, shareText, OPS, MODES, MAX_GUESSES } from "./puzzle.js";
import { FORMATS } from "./formats.js";
import { award, toast } from "./progress.js";
import { esc, seg } from "./ui.js";
import { mid } from "./playground.js";

const KEY = "tx-puzzle";
const SHORT = { delta: "Delta", iceberg: "Iceberg", hudi: "Hudi" };
const OP_NAME = Object.fromEntries(OPS);
const MODE_NAME = Object.fromEntries(MODES);
// The beginner key: which folder belongs to which format.
const KEY_ROWS = [
  ["delta", "_delta_log/", "Delta Lake: numbered JSON commits, plus deletion_vector_….bin files"],
  ["iceberg", "metadata/ and data/", "Apache Iceberg: metadata.json, snap-….avro manifest lists, and manifests"],
  ["hudi", ".hoodie/", "Apache Hudi: timeline instants, and data files named by file group"],
];
const CLUES = ["Files it left on disk", "Rows and columns, before → after", "Numbers in the new metadata", "The operation, as the metadata names it"];

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

export function initDaily(el) {
  const saved = load();
  const today = dayNumber();
  const s = {
    practice: false,
    round: dailyRound(today),
    guesses: saved.day === today ? saved.guesses : [],
    key: saved.day === today && !!saved.key,
    keyOpen: saved.day === today && !!saved.key,
    pick: { format: null, op: null, mode: null },
    stats: saved.stats ?? { played: 0, won: 0, streak: 0, best: 0, lastWin: 0 },
  };
  const grades = () => s.guesses.map((g) => grade(g, s.round));
  const over = () => grades().at(-1)?.win || s.guesses.length >= MAX_GUESSES;
  const save = () => s.practice || localStorage.setItem(KEY, JSON.stringify({ day: today, guesses: s.guesses, key: s.key, stats: s.stats }));

  function practice() {
    const list = rounds();
    const cur = [s.round.format, s.round.mode, s.round.op].join();
    let next;
    do next = list[Math.floor(Math.random() * list.length)];
    while (next.join() === cur);
    s.practice = true;
    s.round = makeRound(...next);
    s.guesses = [];
    s.key = s.keyOpen = false;
    s.pick = { format: null, op: null, mode: null };
  }
  function daily() {
    s.practice = false;
    s.round = dailyRound(today);
    const d = load();
    s.guesses = d.day === today ? d.guesses : [];
    s.key = s.keyOpen = d.day === today && !!d.key;
  }

  function folderKey() {
    if (!s.keyOpen) return `<button class="link-btn pz-key-btn" data-act="key">New to this? What do these folders mean?</button>`;
    return `<div class="pz-folders"><p class="small-label">Folder key${over() ? "" : " · the format no longer counts this round"}</p>${KEY_ROWS.map(([f, dir, what]) => `<p><span class="fmt-dot" style="--fc:var(--f-${f})"></span><code class="num">${dir}</code> ${what}</p>`).join("")}<p class="hint-text small">Still stuck? <a href="#course/1">The course</a> shows each layout in a few minutes.</p></div>`;
  }

  const files = (list, deleted) =>
    list.length
      ? list.map((f) => `<div class="ft-file fresh${deleted ? " deleted" : ""}${f.tag === "·" ? " house" : ""}"><span class="ft-tag ${f.cls}">${f.tag}</span><span class="ft-name num" title="${esc(f.path)}">${esc(mid(f.path, 58))}</span></div>`).join("")
      : '<p class="hint-text small">none</p>';

  function clue(i) {
    const r = s.round;
    const open = i <= s.guesses.length || over();
    const head = `<p class="small-label"><b class="clue-n">${i + 1}</b>${CLUES[i]}</p>`;
    if (!open) return `<div class="clue locked">${head}<p class="hint-text small">Unlocks after guess ${i}.</p></div>`;
    let body;
    if (i === 0) body = `<p class="pz-sub">Written</p>${files(r.written)}${r.deleted.length ? `<p class="pz-sub">Deleted from disk</p>${files(r.deleted, true)}` : ""}`;
    if (i === 1) body = `<p class="pz-big num">Rows ${r.rows[0]} → ${r.rows[1]} · columns ${r.cols[0]} → ${r.cols[1]}</p>`;
    if (i === 2) body = `<table class="vt pz-metrics"><tbody>${r.metrics.map(([k, v]) => `<tr><th>${esc(k)}</th><td class="num">${esc(v)}</td></tr>`).join("")}</tbody></table>`;
    if (i === 3) body = `<pre class="code">${esc(r.opField)}</pre>`;
    return `<div class="clue">${head}${body}</div>`;
  }

  function row(i) {
    const g = s.guesses[i];
    if (!g) return `<div class="pz-row empty"><span class="tile"></span><span class="tile"></span><span class="tile"></span></div>`;
    const gr = grade(g, s.round);
    const tile = (k, label, d) => `<span class="tile ${gr[k]}" style="--d:${d}ms" title="${gr[k] === "close" ? "Same family of operation, not this one" : gr[k] === "hit" ? "Right" : "Wrong"}">${label}</span>`;
    return `<div class="pz-row">${tile("format", SHORT[g.format], 0)}${tile("op", OP_NAME[g.op], 90)}${tile("mode", MODE_NAME[g.mode], 180)}</div>`;
  }

  function picker() {
    const b = (k, v, label) => `<button class="opt small${s.pick[k] === v ? " picked" : ""}" data-k="${k}" data-v="${v}" aria-pressed="${s.pick[k] === v}">${label}</button>`;
    const ready = s.pick.format && s.pick.op && s.pick.mode;
    return `<div class="pz-pick">
      <p class="small-label">Format</p><div class="options">${FORMATS.map((f) => b("format", f, SHORT[f])).join("")}</div>
      <p class="small-label">Operation</p><div class="options">${OPS.map(([v, l]) => b("op", v, l)).join("")}</div>
      <p class="small-label">Write mode</p><div class="options">${MODES.map(([v, l]) => b("mode", v, l)).join("")}</div>
      <button class="btn" data-act="guess"${ready ? "" : " disabled"}>Guess ${s.guesses.length + 1} of ${MAX_GUESSES}</button>
    </div>`;
  }

  function result() {
    const r = s.round;
    const won = grades().at(-1)?.win;
    const modeText = r.modeMatters ? MODE_NAME[r.mode] : "either write mode (both write the same files)";
    return `<div class="pz-result">
      <div class="verdict">${won ? `<span class="stamp slam">SOLVED IN ${s.guesses.length}</span>` : '<span class="stamp miss slam">NOT THIS TIME</span>'}</div>
      <p class="pz-answer"><span class="fmt-dot" style="--fc:var(--f-${r.format})"></span><b>${SHORT[r.format]}</b> · <b>${OP_NAME[r.op]}</b> · ${modeText}</p>
      <p class="hint-text">${r.note}</p>
      ${s.key ? '<p class="hint-text small">You opened the folder key, so your result shows 🔑 instead of the format tile.</p>' : ""}
      <div class="cta">
        <button class="btn" data-act="share">Copy my result</button>
        <button class="btn ghost" data-act="practice">${s.practice ? "Another practice round" : "Practice round"}</button>
        <a class="btn ghost" href="#sandbox">Try it in the playground</a>
      </div>
      ${s.practice ? "" : `<p class="small-label pad">Streak <b class="num">${s.stats.streak}</b> · best <b class="num">${s.stats.best}</b> · solved <b class="num">${s.stats.won}</b> of <b class="num">${s.stats.played}</b></p>`}
    </div>`;
  }

  function paint() {
    el.innerHTML = `
      <div class="pz-top">
        ${seg("pzmode", [["daily", `Today · #${today}`], ["practice", "Practice"]], s.practice ? "practice" : "daily")}
        <span class="hint-text small">${s.practice ? "Unlimited rounds. Nothing is saved." : "A new commit every day at midnight."}</span>
      </div>
      <div class="pz">
        <div class="pz-clues">${folderKey()}${CLUES.map((_, i) => clue(i)).join("")}</div>
        <div class="pz-board">
          <div class="pz-rows" aria-live="polite">${Array.from({ length: MAX_GUESSES }, (_, i) => row(i)).join("")}</div>
          <p class="hint-text small pz-key"><span class="tile hit mini"></span>right <span class="tile close mini"></span>right family of operation <span class="tile miss mini"></span>wrong</p>
          ${over() ? result() : picker()}
        </div>
      </div>`;
  }

  el.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.seg === "pzmode") b.dataset.v === "practice" ? practice() : daily();
    else if (b.dataset.k) s.pick[b.dataset.k] = b.dataset.v;
    else if (b.dataset.act === "key") {
      s.keyOpen = true;
      if (!over()) s.key = true;
      save();
    }
    else if (b.dataset.act === "guess") {
      s.guesses.push({ ...s.pick });
      const g = grade(s.pick, s.round);
      if (g.win) award("reader");
      if (over() && !s.practice) {
        const st = s.stats;
        st.played++;
        if (g.win) {
          st.won++;
          st.streak = st.lastWin === today - 1 ? st.streak + 1 : 1;
          st.best = Math.max(st.best, st.streak);
          st.lastWin = today;
        } else st.streak = 0;
      }
      save();
    } else if (b.dataset.act === "practice") practice();
    else if (b.dataset.act === "share") {
      const text = `${shareText(s.practice ? "(practice)" : `#${today}`, grades(), s.key)}\n${location.href.split("#")[0]}`;
      try {
        await navigator.clipboard.writeText(text);
        toast("Copied", "Paste it anywhere.");
      } catch {
        toast("Couldn't copy", esc(text).replace(/\n/g, "<br>"));
      }
      return;
    } else return;
    paint();
  });
  paint();
}

// The home page's card for today's puzzle.
export function teaser() {
  const n = dayNumber();
  const d = load();
  const g = d.day === n ? d.guesses.map((x) => grade(x, dailyRound(n))) : [];
  const status = g.at(-1)?.win ? `Solved in ${g.length} ✓` : g.length >= MAX_GUESSES ? "Played today" : g.length ? "In progress" : "Play";
  return `<span class="small-label">Daily puzzle #${n}</span><strong>Name that commit</strong><span class="teaser-text">Can you tell which format wrote a set of files, and what it did? Best once you've done chapters 2–4; a folder key helps beginners.</span><span class="pill">${status}</span>`;
}
