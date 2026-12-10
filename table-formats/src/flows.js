// Write flows: the steps each format takes to insert, update, or delete one order, from finding the
// row to the moment readers see the change. The files in each step are the ones the simulator writes.
import { createTable } from "./formats.js";
import { tag } from "./playground.js";

export const FLOW_OPS = {
  insert: { label: "Insert", op: { type: "insert", rows: [{ order_id: "o-1009", customer: "ana", amount: 120, status: "placed", order_date: "2026-12-03" }] }, row: "o-1009" },
  update: { label: "Update", op: { type: "update", id: "o-1002", set: { status: "delivered" } }, row: "o-1002" },
  delete: { label: "Delete", op: { type: "delete", id: "o-1005" }, row: "o-1005" },
};

const short = (p) => p.split("/").pop();

export const flowSteps = (format, mode, opName) => flow(format, mode, opName).steps;

// The table after the write, for opening files, and its steps:
// [{ title, text, reads: [file], writes: [file], commit: bool }], where a file is { path, name, tag, cls }.
export function flow(format, mode, opName) {
  const t = createTable(format, mode);
  return { t, steps: stepsOf(t, format, mode, opName) };
}

function stepsOf(t, format, mode, opName) {
  const { op, row } = FLOW_OPS[opName];
  const file = (p) => {
    if (p === "catalog") return { path: "catalog", name: "catalog → shop.orders", tag: "PTR", cls: "meta" };
    const [tg, cls] = tag(format, t.reg.get(p));
    return { path: p, name: short(p), tag: tg, cls };
  };
  // Before the write: the data file holding the row, and the metadata a writer reads to find it.
  const holder = opName === "insert" ? null : t.scanFiles().find((p) => t.reg.get(p).rows?.some((r) => r.order_id === row));
  const before = format === "iceberg" ? { pointer: t.pointer, list: t.snap().manifestList, manifests: [...t.snap().manifests] } : null;
  const beforeLog = [...t.disk.keys()].filter((p) => ["commit"].includes(t.reg.get(p).kind));
  const beforeTimeline = [...t.disk.keys()].filter((p) => t.reg.get(p).kind === "instant");
  const r = t.apply(op);
  const w = (...kinds) => r.written.filter((p) => kinds.includes(t.reg.get(p).kind)).map(file);
  const cow = mode === "cow";
  const part = holder ? t.reg.get(holder).part : "2026-12-03";

  if (format === "delta") {
    const v = t.log.length - 1;
    return [
      opName !== "insert" && {
        title: "Find the row",
        text: `Read _delta_log/ (the latest checkpoint, then newer commits) to list the live files. Each add action has min and max stats, so only the file whose order_id range covers ${row} is opened.`,
        reads: [...beforeLog, holder].map(file),
      },
      {
        title: { insert: "Write the new rows", update: cow ? "Rewrite the file" : "Mark the old row, add the new one", delete: cow ? "Rewrite the file without the row" : "Mark the row deleted" }[opName],
        text: {
          insert: `A new Parquet file in order_date=${part}/. No existing file is touched.`,
          update: cow ? `Copy every row of that file into a new Parquet file, with ${row} changed. The old file stays on disk for time travel.` : `A deletion vector marks ${row}'s position in the old file as deleted, and the updated row goes into a small new Parquet file.`,
          delete: cow ? `Copy every other row of that file into a new Parquet file. The old file stays on disk for time travel.` : `A deletion vector, a small bitmap of row positions to skip. The Parquet file itself is untouched.`,
        }[opName],
        writes: w("dv", "data"),
      },
      {
        title: `Commit version ${v}`,
        text: `Write _delta_log/${String(v).padStart(20, "0")}.json with the ${opName === "insert" ? "add" : "remove and add"} actions. The file is created only if no file with that number exists, so exactly one writer wins version ${v}; a writer that loses retries as version ${v + 1}. Readers that list the log now see the change.`,
        writes: w("commit", "crc"),
        commit: true,
      },
    ].filter(Boolean);
  }

  if (format === "iceberg") {
    return [
      opName !== "insert" && {
        title: "Walk the metadata tree",
        text: `Catalog, then the current metadata.json, then the snapshot's manifest list, then the manifests whose partition range includes ${part}, then the data file whose order_id bounds cover ${row}.`,
        reads: ["catalog", before.pointer, before.list, ...before.manifests, holder].map(file),
      },
      {
        title: { insert: "Write the new rows", update: cow ? "Rewrite the file" : "Write a delete file and the new row", delete: cow ? "Rewrite the file without the row" : "Write a delete file" }[opName],
        text: {
          insert: `A new Parquet data file under data/order_date=${part}/.`,
          update: cow ? `A new data file with every row of the old one, ${row} changed.` : `A position delete file says "row N of that file is gone", and the updated row goes into a new data file.`,
          delete: cow ? `A new data file with every row of the old one except ${row}.` : `A position delete file lists the file and position of ${row}. The data file is untouched.`,
        }[opName],
        writes: w("deletes", "data"),
      },
      { title: "Write manifests", text: `New manifests list the files this change added${opName === "insert" || !cow ? "" : " and mark the replaced file DELETED"}. Manifests of untouched files are reused as they are.`, writes: w("manifest") },
      { title: "Write the manifest list", text: "snap-….avro lists every manifest of the new snapshot, with each manifest's partition range so readers can skip it.", writes: w("manifestList") },
      { title: "Write a new metadata.json", text: "A full copy of the table metadata with the new snapshot added and current-snapshot-id pointing to it. The old metadata.json is not edited.", writes: w("metadata") },
      {
        title: "Swap the catalog pointer",
        text: "The catalog switches shop.orders from the old metadata.json to the new one in one atomic compare-and-swap. If another writer swapped it first, this writer retries on top of theirs.",
        writes: [file("catalog")],
        commit: true,
      },
    ].filter(Boolean);
  }

  // Hudi
  const instant = r.written.map((p) => t.reg.get(p)).find((f) => f.kind === "instant");
  const action = instant.instant.action;
  return [
    {
      title: opName === "insert" ? "Pick a file group" : "Look up the file group",
      text: opName === "insert" ? `New records go to a file group with room left (small-file handling) or to a new one. ${row} is the first order of ${part}, so it starts a new file group.` : `The index maps the record key ${row} to the file group that holds it, so the change goes back to that same group.`,
      reads: opName === "insert" ? [] : [...beforeTimeline, holder].map(file),
    },
    { title: "Plan the action", text: `Record the plan as ${action}.requested, then mark it .inflight while files are written. A writer that crashes now leaves only these, and the next writer rolls them back.`, writes: w("requested", "inflight") },
    {
      title: { insert: "Write a new file group", update: cow ? "Write a new file slice" : "Append a log file", delete: cow ? "Write a new file slice" : "Append a delete block" }[opName],
      text: {
        insert: `A base file named <fileId>_<writeToken>_<instant>.parquet${w("house").length ? ", plus a marker for the new partition folder" : ""}.`,
        update: cow ? `A new base file for the same file group (same fileId, new instant time) with ${row} changed. The previous slice stays until the cleaner runs.` : `A log file in the same file group holds just the changed record. Readers merge it over the base file.`,
        delete: cow ? `A new base file for the same file group without ${row}. The previous slice stays until the cleaner runs.` : `A log file in the same file group with a delete block naming ${row}. The base file is untouched.`,
      }[opName],
      writes: w("base", "log", "house"),
    },
    {
      title: "Complete the instant",
      text: `Write <instant>_<completion>.${action}. Readers only trust completed instants, so this file is the moment the change becomes visible. The metadata table is updated in the same commit.`,
      writes: w("instant"),
      commit: true,
    },
  ];
}
