// The Sandbox: write flows, the side-by-side playground, "Follow one query", and the copy-on-write vs merge-on-read comparison.
import { createPlayground } from "./playground.js";
import { createQuery } from "./query.js";
import { createCompare } from "./compare.js";
import { createFlows } from "./flows-view.js";

const $ = (sel) => document.querySelector(sel);
let built = false;

export function renderSandbox(section) {
  if (!built) {
    built = true;
    $("#view-sandbox").innerHTML = `
      <div class="page-head">
        <p class="kicker">Sandbox</p>
        <h1 class="h1-sm">One table, three formats. <span class="hi">Open every file.</span></h1>
        <p class="lede">Watch each format insert, update, and delete a row step by step, then run operations on all three at once. Each playground column shows what's on disk, what the operation just wrote, and what it deleted. Click any file to see inside, with notes.</p>
        <nav class="jump"><a href="#sandbox/flows">Write flows</a><a href="#sandbox/playground">Playground</a><a href="#sandbox/query">Follow one query</a><a href="#sandbox/compare">Copy-on-write vs merge-on-read</a></nav>
      </div>
      <section class="scene" id="flows"><div class="scene-head"><span class="tag">Write flows</span><h2>Every write ends in one atomic step that makes it visible</h2></div><div id="fl"></div></section>
      <section class="scene" id="playground"><div class="scene-head"><span class="tag">Playground</span><h2>What each format writes to disk</h2></div><div id="pg"></div></section>
      <section class="scene" id="query"><div class="scene-head"><span class="tag">Follow one query</span><h2>How a reader finds one order</h2></div><div id="qy"></div></section>
      <section class="scene" id="compare"><div class="scene-head"><span class="tag">Copy-on-write vs merge-on-read</span><h2>Who pays for an update: the writer or the reader?</h2></div><div id="cmp"></div></section>`;
    let query;
    const pg = createPlayground($("#pg"), { onAction: () => query?.paint() });
    query = createQuery($("#qy"), pg.tables);
    query.paint();
    createCompare($("#cmp"));
    createFlows($("#fl"));
  }
  if (section) document.getElementById(section)?.scrollIntoView();
}
