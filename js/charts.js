const MONASH = "#006DAE";
const PALETTE = [
  "#006DAE", "#0d9488", "#d97706", "#7c3aed", "#db2777",
  "#4f46e5", "#65a30d", "#0284c7", "#ea580c", "#475569"
];

let barSegments = [];
let tooltipEl = null;

function getTooltip() {
  if (!tooltipEl) {
    tooltipEl = document.getElementById("chart-tooltip");
    if (!tooltipEl) {
      tooltipEl = document.createElement("div");
      tooltipEl.id = "chart-tooltip";
      tooltipEl.className = "chart-tooltip";
      document.body.appendChild(tooltipEl);
    }
  }
  return tooltipEl;
}

function prepCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(320, rect.width || 720);
  const h = Number(canvas.dataset.height || 300);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function niceStep(maxVal, targetTicks = 5) {
  if (maxVal <= 0) return 1;
  const rough = maxVal / targetTicks;
  const pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
  const frac = rough / pow10;
  if (frac <= 1) return 1 * pow10;
  if (frac <= 2) return 2 * pow10;
  if (frac <= 5) return 5 * pow10;
  return 10 * pow10;
}

function drawYAxis(ctx, pad, plotW, plotH, maxY, unit = "h") {
  const step = niceStep(maxY, 5);
  const top = Math.ceil(maxY / step) * step || 1;
  ctx.strokeStyle = "#e5e7eb";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#6b7280";
  ctx.font = "11px system-ui";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  for (let v = 0; v <= top + 1e-9; v += step) {
    const y = pad.t + plotH * (1 - v / top);
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(pad.l + plotW, y);
    ctx.stroke();
    ctx.fillText(`${v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)}${unit}`, pad.l - 8, y);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  return top;
}

function drawLegend(ctx, items, startX, y, maxW) {
  let x = startX;
  let curY = y;
  ctx.font = "11px system-ui";
  for (const item of items) {
    const label = item.label.length > 20 ? item.label.slice(0, 19) + "…" : item.label;
    const width = 14 + ctx.measureText(label).width + 14;
    if (x + width > startX + maxW && x > startX) {
      x = startX;
      curY += 18;
    }
    ctx.fillStyle = item.color;
    ctx.fillRect(x, curY - 9, 10, 10);
    ctx.fillStyle = "#374151";
    ctx.fillText(label, x + 14, curY);
    x += width;
  }
}

export function drawStackedBar(canvas, rows, useWeighted) {
  const { ctx, w, h } = prepCanvas(canvas);
  const topics = [...new Set(rows.map((r) => (r.topic || "Unspecified").trim()))];
  const legendRows = Math.max(1, Math.ceil(topics.length / 6));
  const pad = { t: 42 + (legendRows - 1) * 18, r: 20, b: 48, l: 56 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;

  barSegments = [];

  ctx.fillStyle = "#111827";
  ctx.font = "700 13px system-ui";
  ctx.fillText(useWeighted ? "Weighted hours studied (hover bars for stats)" : "Hours studied (hover bars for stats)", pad.l, 18);

  const legendItems = topics.map((t, i) => ({ label: t, color: PALETTE[i % PALETTE.length] }));
  if (legendItems.length) drawLegend(ctx, legendItems, pad.l, 34, plotW);

  const periods = [...new Set(rows.map((r) => r.period))].sort();
  if (!periods.length) {
    ctx.fillStyle = "#6b7280";
    ctx.font = "13px system-ui";
    ctx.fillText("No sessions logged for selected window.", pad.l, pad.t + plotH / 2);
    return;
  }

  const periodTotals = periods.map((p) => {
    const pRows = rows.filter((r) => r.period === p);
    return {
      total: pRows.reduce((s, r) => s + (useWeighted ? r.weightHours : r.rawHours), 0),
      rawTotal: pRows.reduce((s, r) => s + r.rawHours, 0),
      weightTotal: pRows.reduce((s, r) => s + r.weightHours, 0),
      count: pRows.length
    };
  });

  const maxRaw = Math.max(...periodTotals.map((t) => t.total), 1) * 1.1;
  const axisTop = drawYAxis(ctx, pad, plotW, plotH, maxRaw, "h");

  const slotW = plotW / periods.length;
  const barW = Math.max(8, Math.min(54, slotW * 0.72));

  periods.forEach((p, i) => {
    const xCenter = pad.l + (i + 0.5) * slotW;
    const d = new Date(`${p}T00:00:00`);
    const day = d.getDay();
    if (periods.length <= 62 && (day === 0 || day === 6)) {
      ctx.fillStyle = "rgba(0, 109, 174, 0.045)";
      ctx.fillRect(xCenter - slotW * 0.48, pad.t, slotW * 0.96, plotH);
    }

    const pt = periodTotals[i];
    let yCursor = pad.t + plotH;

    topics.forEach((tp, ti) => {
      const sliceRows = rows.filter((r) => r.period === p && (r.topic || "Unspecified").trim() === tp);
      const val = sliceRows.reduce((s, r) => s + (useWeighted ? r.weightHours : r.rawHours), 0);
      if (val <= 0) return;
      const rawVal = sliceRows.reduce((s, r) => s + r.rawHours, 0);
      const wtVal = sliceRows.reduce((s, r) => s + r.weightHours, 0);
      const bh = (val / axisTop) * plotH;
      yCursor -= bh;
      const color = PALETTE[ti % PALETTE.length];
      ctx.fillStyle = color;
      ctx.fillRect(xCenter - barW / 2, yCursor, barW, bh);

      barSegments.push({
        x: xCenter - barW / 2,
        y: yCursor,
        w: barW,
        h: Math.max(bh, 4),
        period: p,
        topic: tp,
        color,
        metricVal: val,
        rawVal,
        wtVal,
        sessions: sliceRows.length,
        barTotal: pt.total,
        barSessions: pt.count,
        useWeighted
      });
    });

    // X-axis tick label (thin out if crowded)
    const labelEvery = Math.ceil(periods.length / 14);
    if (i % labelEvery === 0 || i === periods.length - 1) {
      ctx.fillStyle = "#4b5563";
      ctx.font = "11px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(p.slice(5), xCenter, h - 18);
      ctx.textAlign = "left";
    }
  });

  if (!canvas.dataset.hoverBound) {
    canvas.dataset.hoverBound = "1";
    canvas.addEventListener("mousemove", (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const hit = barSegments.find((s) => mx >= s.x && mx <= s.x + s.w && my >= s.y && my <= s.y + s.h);
      const tt = getTooltip();
      if (!hit) {
        tt.style.display = "none";
        return;
      }
      const pct = hit.barTotal > 0 ? ((hit.metricVal / hit.barTotal) * 100).toFixed(1) : "0.0";
      tt.innerHTML = `
        <div class="tt-title">${hit.period} · ${hit.topic}</div>
        <div class="tt-row"><span>${hit.useWeighted ? "Weighted" : "Raw"} slice:</span><strong>${hit.metricVal.toFixed(2)}h (${pct}%)</strong></div>
        <div class="tt-row"><span>Raw / Weighted:</span><span>${hit.rawVal.toFixed(2)}h / ${hit.wtVal.toFixed(2)}h</span></div>
        <div class="tt-row"><span>Sessions in slice:</span><span>${hit.sessions}</span></div>
        <div class="tt-row"><span>Bar total:</span><span>${hit.barTotal.toFixed(2)}h (${hit.barSessions} sessions)</span></div>
      `;
      tt.style.display = "block";
      tt.style.left = `${Math.min(window.innerWidth - 270, e.clientX + 14)}px`;
      tt.style.top = `${Math.max(10, e.clientY - 12)}px`;
    });
    canvas.addEventListener("mouseleave", () => {
      getTooltip().style.display = "none";
    });
  }
}

export function drawLineTrend(canvas, rows) {
  const { ctx, w, h } = prepCanvas(canvas);
  const pad = { t: 44, r: 20, b: 44, l: 56 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;

  ctx.font = "700 13px system-ui";
  ctx.fillStyle = "#111827";
  ctx.fillText("Raw vs. Weighted Hours Trend", pad.l, 18);
  drawLegend(ctx, [
    { label: "Raw Hours", color: MONASH },
    { label: "Weighted Hours", color: "#0d9488" }
  ], pad.l, 34, plotW);

  const periods = [...new Set(rows.map((r) => r.period))].sort();
  if (!periods.length) {
    ctx.fillStyle = "#6b7280";
    ctx.font = "13px system-ui";
    ctx.fillText("No sessions logged for selected window.", pad.l, pad.t + plotH / 2);
    return;
  }

  const rawPts = periods.map((p) => rows.filter((r) => r.period === p).reduce((s, r) => s + r.rawHours, 0));
  const wtdPts = periods.map((p) => rows.filter((r) => r.period === p).reduce((s, r) => s + r.weightHours, 0));
  const maxY = Math.max(...rawPts, ...wtdPts, 1) * 1.15;
  const axisTop = drawYAxis(ctx, pad, plotW, plotH, maxY, "h");

  const drawSeries = (pts, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    pts.forEach((v, i) => {
      const x = pad.l + (i * plotW) / Math.max(1, pts.length - 1);
      const y = pad.t + plotH * (1 - v / axisTop);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();

    pts.forEach((v, i) => {
      const x = pad.l + (i * plotW) / Math.max(1, pts.length - 1);
      const y = pad.t + plotH * (1 - v / axisTop);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });
  };

  drawSeries(rawPts, MONASH);
  drawSeries(wtdPts, "#0d9488");

  const labelEvery = Math.ceil(periods.length / 10);
  ctx.fillStyle = "#4b5563";
  ctx.font = "11px system-ui";
  ctx.textAlign = "center";
  periods.forEach((p, i) => {
    if (i % labelEvery === 0 || i === periods.length - 1) {
      const x = pad.l + (i * plotW) / Math.max(1, periods.length - 1);
      ctx.fillText(p.slice(5), x, h - 16);
    }
  });
  ctx.textAlign = "left";
}

export function drawBarByGroup(canvas, rows, groupKey, useWeighted, title) {
  const { ctx, w, h } = prepCanvas(canvas);
  const map = new Map();
  rows.forEach((r) => {
    const k = (r[groupKey] || "").trim();
    if (!k) return;
    map.set(k, (map.get(k) || 0) + (useWeighted ? r.weightHours : r.rawHours));
  });
  const entries = [...map.entries()].sort((a, b) => b[1] - a[1]);
  const legendRows = Math.max(1, Math.ceil(entries.length / 6));
  const pad = { t: 44 + (legendRows - 1) * 18, r: 20, b: 56, l: 56 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;

  ctx.font = "700 13px system-ui";
  ctx.fillStyle = "#111827";
  ctx.fillText(title, pad.l, 18);

  if (!entries.length) {
    ctx.fillStyle = "#6b7280";
    ctx.font = "13px system-ui";
    ctx.fillText("No data logged for selected window.", pad.l, pad.t + plotH / 2);
    return;
  }

  drawLegend(ctx, entries.map(([label], i) => ({ label, color: PALETTE[i % PALETTE.length] })), pad.l, 34, plotW);

  const maxY = Math.max(...entries.map((e) => e[1]), 1) * 1.18;
  const axisTop = drawYAxis(ctx, pad, plotW, plotH, maxY, "h");
  const slotW = plotW / entries.length;
  const barW = Math.min(64, slotW * 0.68);

  entries.forEach(([label, val], i) => {
    const x = pad.l + (i + 0.5) * slotW;
    const bh = (val / axisTop) * plotH;
    const y = pad.t + plotH - bh;
    ctx.fillStyle = PALETTE[i % PALETTE.length];
    ctx.fillRect(x - barW / 2, y, barW, bh);

    ctx.fillStyle = "#1f2937";
    ctx.font = "11px system-ui";
    ctx.textAlign = "center";
    ctx.fillText(`${val.toFixed(1)}h`, x, y - 5);
    ctx.fillStyle = "#4b5563";
    ctx.fillText(label.length > 13 ? label.slice(0, 12) + "…" : label, x, h - 18);
    ctx.textAlign = "left";
  });
}

export function drawWeeklyPlanChart(canvas, items) {
  const { ctx, w, h } = prepCanvas(canvas);
  const pad = { t: 46, r: 96, b: 36, l: 138 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;

  ctx.font = "700 13px system-ui";
  ctx.fillStyle = "#111827";
  ctx.fillText("Planned vs. Actual (raw hours)", 12, 18);
  drawLegend(ctx, [
    { label: "Not started", color: "#dc3545" },
    { label: "In progress", color: MONASH },
    { label: "Done", color: "#198754" },
    { label: "Unplanned", color: "#6c757d" }
  ], 12, 34, w - 24);

  if (!items.length) {
    ctx.fillStyle = "#6b7280";
    ctx.font = "13px system-ui";
    ctx.fillText("No planned or logged topics for this week.", pad.l, pad.t + plotH / 2);
    return;
  }

  const maxH = Math.max(...items.map((d) => Math.max(d.target, d.actual)), 1) * 1.15;
  const step = niceStep(maxH, 5);
  const axisMax = Math.ceil(maxH / step) * step || 1;

  // Vertical numeric X-axis gridlines
  ctx.strokeStyle = "#e5e7eb";
  ctx.fillStyle = "#6b7280";
  ctx.font = "11px system-ui";
  ctx.textAlign = "center";
  for (let v = 0; v <= axisMax + 1e-9; v += step) {
    const x = pad.l + (v / axisMax) * plotW;
    ctx.beginPath();
    ctx.moveTo(x, pad.t);
    ctx.lineTo(x, pad.t + plotH);
    ctx.stroke();
    ctx.fillText(`${v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)}h`, x, h - 12);
  }
  ctx.textAlign = "left";

  const rowH = Math.max(26, plotH / items.length);
  items.forEach((d, i) => {
    const y = pad.t + i * rowH;
    ctx.fillStyle = "#1f2937";
    ctx.font = "12px system-ui";
    ctx.fillText(d.topic.length > 18 ? d.topic.slice(0, 17) + "…" : d.topic, 10, y + 16);

    const targetW = (d.target / axisMax) * plotW;
    const actualW = (d.actual / axisMax) * plotW;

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
