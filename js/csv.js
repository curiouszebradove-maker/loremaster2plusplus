export function parseCSV(text) {
  const rows = [];
  let row = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ",") { row.push(cur); cur = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && next === "\n") i++;
        row.push(cur);
        if (row.some((c) => c.trim() !== "")) rows.push(row);
        row = [];
        cur = "";
      } else cur += ch;
    }
  }
  if (cur.length || row.length) {
    row.push(cur);
    if (row.some((c) => c.trim() !== "")) rows.push(row);
  }
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = (r[idx] ?? "").trim(); });
    return obj;
  });
}

export function toCSV(headers, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(esc).join(",")];
  for (const r of rows) lines.push(headers.map((h) => esc(r[h])).join(","));
  return lines.join("\n");
}

export function downloadCSV(filename, headers, rows) {
  const blob = new Blob([toCSV(headers, rows)], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Lets Chromium users choose a folder and filename via File System Access API.
 * Falls back cleanly to standard Downloads if unsupported.
 */
export async function exportCSVWithPicker(filename, headers, rows) {
  const csvContent = toCSV(headers, rows);
  if ("showSaveFilePicker" in window) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{
          description: "CSV file",
          accept: { "text/csv": [".csv"] }
        }]
      });
      const writable = await handle.createWritable();
      await writable.write(csvContent);
      await writable.close();
      return { ok: true, mode: "picker", name: handle.name || filename };
    } catch (err) {
      if (err && err.name === "AbortError") {
        return { ok: false, mode: "cancelled" };
      }
    }
  }
  downloadCSV(filename, headers, rows);
  return { ok: true, mode: "fallback", name: filename };
}

export const SCHEMAS = {
  lore: ["date", "category", "topic", "location", "task", "startTime", "duration", "focus", "weightage"],
  plan: ["week_start", "topic", "target_hours", "available_hours"],
  projects: ["project_id", "name", "category", "target_total_hours", "status", "created_week", "archived_week"],
  hidden: ["kind", "value"]
};

export function loreFingerprint(r) {
  return [
    (r.date || "").trim(),
    (r.category || "Academic").trim().toLowerCase(),
    (r.topic || "").trim().toLowerCase(),
    (r.location || "").trim().toLowerCase(),
    (r.task || "").trim().toLowerCase(),
    (r.startTime || "").trim(),
    Number(r.duration || 0).toFixed(2),
    Number(r.focus ?? 0).toFixed(2),
    Number(r.weightage ?? 1).toFixed(3)
  ].join("|");
}

export function loreSlotKey(r) {
  return [
    (r.date || "").trim(),
    (r.startTime || "").trim(),
    (r.topic || "").trim().toLowerCase(),
    (r.task || "").trim().toLowerCase()
  ].join("|");
}

export function mergeLoreRows(existing, incoming, strategy = "keep_both") {
  const exactSet = new Set(existing.map(loreFingerprint));
  const slotMap = new Map(existing.map((r, idx) => [loreSlotKey(r), idx]));
  const out = [...existing];
  let added = 0, skipped = 0, conflicts = 0;

  for (const raw of incoming) {
    const row = {
      date: raw.date || "",
      category: raw.category || "Academic",
      topic: (raw.topic || "").trim(),
      location: (raw.location || "").trim(),
      task: raw.task || "",
      startTime: raw.startTime || "",
      duration: Number(raw.duration || 0),
      focus: Number(raw.focus ?? 3),
      weightage: Number(raw.weightage ?? 1)
    };
    const fp = loreFingerprint(row);
    if (exactSet.has(fp)) { skipped++; continue; }

    const slot = loreSlotKey(row);
    if (slotMap.has(slot)) {
      conflicts++;
      const idx = slotMap.get(slot);
      if (strategy === "use_imported") {
        out[idx] = row;
        exactSet.add(fp);
      } else if (strategy === "keep_both") {
        out.push(row);
        exactSet.add(fp);
        added++;
      }
      continue;
    }

    out.push(row);
    exactSet.add(fp);
    slotMap.set(slot, out.length - 1);
    added++;
  }
  return { rows: out, added, skipped, conflicts };
}

export function mergeByKey(existing, incoming, keyFn) {
  const map = new Map(existing.map((r) => [keyFn(r), r]));
  let added = 0, updated = 0;
  for (const r of incoming) {
    const k = keyFn(r);
    if (!k) continue;
    if (map.has(k)) updated++;
    else added++;
    map.set(k, { ...map.get(k), ...r });
  }
  return { rows: Array.from(map.values()), added, updated };
}
