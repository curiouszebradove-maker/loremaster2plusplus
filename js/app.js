import { Store } from "./db.js";
import { parseCSV, downloadCSV, exportCSVWithPicker, SCHEMAS, mergeLoreRows, mergeByKey } from "./csv.js";
import { drawStackedBar, drawLineTrend, drawBarByGroup, drawWeeklyPlanChart } from "./charts.js";

const TRIAGE_MULTIPLIERS = {
  green: 0.9,
  yellow: 1.0,
  red: 1.15,
  black: 0.5
};

const TRIAGE_COLORS = {
  green: "#198754",
  yellow: "#eab308",
  red: "#dc3545",
  black: "#111827"
};

const DEFAULT_BANNER_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="170"><rect width="600" height="170" fill="#006DAE"/><text x="30" y="95" fill="#fff" font-family="system-ui,sans-serif" font-size="34" font-weight="700">LOREMASTER II++</text><text x="32" y="132" fill="#d9eef9" font-family="system-ui,sans-serif" font-size="16">Monash Blue PWA Edition</text></svg>`
)}`;

let swInterval = null;
let swElapsed = 0;
let swRunning = false;
let swStartMs = 0;
let planWeek = new Date().toISOString().slice(0, 10);
let draftPlan = { available: 0, rows: [] };
let selectedTriage = "yellow";
let toastTimer = null;

const $ = (id) => document.getElementById(id);

function mondayOf(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return d.toISOString().slice(0, 10);
}

function renderBanner() {
  $("banner-img").src = Store.getBanner() || DEFAULT_BANNER_SVG;
}

function renderReminderPill() {
  const count = Store.getUnsyncedCount();
  const pill = $("backup-reminder");
  pill.classList.toggle("dirty", count > 0);
  pill.classList.toggle("clean", count === 0);
  pill.textContent = count > 0 ? `${count} unsynced · Export` : "Up to date";
}

function updateFocusReadout() {
  $("focus-value").textContent = `${Number($("focus").value).toFixed(1)} / 5`;
}

function setTriage(key) {
  selectedTriage = TRIAGE_MULTIPLIERS[key] !== undefined ? key : "yellow";
  document.querySelectorAll(".triage-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.triage === selectedTriage);
  });
}

function showSavePopup(triageKey) {
  const toast = $("save-toast");
  const media = $("save-toast-media");
  const imgs = Store.getTriageImages();
  const customImg = imgs[triageKey];

  if (customImg) {
    media.innerHTML = `<img src="${customImg}" alt="Saved">`;
  } else {
    media.innerHTML = `<div class="save-toast-badge" style="background:${TRIAGE_COLORS[triageKey] || "#006DAE"}">✓</div>`;
  }

  toast.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3800);
}

function getFilteredLore() {
  const lore = Store.getLore();
  const win = $("window").value;
  const gran = $("granularity").value;
  const acadOnly = $("filter-academic").checked;
  const today = new Date().toISOString().slice(0, 10);
  const mon = mondayOf(today);

  return lore
    .filter((r) => {
      if (acadOnly && (r.category || "Academic") !== "Academic") return false;
      if (win === "This Week") return r.date >= mon;
      if (win === "This Month") return (r.date || "").slice(0, 7) === today.slice(0, 7);
      if (win === "This Year") return (r.date || "").slice(0, 4) === today.slice(0, 4);
      return true;
    })
    .map((r) => {
      const dur = Number(r.duration || 0);
      const rawHours = dur / 60;
      const weightHours = rawHours * Number(r.weightage ?? 1) * (Number(r.focus ?? 0) / 5);
      let period = r.date || today;
      if (gran === "Week") period = mondayOf(period);
      else if (gran === "Month") period = period.slice(0, 7) + "-01";
      return { ...r, rawHours, weightHours, period };
    });
}

