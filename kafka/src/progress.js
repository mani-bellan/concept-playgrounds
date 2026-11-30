// Progress shared by every view: warm-up, incidents, chapter checks, labs, badges.
// Stored in localStorage only; nothing is sent anywhere.
import { incidents } from "./data.js";
import { chapters, QUIZ_COUNT } from "./chapters.js";
import { labs } from "./labs-data.js";

const KEY = "kafka-kitchen-v1";
const fresh = () => ({ warmup: false, incidents: {}, quiz: {}, labs: [], badges: [] });

export const LAB_POINTS = 3;
export const MAX_SCORE = incidents.length * 3 + QUIZ_COUNT + labs.length * LAB_POINTS;

const icon = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export const BADGES = [
  { id: "warmup", name: "First Order", desc: "Finish the warm-up.", icon: icon('<path d="M4 7h16l-1.5 11a2 2 0 0 1-2 1.7h-9a2 2 0 0 1-2-1.7z"/><path d="M9 7a3 3 0 0 1 6 0"/>') },
  { id: "oncall", name: "On Call", desc: "Close your first incident.", icon: icon('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>') },
  { id: "keys", name: "Key Master", desc: "Close both partition incidents (02 and 03).", icon: icon('<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l2 2M15 8l2 2"/>') },
  { id: "lag", name: "Lag Slayer", desc: "Close all three consumer group incidents.", icon: icon('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>') },
  { id: "once", name: "Exactly Once", desc: "Close Charged twice (08).", icon: icon('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h3"/>') },
  { id: "chief", name: "Head Chef", desc: "Close all eight incidents.", icon: icon('<path d="M6 13a4 4 0 1 1 2-7.5 4 4 0 0 1 8 0A4 4 0 1 1 18 13v6H6z"/><path d="M6 16h12"/>') },
  { id: "clean", name: "Clean Shift", desc: "Close all eight incidents with a right first call and no hints.", icon: icon('<path d="M6 3h12l3 6-9 12L3 9z"/><path d="M3 9h18"/>') },
  { id: "hands", name: "Hands On", desc: "Unlock your first lab on real Kafka.", icon: icon('<rect x="3" y="4" width="18" height="14" rx="2"/><path d="m7 9 3 2.5L7 14M12 14h5M8 21h8"/>') },
  { id: "engineer", name: "Kitchen Engineer", desc: "Unlock all five labs.", icon: icon('<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>') },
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
  if (has("02", "03")) award("keys");
  if (has("04", "05", "06")) award("lag");
  if (id === "08") award("once");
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
