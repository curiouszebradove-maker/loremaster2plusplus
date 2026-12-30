const MONASH = "#006DAE";
const PALETTE = ["#006DAE", "#0d9488", "#d97706", "#7c3aed", "#db2777", "#4f46e5", "#65a30d"];

function prepCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(300, rect.width || 720);
  const h = Number(canvas.dataset.height || 300);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

export function drawStackedBar(canvas, rows, useWeighted) {
  const { ctx, w, h } = prepCanvas(canvas);
  const pad = { t: 36, r: 18, b: 44, l: 48 };
  const periods = [...new Set(rows.map((r) => r.period))].sort();
  const topics = [...new Set(rows.map((r) => r.topic || "Unspecified"))];

  ctx.fillStyle = "#1f2937";
  ctx.font = "600 13px system-ui";
  ctx.fillText(useWeighted ? "Weighted hours studied" : "Hours studied", pad.l, 20);

  if (!periods.length) {
    ctx.fillStyle = "#6b7280";
    ctx.fillText("No sessions logged for selected window.", pad.l, h / 2);
    return;
  }

  const totals = periods.map((p) =>
    rows.filter((r) => r.period === p).reduce((s, r) => s + (useWeighted ? r.weightHours : r.rawHours), 0)
  );
  const maxY = Math.max(...totals, 1) * 1.12;
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;
  const barW = Math.max(8, (plotW / periods.length) * 0.72);

  periods.forEach((p, i) => {
    const xCenter = pad.l + ((i + 0.5) * plotW) / periods.length;
    const d = new Date(`${p}T00:00:00`);
    const day = d.getDay();
    if (periods.length <= 62 && (day === 0 || day === 6)) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.045)";
      ctx.fillRect(xCenter - barW * 0.65, pad.t, barW * 1.3, plotH);
    }

    let yCursor = pad.t + plotH;
    topics.forEach((tp, ti) => {
      const val = rows
        .filter((r) => r.period === p && (r.topic || "Unspecified") === tp)
        .reduce((s, r) => s + (useWeighted ? r.weightHours : r.rawHours), 0);
      if (val <= 0) return;
      const bh = (val / maxY) * plotH;
      yCursor -= bh;
      ctx.fillStyle = PALETTE[ti % PALETTE.length];
      ctx.fillRect(xCenter - barW / 2, yCursor, barW, bh);
    });

    ctx.fillStyle = "#4b5563";
    ctx.font = "11px system-ui";
    ctx.fillText(p.slice(5), xCenter - 16, h - 16);
  });
}

export function drawLineTrend(canvas, rows) {
  const { ctx, w, h } = prepCanvas(canvas);
  const pad = { t: 36, r: 18, b: 40, l: 48 };
  const periods = [...new Set(rows.map((r) => r.period))].sort();
  ctx.font = "600 13px system-ui";
  ctx.fillStyle = "#1f2937";
  ctx.fillText("Raw vs. Weighted Hours Trend", pad.l, 20);
  if (!periods.length) return;

  const rawPts = periods.map((p) => rows.filter((r) => r.period === p).reduce((s, r) => s + r.rawHours, 0));
  const wtdPts = periods.map((p) => rows.filter((r) => r.period === p).reduce((s, r) => s + r.weightHours, 0));
  const maxY = Math.max(...rawPts, ...wtdPts, 1) * 1.15;

  const drawSeries = (pts, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    pts.forEach((v, i) => {
      const x = pad.l + (i * (w - pad.l - pad.r)) / Math.max(1, pts.length - 1);
      const y = pad.t + (h - pad.t - pad.b) * (1 - v / maxY);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  };

  drawSeries(rawPts, MONASH);
  drawSeries(wtdPts, "#0d9488");
}

export function drawBarByGroup(canvas, rows, groupKey, useWeighted, title) {
  const { ctx, w, h } = prepCanvas(canvas);
  const pad = { t: 36, r: 18, b: 56, l: 48 };
  const map = new Map();
  rows.forEach((r) => {
    const k = (r[groupKey] || "").trim();
    if (!k) return;
    map.set(k, (map.get(k) || 0) + (useWeighted ? r.weightHours : r.rawHours));
  });
  const entries = [...map.entries()].sort((a, b) => b[1] - a[1]);

  ctx.font = "600 13px system-ui";
  ctx.fillStyle = "#1f2937";
  ctx.fillText(title, pad.l, 20);
  if (!entries.length) return;

  const maxY = Math.max(...entries.map((e) => e[1]), 1) * 1.18;
  const barW = Math.min(64, ((w - pad.l - pad.r) / entries.length) * 0.7);

  entries.forEach(([label, val], i) => {
    const x = pad.l + ((i + 0.5) * (w - pad.l - pad.r)) / entries.length;
    const bh = (val / maxY) * (h - pad.t - pad.b);
    const y = h - pad.b - bh;
    ctx.fillStyle = PALETTE[i % PALETTE.length];
    ctx.fillRect(x - barW / 2, y, barW, bh);
    ctx.fillStyle = "#1f2937";
    ctx.font = "11px system-ui";
    ctx.fillText(`${val.toFixed(1)}h`, x - 14, y - 5);
    ctx.fillText(label.slice(0, 12), x - 24, h - 18);
  });
}

export function drawWeeklyPlanChart(canvas, items) {
  const { ctx, w, h } = prepCanvas(canvas);
  const pad = { t: 26, r: 120, b: 28, l: 130 };
  ctx.font = "600 13px system-ui";
  ctx.fillStyle = "#1f2937";
  ctx.fillText("Planned vs. Actual (raw hours)", 12, 18);
  if (!items.length) return;

  const maxH = Math.max(...items.map((d) => Math.max(d.target, d.actual)), 1) * 1.15;
  const rowH = Math.max(26, (h - pad.t - pad.b) / items.length);

  items.forEach((d, i) => {
    const y = pad.t + i * rowH;
    ctx.fillStyle = "#1f2937";
    ctx.font = "12px system-ui";
    ctx.fillText(d.topic.slice(0, 18), 10, y + 16);

    const targetW = (d.target / maxH) * (w - pad.l - pad.r);
    const actualW = (d.actual / maxH) * (w - pad.l - pad.r);

    if (d.target > 0) {
      ctx.fillStyle = "#e5e7eb";
      ctx.fillRect(pad.l, y + 3, targetW, 18);
    }
    ctx.fillStyle = d.target === 0 ? "#6c757d" : d.actual >= d.target ? "#198754" : d.actual > 0 ? MONASH : "#dc3545";
    ctx.fillRect(pad.l, y + 6, actualW, 12);

    ctx.fillStyle = "#374151";
    ctx.font = "11px system-ui";
    ctx.fillText(`${d.actual.toFixed(1)} / ${d.target.toFixed(1)}h`, pad.l + Math.max(targetW, actualW) + 8, y + 16);
  });
}