function refreshSelectors() {
  const hidden = Store.getHidden();
  const hiddenTopics = new Set(hidden.filter((h) => h.kind === "topic").map((h) => h.value.toLowerCase()));
  const hiddenLocs = new Set(hidden.filter((h) => h.kind === "location").map((h) => h.value.toLowerCase()));

  const topics = [...new Set([
    ...Store.getProjects().filter((p) => p.status === "active").map((p) => p.name),
    ...Store.getPlan().map((p) => p.topic),
    ...Store.getLore().map((r) => r.topic)
  ])].filter((t) => t && !hiddenTopics.has(t.toLowerCase()));

  const locs = [...new Set(Store.getLore().map((r) => r.location))]
    .filter((l) => l && !hiddenLocs.has(l.toLowerCase()));

  const fillList = (id, items) => {
    const dl = $(id);
    dl.innerHTML = items.map((v) => `<option value="${v.replace(/"/g, "&quot;")}"></option>`).join("");
  };
  fillList("topic-list", topics);
  fillList("location-list", locs);
}

function renderAll() {
  renderBanner();
  renderReminderPill();
  updateFocusReadout();
  setTriage(selectedTriage);
  refreshSelectors();

  const prepped = getFilteredLore();
  const useWtdBars = $("use-weighted-bars").checked;
  const showWtdDiag = $("show-weighted-totals").checked;

  drawStackedBar($("bar-canvas"), prepped, useWtdBars);
  drawLineTrend($("line-canvas"), prepped);
  drawBarByGroup($("topic-time-canvas"), prepped, "topic", false, "Total Study Time by Topic");
  $("topic-weighted-canvas").style.display = showWtdDiag ? "block" : "none";
  if (showWtdDiag) drawBarByGroup($("topic-weighted-canvas"), prepped, "topic", true, "Total Weighted Time by Topic");
  drawBarByGroup($("location-time-canvas"), prepped, "location", false, "Total Study Time by Location");

  renderWeeklyPlan();
}

function renderWeeklyPlan() {
  const ws = mondayOf(planWeek);
  $("plan-week").value = planWeek;
  const planRows = Store.getPlan().filter((p) => p.week_start === ws);
  const endObj = new Date(`${ws}T00:00:00`);
  endObj.setDate(endObj.getDate() + 6);
  $("plan-week-label").textContent = `${ws} to ${endObj.toISOString().slice(0, 10)}`;

  const available = planRows.length ? Number(planRows[0].available_hours || 0) : 0;
  const weekEnd = endObj.toISOString().slice(0, 10);
  const acadOnly = $("filter-academic").checked;
  const plannedKeys = new Set(planRows.map((p) => (p.topic || "").trim().toLowerCase()));

  const logs = Store.getLore().filter((r) => {
    if (r.date < ws || r.date > weekEnd) return false;
    if (!acadOnly) return true;
    return (r.category || "Academic") === "Academic" || plannedKeys.has((r.topic || "").trim().toLowerCase());
  });

  const loggedMap = new Map();
  logs.forEach((r) => {
    const k = (r.topic || "").trim().toLowerCase();
    if (!k) return;
    loggedMap.set(k, (loggedMap.get(k) || 0) + Number(r.duration || 0) / 60);
  });

  const map = new Map();
  planRows.forEach((p) => {
    const k = (p.topic || "").trim().toLowerCase();
    if (!k) return;
    map.set(k, { topic: p.topic.trim(), target: Number(p.target_hours || 0), actual: loggedMap.get(k) || 0 });
  });
  loggedMap.forEach((actual, k) => {
    if (!map.has(k)) map.set(k, { topic: k, target: 0, actual });
  });

  const items = [...map.values()];
  const allocated = items.reduce((s, d) => s + d.target, 0);
  const loggedTotal = logs.reduce((s, r) => s + Number(r.duration || 0) / 60, 0);
  const unalloc = available - allocated;

  $("kpi-avail").textContent = `${available.toFixed(1)}h`;
  $("kpi-alloc").textContent = `${allocated.toFixed(1)}h`;
  $("kpi-unalloc").textContent = `${Math.abs(unalloc).toFixed(1)}h`;
  $("kpi-logged").textContent = `${loggedTotal.toFixed(1)}h`;

  drawWeeklyPlanChart($("plan-canvas"), items);
  $("plan-table-body").innerHTML = items.length
    ? items.map((d) => `<tr><td>${d.topic}</td><td>${d.target.toFixed(1)}</td><td>${d.actual.toFixed(1)}</td><td>${Math.max(0, d.target - d.actual).toFixed(1)}</td></tr>`).join("")
    : `<tr><td colspan="4">No planned or logged topics for this week.</td></tr>`;

  const activeProjs = Store.getProjects().filter((p) => p.status === "active");
  const allLogged = new Map();
  Store.getLore().forEach((r) => {
    const k = (r.topic || "").trim().toLowerCase();
    allLogged.set(k, (allLogged.get(k) || 0) + Number(r.duration || 0) / 60);
  });

  $("projects-progress").innerHTML = activeProjs.length
    ? activeProjs.map((p) => {
        const logged = allLogged.get(p.name.trim().toLowerCase()) || 0;
        const target = Number(p.target_total_hours || 0);
        const pct = target > 0 ? Math.min(100, (logged / target) * 100) : 0;
        const done = target > 0 && logged >= target;
        return `<div style="margin-bottom:10px">
          <div class="row-flex" style="justify-content:space-between;font-size:0.88rem"><strong>${p.name}</strong><span>${logged.toFixed(1)} / ${target.toFixed(1)}h</span></div>
          <div class="progress-track"><div class="progress-fill ${done ? "done" : ""}" style="width:${pct}%"></div></div>
        </div>`;
      }).join("")
    : `<p style="color:#6b7280;margin:0">No active projects yet.</p>`;
}

