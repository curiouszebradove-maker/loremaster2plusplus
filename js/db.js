const STORAGE_KEYS = {
  lore: "lm2_lore_csv_rows",
  plan: "lm2_plan_rows",
  projects: "lm2_projects_rows",
  hidden: "lm2_hidden_rows",
  banner: "lm2_custom_banner_png",
  triageImages: "lm2_triage_images_v3",
  unsynced: "lm2_unsynced_count",
  lastExport: "lm2_last_export_iso"
};

function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key, val) {
  localStorage.setItem(key, JSON.stringify(val));
}

export const Store = {
  getLore: () => readStore(STORAGE_KEYS.lore, []),
  setLore: (rows) => writeStore(STORAGE_KEYS.lore, rows),

  getPlan: () => readStore(STORAGE_KEYS.plan, []),
  setPlan: (rows) => writeStore(STORAGE_KEYS.plan, rows),

  getProjects: () => readStore(STORAGE_KEYS.projects, []),
  setProjects: (rows) => writeStore(STORAGE_KEYS.projects, rows),

  getHidden: () => readStore(STORAGE_KEYS.hidden, []),
  setHidden: (rows) => writeStore(STORAGE_KEYS.hidden, rows),

  getBanner: () => localStorage.getItem(STORAGE_KEYS.banner) || "",
  setBanner: (dataUrl) => {
    if (dataUrl) localStorage.setItem(STORAGE_KEYS.banner, dataUrl);
    else localStorage.removeItem(STORAGE_KEYS.banner);
  },

  getTriageImages: () => readStore(STORAGE_KEYS.triageImages, {}),
  setTriageImage: (key, dataUrl) => {
    const cur = Store.getTriageImages();
    if (dataUrl) cur[key] = dataUrl;
    else delete cur[key];
    writeStore(STORAGE_KEYS.triageImages, cur);
  },

  getUnsyncedCount: () => Number(localStorage.getItem(STORAGE_KEYS.unsynced) || "0"),
  setUnsyncedCount: (n) => localStorage.setItem(STORAGE_KEYS.unsynced, String(Math.max(0, n))),
  bumpUnsynced: (delta = 1) => Store.setUnsyncedCount(Store.getUnsyncedCount() + delta),

  getLastExport: () => localStorage.getItem(STORAGE_KEYS.lastExport) || "",
  markExported: () => {
    localStorage.setItem(STORAGE_KEYS.lastExport, new Date().toISOString());
    Store.setUnsyncedCount(0);
  }
};
