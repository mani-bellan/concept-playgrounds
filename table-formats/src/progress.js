// Progress shared by every view: warm-up, incidents, chapter checks, labs, badges.
// Stored in localStorage only; nothing is sent anywhere.
import { incidents } from "./data.js";
import { chapters, QUIZ_COUNT } from "./chapters.js";
import { labs } from "./labs-data.js";

const KEY = "table-xray-v1";
const fresh = () => ({ warmup: false, guide: false, incidents: {}, quiz: {}, labs: [], badges: [] });

export const LAB_POINTS = 3;
export const MAX_SCORE = incidents.length * 3 + QUIZ_COUNT + labs.length * LAB_POINTS;

const icon = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export const BADGES = [
  { id: "warmup", name: "First Commit", desc: "Finish the warm-up.", icon: icon('<path d="M4 4h10l6 6v10H4z"/><path d="M14 4v6h6M8 15l2.5 2.5L16 12"/>') },
  { id: "reader", name: "Commit Reader", desc: "Solve a Name that commit puzzle.", icon: icon('<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 6 6M8 10.5h5M10.5 8v5"/>') },
  { id: "oncall", name: "On Call", desc: "Close your first incident.", icon: icon('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>') },
  { id: "delta", name: "Log Reader", desc: "Close all three Delta incidents (02, 03, 04).", icon: icon('<path d="M5 4h11l3 3v13H5z"/><path d="M8 9h8M8 13h8M8 17h5"/>') },
  { id: "iceberg", name: "Tree Climber", desc: "Close both Iceberg incidents (05 and 06).", icon: icon('<circle cx="12" cy="4.5" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="18" cy="12" r="2"/><circle cx="6" cy="19.5" r="2"/><circle cx="12" cy="19.5" r="2"/><path d="M11 6l-4 4.5M13 6l4 4.5M6 14v3.5M7.2 13.6l3.8 4.4"/>') },
  { id: "mor", name: "Merge Master", desc: "Close both merge-on-read incidents (07 and 08).", icon: icon('<path d="M6 3v6a6 6 0 0 0 6 6h0a6 6 0 0 1 6 6M18 3v6"/><path d="M15 6l3-3 3 3"/>') },
  { id: "chief", name: "Lakehouse Lead", desc: "Close all eight incidents.", icon: icon('<path d="M3 20h18M5 20V10l7-5 7 5v10"/><path d="M9 20v-6h6v6"/>') },
  { id: "clean", name: "Clean Run", desc: "Close all eight incidents with a right first call and no hints.", icon: icon('<path d="M6 3h12l3 6-9 12L3 9z"/><path d="M3 9h18"/>') },
  { id: "decided", name: "Decided", desc: "Answer every question in the format guide.", icon: icon('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>') },
  { id: "tycoon", name: "Lake Tycoon", desc: "Finish a Lake tycoon week with all three stars.", icon: icon('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>') },
  { id: "hands", name: "Hands On", desc: "Unlock your first lab with a real table.", icon: icon('<rect x="3" y="4" width="18" height="14" rx="2"/><path d="m7 9 3 2.5L7 14M12 14h5M8 21h8"/>') },
  { id: "engineer", name: "Table Engineer", desc: "Unlock all five labs.", icon: icon('<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>') },
  { id: "graduate", name: "Graduate", desc: "Complete all five chapters.", icon: icon('<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5M22 9v6"/>') },
];

function load() {
  try {
    return { ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) };
  } catch {
    return fresh();
  }
}

export const progress = typeof localStorage === "undefined" ? fresh() : load();
const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);

function save() {
  localStorage.setItem(KEY, JSON.stringify(progress));
  listeners.forEach((fn) => fn());
}

// Points for one incident: 3 for a right first call, 1 for a wrong one, minus 1 per hint, at least 1.
export const incidentPoints = (rightFirst, hints) => Math.max(1, (rightFirst ? 3 : 1) - hints);

export const score = () =>
  Object.values(progress.incidents).reduce((n, c) => n + c.points, 0) +
  Object.values(progress.quiz).reduce((a, b) => a + b, 0) +
  progress.labs.length * LAB_POINTS;
export const closedCount = () => Object.keys(progress.incidents).length;

// A chapter is done when its warm-up or incidents and its check are done. Labs are extra credit.
export function chapterDone(i) {
  const ch = chapters[i];
  return (!ch.warmup || progress.warmup) && ch.incidents.every((id) => id in progress.incidents) && ch.quiz.every((_, q) => `${i}-${q}` in progress.quiz);
}
export const chaptersDone = () => chapters.filter((_, i) => chapterDone(i)).length;

export function closeIncident(id, rightFirst, hints) {
  if (id in progress.incidents) return;
  progress.incidents[id] = { points: incidentPoints(rightFirst, hints), clean: rightFirst && hints === 0 };
  save();
  const has = (...ids) => ids.every((x) => x in progress.incidents);
  award("oncall");
  if (has("02", "03", "04")) award("delta");
  if (has("05", "06")) award("iceberg");
  if (has("07", "08")) award("mor");
  if (closedCount() === incidents.length) {
    award("chief");
    if (Object.values(progress.incidents).every((c) => c.clean)) award("clean");
  }
  checkGraduate();
}

export function answerQuiz(chapter, q, right) {
  const k = `${chapter}-${q}`;
  if (k in progress.quiz) return;
  progress.quiz[k] = right ? 1 : 0;
  save();
  checkGraduate();
}

export function finishWarmup() {
  if (progress.warmup) return;
  progress.warmup = true;
  save();
  award("warmup");
  checkGraduate();
}

export function finishGuide() {
  if (progress.guide) return;
  progress.guide = true;
  save();
  award("decided");
}

// Returns the lab the code unlocks, or null.
export function unlockLab(code) {
  const lab = labs.find((l) => l.code === code.trim().toUpperCase());
  if (!lab) return null;
  if (!progress.labs.includes(lab.id)) {
    progress.labs.push(lab.id);
    save();
    toast("Lab complete", `Lab ${lab.id}: ${lab.title} · +${LAB_POINTS}`);
    award("hands");
    if (progress.labs.length === labs.length) award("engineer");
  }
  return lab;
}

function checkGraduate() {
  if (chaptersDone() === chapters.length) award("graduate");
}

export function award(id) {
  if (progress.badges.includes(id)) return;
  progress.badges.push(id);
  save();
  const b = BADGES.find((b) => b.id === id);
  toast("Badge unlocked", b.name, b.icon);
}

export function resetProgress() {
  Object.assign(progress, fresh());
  save();
}

export function toast(title, body, iconSvg = "") {
  if (typeof document === "undefined") return;
  let box = document.querySelector("#toasts");
  if (!box) {
    box = document.createElement("div");
    box.id = "toasts";
    box.setAttribute("aria-live", "polite");
    document.body.append(box);
  }
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `${iconSvg ? `<span class="toast-icon">${iconSvg}</span>` : ""}<div><div class="toast-title">${title}</div><div class="toast-body">${body}</div></div>`;
  box.append(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => el.classList.add("out"), 3600);
  setTimeout(() => el.remove(), 4000);
}
