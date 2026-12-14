// Shared state: the Story / Real names switch and the rooms visited, both kept in the browser.
import { ORDER } from "./data.js";

const saved = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};

export const state = {
  mode: saved("ll-mode", "story"),
  visited: new Set(saved("ll-visited", [])),
  slip: saved("ll-slip", false),
};

export const real = () => state.mode === "real";
// Pick the story or real half of a [story, real] pair; plain strings pass through.
export const t = (pair) => (Array.isArray(pair) ? pair[real() ? 1 : 0] : pair);

export function setMode(mode) {
  if (mode === "real" && state.mode !== "real") setSlip(true); // engineers want the request
  state.mode = mode;
  localStorage.setItem("ll-mode", JSON.stringify(mode));
}

export function setSlip(open) {
  state.slip = open;
  localStorage.setItem("ll-slip", JSON.stringify(open));
}

export function visit(room) {
  state.visited.add(room);
  localStorage.setItem("ll-visited", JSON.stringify([...state.visited]));
}

export const roomNumber = (id) => ORDER.indexOf(id) + 1;

export const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