function wireEvents() {
  $("date").value = new Date().toISOString().slice(0, 10);
  $("focus").addEventListener("input", updateFocusReadout);

  document.querySelectorAll(".triage-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTriage(btn.dataset.triage));
  });

  $("save-toast").addEventListener("click", () => $("save-toast").classList.remove("show"));

  // Sync collapsible menu + reminder jump
  $("sync-toggle").addEventListener("click", () => {
    const body = $("sync-body");
    body.classList.toggle("open");
    $("sync-chevron").textContent = body.classList.contains("open") ? "▾" : "▸";
  });
  $("backup-reminder").addEventListener("click", () => {
    $("sync-body").classList.add("open");
    $("sync-chevron").textContent = "▾";
    $("sync-toggle").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  // Custom banner PNG upload & reset
  $("banner-upload").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      Store.setBanner(String(reader.result));
      renderBanner();
    };
    reader.readAsDataURL(file);
  });
  $("banner-reset").addEventListener("click", () => {
    Store.setBanner("");
    $("banner-upload").value = "";
    renderBanner();
  });

  // Custom triage popup images upload & reset
  ["green", "yellow", "red", "black"].forEach((key) => {
    $(`triage-img-${key}`).addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        Store.setTriageImage(key, String(reader.result));
        $("sync-status").textContent = `Updated popup image for ${key}.`;
      };
      reader.readAsDataURL(file);
    });
    $(`triage-reset-${key}`).addEventListener("click", () => {
      Store.setTriageImage(key, "");
      $(`triage-img-${key}`).value = "";
      $("sync-status").textContent = `Reset popup image for ${key}.`;
    });
  });

  // Stopwatch
  const tickSw = () => {
    const total = Math.floor(swElapsed + (swRunning ? (Date.now() - swStartMs) / 1000 : 0));
    const h = String(Math.floor(total / 3600)).padStart(2, "0");
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
    const s = String(total % 60).padStart(2, "0");
    $("sw-display").textContent = `${h}:${m}:${s}`;
  };
  $("sw-start").addEventListener("click", () => {
    if (swRunning) return;
    if (swElapsed === 0) $("startTime").value = new Date().toTimeString().slice(0, 5);
    swStartMs = Date.now();
    swRunning = true;
    swInterval = setInterval(tickSw, 250);
  });
  $("sw-pause").addEventListener("click", () => {
    if (!swRunning) return;
    swElapsed += (Date.now() - swStartMs) / 1000;
    swRunning = false;
    clearInterval(swInterval);
    $("duration").value = (swElapsed / 60).toFixed(1);
    tickSw();
  });
  $("sw-reset").addEventListener("click", () => {
    swRunning = false;
    swElapsed = 0;
    clearInterval(swInterval);
    tickSw();
  });

  // Save Lore
  $("save-lore-btn").addEventListener("click", () => {
    let dur = Number($("duration").value || 0);
    if (swRunning || swElapsed > 0) {
      const totalSecs = swElapsed + (swRunning ? (Date.now() - swStartMs) / 1000 : 0);
      dur = Number((totalSecs / 60).toFixed(1));
      $("duration").value = dur;
      swRunning = false;
      swElapsed = 0;
      clearInterval(swInterval);
      tickSw();
    }
    const row = {
      date: $("date").value,
      category: $("is-academic").checked ? "Academic" : "Non-academic",
      topic: $("topic").value.trim(),
      location: $("location").value.trim(),
      task: $("task").value.trim(),
      startTime: $("startTime").value.trim(),
      duration: dur,
      focus: Number($("focus").value),
      weightage: TRIAGE_MULTIPLIERS[selectedTriage] ?? 1.0
    };
    Store.setLore([...Store.getLore(), row]);
    Store.bumpUnsynced(1);
    renderAll();
    showSavePopup(selectedTriage);
  });

  // Tabs
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(btn.dataset.tab).classList.add("active");
      renderAll();
    });
  });

  // Filters & switches
  ["window", "granularity", "filter-academic", "use-weighted-bars", "show-weighted-totals"].forEach((id) => {
    $(id).addEventListener("change", renderAll);
  });

  // CSV Exports
  $("export-lore").addEventListener("click", async () => {
    const res = await exportCSVWithPicker("testLore.csv", SCHEMAS.lore, Store.getLore());
    if (res.ok) {
      Store.markExported();
      renderReminderPill();
      $("sync-status").textContent = res.mode === "picker"
        ? `Saved ${res.name} to your chosen folder.`
        : `Folder picker unavailable in this browser — downloaded ${res.name} to Downloads.`;
    } else if (res.mode === "cancelled") {
      $("sync-status").textContent = "Export cancelled.";
    }
  });
  $("export-plan").addEventListener("click", () => { downloadCSV("plannedLore.csv", SCHEMAS.plan, Store.getPlan()); Store.markExported(); renderReminderPill(); });
  $("export-projects").addEventListener("click", () => { downloadCSV("projectsLore.csv", SCHEMAS.projects, Store.getProjects()); Store.markExported(); renderReminderPill(); });
  $("export-hidden").addEventListener("click", () => { downloadCSV("hiddenSelectors.csv", SCHEMAS.hidden, Store.getHidden()); Store.markExported(); renderReminderPill(); });

  // CSV Import & Merge
  const bindFile = (inputId, handler) => {
    $(inputId).addEventListener("change", async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const rows = parseCSV(await f.text());
      handler(rows);
      e.target.value = "";
      renderAll();
    });
  };

  bindFile("import-lore", (rows) => Store.setLore(rows));
  bindFile("merge-lore", (rows) => {
    const strategy = $("merge-strategy").value;
    const res = mergeLoreRows(Store.getLore(), rows, strategy);
    Store.setLore(res.rows);
    Store.bumpUnsynced(res.added);
    $("sync-status").textContent = `Merged testLore: +${res.added} added, ${res.skipped} dupes skipped, ${res.conflicts} conflicts (${strategy}).`;
  });
  bindFile("import-plan", (rows) => Store.setPlan(rows));
  bindFile("merge-plan", (rows) => {
    const res = mergeByKey(Store.getPlan(), rows, (r) => `${r.week_start}|${(r.topic || "").toLowerCase()}`);
    Store.setPlan(res.rows);
    $("sync-status").textContent = `Merged plannedLore: +${res.added} added, ${res.updated} updated.`;
  });
  bindFile("import-projects", (rows) => Store.setProjects(rows));
  bindFile("merge-projects", (rows) => {
    const res = mergeByKey(Store.getProjects(), rows, (r) => r.project_id || (r.name || "").toLowerCase());
    Store.setProjects(res.rows);
    $("sync-status").textContent = `Merged projectsLore: +${res.added} added, ${res.updated} updated.`;
  });
  bindFile("import-hidden", (rows) => Store.setHidden(rows));

  // Weekly plan nav & modal
  $("plan-week").addEventListener("change", (e) => { planWeek = e.target.value; renderWeeklyPlan(); });
  $("plan-prev").addEventListener("click", () => { const d = new Date(`${mondayOf(planWeek)}T00:00:00`); d.setDate(d.getDate() - 7); planWeek = d.toISOString().slice(0, 10); renderWeeklyPlan(); });
  $("plan-this").addEventListener("click", () => { planWeek = new Date().toISOString().slice(0, 10); renderWeeklyPlan(); });
  $("plan-next").addEventListener("click", () => { const d = new Date(`${mondayOf(planWeek)}T00:00:00`); d.setDate(d.getDate() + 7); planWeek = d.toISOString().slice(0, 10); renderWeeklyPlan(); });

  const renderDraftRows = () => {
    $("draft-rows").innerHTML = draftPlan.rows.map((r, i) => `
      <div class="row-flex" style="margin-bottom:6px">
        <input class="flex-1 draft-topic" data-i="${i}" value="${(r.topic || "").replace(/"/g, "&quot;")}" placeholder="Topic">
        <input class="draft-hours" data-i="${i}" type="number" step="0.5" min="0" value="${r.target_hours}" style="width:110px">
        <button type="button" class="btn-danger-outline btn-sm draft-del" data-i="${i}">Remove</button>
      </div>`).join("");
    document.querySelectorAll(".draft-topic").forEach((el) => el.addEventListener("input", (e) => { draftPlan.rows[e.target.dataset.i].topic = e.target.value; }));
    document.querySelectorAll(".draft-hours").forEach((el) => el.addEventListener("input", (e) => { draftPlan.rows[e.target.dataset.i].target_hours = Number(e.target.value || 0); }));
    document.querySelectorAll(".draft-del").forEach((el) => el.addEventListener("click", (e) => { draftPlan.rows.splice(Number(e.target.dataset.i), 1); renderDraftRows(); }));
  };

  $("open-plan-modal").addEventListener("click", () => {
    const ws = mondayOf(planWeek);
    const existing = Store.getPlan().filter((p) => p.week_start === ws);
    draftPlan = {
      available: existing.length ? Number(existing[0].available_hours || 0) : 0,
      rows: existing.length ? existing.map((r) => ({ topic: r.topic, target_hours: Number(r.target_hours || 0) })) : [{ topic: "", target_hours: 0 }]
    };
    $("draft-available").value = draftPlan.available;
    renderDraftRows();
    $("plan-modal").showModal();
  });
  $("draft-add").addEventListener("click", () => { draftPlan.rows.push({ topic: "", target_hours: 0 }); renderDraftRows(); });
  $("save-plan-btn").addEventListener("click", () => {
    const ws = mondayOf(planWeek);
    const avail = Number($("draft-available").value || 0);
    const others = Store.getPlan().filter((p) => p.week_start !== ws);
    const cleaned = draftPlan.rows
      .filter((r) => r.topic.trim())
      .map((r) => ({ week_start: ws, topic: r.topic.trim(), target_hours: Number(r.target_hours || 0), available_hours: avail }));
    Store.setPlan([...others, ...cleaned]);
    Store.bumpUnsynced(1);
    $("plan-modal").close();
    renderWeeklyPlan();
  });

  // Projects modal
  const renderProjectsModal = () => {
    const projs = Store.getProjects();
    $("projects-list").innerHTML = projs.map((p, i) => `
      <div class="row-flex" style="margin-bottom:6px">
        <strong class="flex-1">${p.name} (${p.category})</strong>
        <input class="proj-target" data-i="${i}" type="number" step="1" min="0" value="${p.target_total_hours}" style="width:100px">
        <button type="button" class="btn-outline btn-sm proj-toggle" data-i="${i}">${p.status === "active" ? "Archive" : "Restore"}</button>
      </div>`).join("");
    document.querySelectorAll(".proj-toggle").forEach((el) => el.addEventListener("click", (e) => {
      const list = Store.getProjects();
      const row = list[Number(e.target.dataset.i)];
      row.status = row.status === "active" ? "archived" : "active";
      Store.setProjects(list);
      renderProjectsModal();
      renderWeeklyPlan();
    }));
  };
  $("open-projects-modal").addEventListener("click", () => { renderProjectsModal(); $("projects-modal").showModal(); });
  $("add-project-btn").addEventListener("click", () => {
    const name = $("new-proj-name").value.trim();
    if (!name) return;
    const list = Store.getProjects();
    list.push({
      project_id: `proj_${Date.now()}`,
      name,
      category: $("new-proj-cat").value,
      target_total_hours: Number($("new-proj-target").value || 0),
      status: "active",
      created_week: mondayOf(planWeek),
      archived_week: ""
    });
    Store.setProjects(list);
    $("new-proj-name").value = "";
    renderProjectsModal();
    renderWeeklyPlan();
  });
  $("save-projects-btn").addEventListener("click", () => {
    const list = Store.getProjects();
    document.querySelectorAll(".proj-target").forEach((el) => {
      list[Number(el.dataset.i)].target_total_hours = Number(el.value || 0);
    });
    Store.setProjects(list);
    $("projects-modal").close();
    renderWeeklyPlan();
  });


  // Manage Selectors modal (hide/restore topics & locations)
  const renderSelectorsModal = () => {
    const hidden = Store.getHidden();
    const hiddenTopics = hidden.filter((h) => h.kind === "topic");
    const hiddenLocs = hidden.filter((h) => h.kind === "location");
    const hiddenTopicSet = new Set(hiddenTopics.map((h) => (h.value || "").toLowerCase()));
    const hiddenLocSet = new Set(hiddenLocs.map((h) => (h.value || "").toLowerCase()));

    const allTopics = [...new Set([
      ...Store.getProjects().filter((p) => p.status === "active").map((p) => (p.name || "").trim()),
      ...Store.getPlan().map((p) => (p.topic || "").trim()),
      ...Store.getLore().map((r) => (r.topic || "").trim())
    ])].filter(Boolean).sort((a, b) => a.localeCompare(b));

    const allLocs = [...new Set(Store.getLore().map((r) => (r.location || "").trim()))]
      .filter(Boolean).sort((a, b) => a.localeCompare(b));

    const activeTopics = allTopics.filter((t) => !hiddenTopicSet.has(t.toLowerCase()));
    const activeLocs = allLocs.filter((l) => !hiddenLocSet.has(l.toLowerCase()));

    const escAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

    const drawList = (containerId, items, kind, isHidden) => {
      const el = $(containerId);
      if (!items.length) {
        el.innerHTML = `<div class="selector-empty">${isHidden ? "None hidden." : "None available."}</div>`;
        return;
      }
      el.innerHTML = items.map((val) => {
        const safe = escAttr(val);
        return `<div class="selector-item">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${safe}</span>
          <button type="button" class="${isHidden ? "btn-outline" : "btn-danger-outline"} btn-sm sel-act" data-kind="${kind}" data-val="${safe}" data-action="${isHidden ? "restore" : "hide"}">${isHidden ? "Restore" : "Hide"}</button>
        </div>`;
      }).join("");
    };

    drawList("sel-active-topics", activeTopics, "topic", false);
    drawList("sel-hidden-topics", hiddenTopics.map((h) => h.value), "topic", true);
    drawList("sel-active-locs", activeLocs, "location", false);
    drawList("sel-hidden-locs", hiddenLocs.map((h) => h.value), "location", true);

    $("selectors-modal").querySelectorAll(".sel-act").forEach((btn) => {
      btn.addEventListener("click", () => {
        const kind = btn.dataset.kind;
        const val = btn.dataset.val;
        const action = btn.dataset.action;
        const cur = Store.getHidden();
        if (action === "hide") {
          const exists = cur.some((h) => h.kind === kind && (h.value || "").toLowerCase() === val.toLowerCase());
          if (!exists) {
            cur.push({ kind, value: val });
            Store.setHidden(cur);
            Store.bumpUnsynced(1);
          }
        } else {
          const next = cur.filter((h) => !(h.kind === kind && (h.value || "").toLowerCase() === val.toLowerCase()));
          Store.setHidden(next);
          Store.bumpUnsynced(1);
        }
        refreshSelectors();
        renderReminderPill();
        renderSelectorsModal();
      });
    });
  };

  $("open-selectors-modal").addEventListener("click", () => {
    renderSelectorsModal();
    $("selectors-modal").showModal();
  });

  window.addEventListener("resize", () => renderAll());
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

wireEvents();
renderAll();
