(() => {
  const state = {
    summary: null,
    tz: "utc",
    theme: localStorage.getItem("aqw-theme") || "dark",
    hourlyWindow: "30d",
    recentFilter: "all",
    selectedDay: null,
  };

  const els = {
    themeToggle: document.getElementById("theme-toggle"),
    themeLabel: document.getElementById("theme-label"),
    tzUtc: document.getElementById("tz-utc"),
    tzLocal: document.getElementById("tz-local"),
    statusPill: document.getElementById("status-pill"),
    bootstrapBanner: document.getElementById("bootstrap-banner"),
    heatmapTitle: document.getElementById("heatmap-title"),
    heatmapRoot: document.getElementById("heatmap-root"),
    heatmapLegend: document.getElementById("heatmap-legend"),
    dayInspector: document.getElementById("day-inspector"),
    dayInspectorTitle: document.getElementById("day-inspector-title"),
    dayInspectorMeta: document.getElementById("day-inspector-meta"),
    dayInspectorBody: document.getElementById("day-inspector-body"),
    dayInspectorClose: document.getElementById("day-inspector-close"),
    hourly30d: document.getElementById("hourly-30d"),
    hourlyAll: document.getElementById("hourly-all"),
    hourlyChart: document.getElementById("hourly-chart"),
    peakTableBody: document.getElementById("peak-table-body"),
    trendChart: document.getElementById("trend-chart"),
    filterAll: document.getElementById("filter-all"),
    filterTop: document.getElementById("filter-top"),
    filterOff: document.getElementById("filter-off"),
    recentTableBody: document.getElementById("recent-table-body"),
    tooltip: document.getElementById("tooltip"),
  };

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    els.themeLabel.textContent = theme === "dark" ? "Light" : "Dark";
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", theme === "dark" ? "#0d1117" : "#ffffff");
    }
    localStorage.setItem("aqw-theme", theme);
  }

  function updateLocalTzLabel() {
    const offsetMin = -new Date().getTimezoneOffset();
    const sign = offsetMin >= 0 ? "+" : "-";
    const absMin = Math.abs(offsetMin);
    const hh = Math.floor(absMin / 60);
    const mm = absMin % 60;
    const offsetStr = mm > 0 ? `${sign}${hh}:${String(mm).padStart(2, "0")}` : `${sign}${hh}`;
    els.tzLocal.textContent = `Local (UTC${offsetStr})`;
  }

  function fmtDuration(seconds) {
    if (seconds == null || Number.isNaN(seconds)) return "—";
    const s = Math.round(Number(seconds));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const remS = s % 60;
    if (m < 60) return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
    const h = Math.floor(m / 60);
    const remM = m % 60;
    return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
  }

  function fmtTimestamp(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const pad = (n) => String(n).padStart(2, "0");
    if (state.tz === "utc") {
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
    }
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fmtRelative(iso) {
    if (!iso) return "";
    const diffS = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffS < 60) return `${diffS}s ago`;
    if (diffS < 3600) return `${Math.floor(diffS / 60)}m ago`;
    if (diffS < 86400) return `${Math.floor(diffS / 3600)}h ago`;
    return `${Math.floor(diffS / 86400)}d ago`;
  }

  function showTooltip(event, html) {
    els.tooltip.innerHTML = html;
    els.tooltip.classList.remove("hidden");
    const pad = 12;
    const rect = els.tooltip.getBoundingClientRect();
    let left = event.clientX + pad;
    let top = event.clientY + pad;
    if (left + rect.width > window.innerWidth - 8) {
      left = event.clientX - rect.width - pad;
    }
    if (top + rect.height > window.innerHeight - 8) {
      top = event.clientY - rect.height - pad;
    }
    els.tooltip.style.left = `${Math.max(8, left)}px`;
    els.tooltip.style.top = `${Math.max(8, top)}px`;
  }

  function hideTooltip() {
    els.tooltip.classList.add("hidden");
  }

  function getCssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function getDelayColor(seconds) {
    if (seconds == null || Number.isNaN(seconds)) return getCssVar("--sev-0");
    if (seconds < 900) return getCssVar("--sev-1");
    if (seconds < 3600) return getCssVar("--sev-2");
    if (seconds < 14400) return getCssVar("--sev-3");
    if (seconds < 28800) return getCssVar("--sev-4");
    return getCssVar("--sev-5");
  }

  function getCellColor(dayData) {
    if (!dayData || dayData.count === 0) {
      return getCssVar("--sev-0");
    }
    return getDelayColor(dayData.avg_s);
  }

  function renderKpis() {
    const s = state.summary;
    const latest = s.latest;
    const w24 = s.windows["24h"];
    const w30 = s.windows["30d"];

    if (s.total_probes === 0) {
      els.bootstrapBanner.classList.remove("hidden");
      els.statusPill.textContent = "Awaiting first probe";
      els.statusPill.className = "status-pill status-pill--idle";
    } else {
      els.bootstrapBanner.classList.add("hidden");
      const latestDelay = latest.delay_seconds;
      if (latestDelay < 900) {
        els.statusPill.textContent = "Queue Healthy";
        els.statusPill.className = "status-pill status-pill--ok";
      } else if (latestDelay < 3600) {
        els.statusPill.textContent = "Moderate Queue";
        els.statusPill.className = "status-pill status-pill--warn";
      } else {
        els.statusPill.textContent = "Heavy Backlog";
        els.statusPill.className = "status-pill status-pill--bad";
      }
    }

    if (latest) {
      document.getElementById("kpi-latest-val").textContent = fmtDuration(latest.delay_seconds);
      document.getElementById("kpi-latest-sub").textContent =
        `${latest.cron} · ${fmtRelative(latest.created_at)} · runner wait ${fmtDuration(latest.runner_wait_seconds)}`;
    } else {
      document.getElementById("kpi-latest-val").textContent = "—";
      document.getElementById("kpi-latest-sub").textContent = "No runs recorded yet";
    }

    if (w24) {
      document.getElementById("kpi-24h-val").textContent = `${fmtDuration(w24.avg_s)} / ${fmtDuration(w24.median_s)}`;
      document.getElementById("kpi-24h-sub").textContent = `${w24.count} probes in last 24h`;
    } else {
      document.getElementById("kpi-24h-val").textContent = "—";
      document.getElementById("kpi-24h-sub").textContent = "0 probes in last 24h";
    }

    if (w30) {
      document.getElementById("kpi-30d-val").textContent = `${fmtDuration(w30.avg_s)} / ${fmtDuration(w30.p95_s)}`;
      document.getElementById("kpi-30d-sub").textContent = `Max: ${fmtDuration(w30.max_s)} (${w30.count} probes)`;
    } else {
      document.getElementById("kpi-30d-val").textContent = "—";
      document.getElementById("kpi-30d-sub").textContent = "Max: —";
    }

    const withBoth = (s.peak_comparison || []).filter((p) => p.top && p.off && p.top.avg_s > 0);
    if (withBoth.length > 0) {
      const totalPairs = withBoth.reduce((acc, p) => acc + (p.paired_days || p.top.count || 1), 0);
      const topMean =
        withBoth.reduce((acc, p) => acc + p.top.avg_s * (p.paired_days || p.top.count || 1), 0) /
        totalPairs;
      const offMean =
        withBoth.reduce((acc, p) => acc + p.off.avg_s * (p.paired_days || p.off.count || 1), 0) /
        totalPairs;
      const diff = offMean - topMean;
      const pct = ((diff / topMean) * 100).toFixed(1);
      const sign = diff > 0 ? "+" : "";
      document.getElementById("kpi-delta-val").textContent = `${sign}${pct}%`;
      document.getElementById("kpi-delta-sub").textContent =
        `:59 ${fmtDuration(offMean)} vs :00 ${fmtDuration(topMean)} · ${totalPairs} pairs`;
    } else {
      document.getElementById("kpi-delta-val").textContent = "—";
      document.getElementById("kpi-delta-sub").textContent = "Awaiting paired :59 / :00 runs";
    }

    document.getElementById("kpi-cov-val").textContent = `${s.total_probes} probes`;
    document.getElementById("kpi-cov-sub").textContent =
      `${s.tracked_days} days · Updated ${fmtRelative(s.updated_at) || "just now"}`;
  }

  function renderHeatmap() {
    const s = state.summary;
    const dates = Object.keys(s.calendar || {}).sort();
    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    let endUtc = todayUtc;
    let startRaw = new Date(todayUtc.getTime() - 27 * 86400000);
    if (dates.length > 0) {
      startRaw = new Date(`${dates[0]}T00:00:00Z`);
      const latestDataUtc = new Date(`${dates[dates.length - 1]}T00:00:00Z`);
      if (latestDataUtc > endUtc) endUtc = latestDataUtc;
      els.heatmapTitle.textContent = `${s.total_probes} scheduled probes (${dates[0]} → ${dates[dates.length - 1]})`;
    } else {
      els.heatmapTitle.textContent = `${s.total_probes} scheduled probes across ${s.tracked_days} days`;
    }

    const startSunday = new Date(startRaw.getTime() - startRaw.getUTCDay() * 86400000);

    const cell = 11;
    const gap = 3;
    const step = cell + gap;
    const leftPad = 32;
    const topPad = 20;

    const totalDays = Math.floor((endUtc - startSunday) / 86400000) + 1;
    const numWeeks = Math.ceil(totalDays / 7);
    const width = leftPad + numWeeks * step - gap;
    const height = topPad + 7 * step + 4;

    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "heatmap-svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.style.minWidth = `${Math.max(480, width)}px`;

    let lastMonth = -1;
    let lastLabelWeek = -3;
    for (let w = 0; w < numWeeks; w++) {
      const weekDate = new Date(startSunday.getTime() + w * 7 * 86400000);
      const m = weekDate.getUTCMonth();
      if (m !== lastMonth) {
        const nextWeekMonth = new Date(startSunday.getTime() + (w + 2) * 7 * 86400000).getUTCMonth();
        const isTinyLeadingSlice = w === 0 && nextWeekMonth !== m;
        if (!isTinyLeadingSlice && w < numWeeks - 1 && w - lastLabelWeek >= 3) {
          const text = document.createElementNS(svgNS, "text");
          text.setAttribute("x", String(leftPad + w * step));
          text.setAttribute("y", "12");
          text.setAttribute("class", "hm-label");
          text.textContent = months[m];
          svg.appendChild(text);
          lastLabelWeek = w;
        }
        lastMonth = m;
      }
    }

    const dayLabels = [
      { row: 1, label: "Mon" },
      { row: 3, label: "Wed" },
      { row: 5, label: "Fri" },
    ];
    for (const item of dayLabels) {
      const text = document.createElementNS(svgNS, "text");
      text.setAttribute("x", "0");
      text.setAttribute("y", String(topPad + item.row * step + 9));
      text.setAttribute("class", "hm-label");
      text.textContent = item.label;
      svg.appendChild(text);
    }

    for (let i = 0; i < totalDays; i++) {
      const d = new Date(startSunday.getTime() + i * 86400000);
      if (d > endUtc) break;
      const weekIdx = Math.floor(i / 7);
      const rowIdx = d.getUTCDay();
      const isoDate = d.toISOString().slice(0, 10);
      const dayData = (s.calendar || {})[isoDate] || null;

      const rect = document.createElementNS(svgNS, "rect");
      rect.setAttribute("x", String(leftPad + weekIdx * step));
      rect.setAttribute("y", String(topPad + rowIdx * step));
      rect.setAttribute("width", String(cell));
      rect.setAttribute("height", String(cell));
      rect.setAttribute("fill", getCellColor(dayData));
      rect.setAttribute(
        "class",
        `hm-cell${dayData && dayData.count > 0 ? " is-clickable" : ""}${state.selectedDay === isoDate ? " is-selected" : ""}`
      );

      rect.addEventListener("mousemove", (ev) => {
        if (!dayData || dayData.count === 0) {
          showTooltip(ev, `<strong>${isoDate}</strong><br/>No probes recorded`);
        } else {
          showTooltip(
            ev,
            `<strong>${isoDate}</strong> (${dayData.count} probes)<br/>` +
              `Avg: ${fmtDuration(dayData.avg_s)} · Med: ${fmtDuration(dayData.median_s)}<br/>` +
              `Min: ${fmtDuration(dayData.min_s)} · Max: ${fmtDuration(dayData.max_s)}`
          );
        }
      });
      rect.addEventListener("mouseleave", hideTooltip);

      if (dayData && dayData.count > 0) {
        rect.addEventListener("click", () => openDayInspector(isoDate));
      }

      svg.appendChild(rect);
    }

    els.heatmapRoot.innerHTML = "";
    els.heatmapRoot.appendChild(svg);
    if (!state.selectedDay) {
      els.heatmapRoot.scrollLeft = els.heatmapRoot.scrollWidth;
    }

    const swatches = [
      { color: getCssVar("--sev-1"), label: "<15m" },
      { color: getCssVar("--sev-2"), label: "15m–1h" },
      { color: getCssVar("--sev-3"), label: "1h–4h" },
      { color: getCssVar("--sev-4"), label: "4h–8h" },
      { color: getCssVar("--sev-5"), label: ">8h" },
    ];
    els.heatmapLegend.innerHTML =
      `<span class="legend-group"><span class="legend-swatch" style="background:${getCssVar("--sev-0")}" title="No data"></span><span>No data</span></span>` +
      `<span class="legend-sep">·</span>` +
      `<span class="legend-group"><span>&lt;15m</span>` +
      swatches.map((x) => `<span class="legend-swatch" style="background:${x.color}" title="${x.label}"></span>`).join("") +
      `<span>&gt;8h</span></span>`;
  }

  async function openDayInspector(isoDate) {
    state.selectedDay = isoDate;
    renderHeatmap();
    els.dayInspector.classList.remove("hidden");
    els.dayInspectorTitle.textContent = `Probes scheduled for ${isoDate}`;
    els.dayInspectorMeta.textContent = "Loading…";
    els.dayInspectorBody.innerHTML = "";

    const [y, m] = isoDate.split("-");
    try {
      const resp = await fetch(`./data/daily/${y}/${m}/${isoDate}.json`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const doc = await resp.json();
      const probes = doc.probes || [];
      els.dayInspectorMeta.textContent = ` · ${probes.length} runs`;
      els.dayInspectorBody.innerHTML = renderProbeTableHtml(probes);
    } catch (err) {
      els.dayInspectorMeta.textContent = "";
      els.dayInspectorBody.innerHTML = `<p class="muted">Failed to load daily probes (${err.message}).</p>`;
    }
  }

  function renderProbeTableHtml(probes) {
    const repo = state.summary.repo || "PotatoPTT/actions-queue-watch";
    const rows = probes
      .map((p) => {
        const tagClass = p.kind === "off" ? "tag tag--off" : "tag";
        const runCell =
          p.run_id != null
            ? `<a href="https://github.com/${repo}/actions/runs/${p.run_id}" target="_blank" rel="noreferrer">#${p.run_id}</a>`
            : `<span class="tag">historical</span>`;
        return `
          <tr>
            <td><span class="${tagClass}">${p.cron}</span></td>
            <td class="mono">${fmtTimestamp(p.scheduled_at)}</td>
            <td class="mono">${fmtTimestamp(p.created_at)}</td>
            <td class="mono"><span class="delay-pill"><span class="delay-dot" style="background:${getDelayColor(p.delay_seconds)}"></span>${fmtDuration(p.delay_seconds)}</span></td>
            <td class="mono">${fmtDuration(p.runner_wait_seconds)}</td>
            <td>${runCell}</td>
          </tr>
        `;
      })
      .join("");
    return `
      <table class="gh-table">
        <thead>
          <tr>
            <th>Cron</th>
            <th>Scheduled</th>
            <th>Created</th>
            <th>Scheduler Delay</th>
            <th>Runner Wait</th>
            <th>Run</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  function renderHourlyChart() {
    const rawBuckets =
      state.hourlyWindow === "30d" ? state.summary.hourly_30d : state.summary.hourly_all;
    if (!rawBuckets || state.summary.total_probes === 0) {
      els.hourlyChart.innerHTML = `<div class="chart-empty">Hourly distribution will appear after the first scheduled probes run.</div>`;
      return;
    }

    const offsetHours = state.tz === "local" ? Math.round(-new Date().getTimezoneOffset() / 60) : 0;
    const buckets = rawBuckets
      .map((b) => ({
        ...b,
        displayHour: ((b.hour_utc + offsetHours) % 24 + 24) % 24,
      }))
      .sort((a, b) => a.displayHour - b.displayHour);

    const maxVal = Math.max(
      600,
      ...buckets.map((b) => Math.max(b.top ? b.top.avg_s : 0, b.off ? b.off.avg_s : 0))
    );

    const W = 640;
    const H = 220;
    const padL = 56;
    const padR = 12;
    const padT = 14;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const groupW = plotW / 24;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "hourly-svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

    for (let i = 0; i <= 4; i++) {
      const val = (maxVal / 4) * i;
      const y = padT + plotH - (val / maxVal) * plotH;
      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", String(padL));
      line.setAttribute("x2", String(W - padR));
      line.setAttribute("y1", String(y));
      line.setAttribute("y2", String(y));
      line.setAttribute("stroke", getCssVar("--border-muted"));
      line.setAttribute("stroke-width", "1");
      svg.appendChild(line);

      const label = document.createElementNS(svgNS, "text");
      label.setAttribute("x", String(padL - 6));
      label.setAttribute("y", String(y + 4));
      label.setAttribute("text-anchor", "end");
      label.setAttribute("class", "hm-label");
      label.textContent = fmtDuration(val);
      svg.appendChild(label);
    }

    buckets.forEach((b, idx) => {
      const x0 = padL + idx * groupW;
      const hasOff = b.is_peak_slot;
      const barW = hasOff ? Math.max(4, groupW * 0.36) : Math.max(6, groupW * 0.6);

      if (b.top) {
        const h = Math.max(2, (b.top.avg_s / maxVal) * plotH);
        const rect = document.createElementNS(svgNS, "rect");
        rect.setAttribute("x", String(x0 + (hasOff ? groupW * 0.12 : (groupW - barW) / 2)));
        rect.setAttribute("y", String(padT + plotH - h));
        rect.setAttribute("width", String(barW));
        rect.setAttribute("height", String(h));
        rect.setAttribute("rx", "2");
        rect.setAttribute("fill", getCssVar("--accent-green"));
        rect.addEventListener("mousemove", (ev) =>
          showTooltip(
            ev,
            `<strong>${String(b.displayHour).padStart(2, "0")}:00 ${state.tz === "utc" ? "UTC" : "Local"}</strong><br/>` +
              `Avg: ${fmtDuration(b.top.avg_s)} · Med: ${fmtDuration(b.top.median_s)}<br/>` +
              `P95: ${fmtDuration(b.top.p95_s)} · ${b.top.count} runs`
          )
        );
        rect.addEventListener("mouseleave", hideTooltip);
        svg.appendChild(rect);
      }

      if (b.off) {
        const h = Math.max(2, (b.off.avg_s / maxVal) * plotH);
        const offDisplayHour = (b.displayHour + 23) % 24;
        const tzLabel = state.tz === "utc" ? "UTC" : "Local";
        const rect = document.createElementNS(svgNS, "rect");
        rect.setAttribute("x", String(x0 + groupW * 0.52));
        rect.setAttribute("y", String(padT + plotH - h));
        rect.setAttribute("width", String(barW));
        rect.setAttribute("height", String(h));
        rect.setAttribute("rx", "2");
        rect.setAttribute("fill", getCssVar("--accent-blue"));
        rect.addEventListener("mousemove", (ev) =>
          showTooltip(
            ev,
            `<strong>${String(offDisplayHour).padStart(2, "0")}:59 ${tzLabel}</strong> (1m before ${String(b.displayHour).padStart(2, "0")}:00)<br/>` +
              `Avg: ${fmtDuration(b.off.avg_s)} · Med: ${fmtDuration(b.off.median_s)}<br/>` +
              `P95: ${fmtDuration(b.off.p95_s)} · ${b.off.count} runs`
          )
        );
        rect.addEventListener("mouseleave", hideTooltip);
        svg.appendChild(rect);
      }

      if (b.displayHour % 3 === 0) {
        const label = document.createElementNS(svgNS, "text");
        label.setAttribute("x", String(x0 + groupW / 2));
        label.setAttribute("y", String(H - 8));
        label.setAttribute("text-anchor", "middle");
        label.setAttribute("class", "hm-label");
        label.textContent = String(b.displayHour).padStart(2, "0");
        svg.appendChild(label);
      }
    });

    els.hourlyChart.innerHTML = "";
    els.hourlyChart.appendChild(svg);
  }

  function renderPeakTable() {
    const rows = state.summary.peak_comparison || [];
    const offsetHours = state.tz === "local" ? Math.round(-new Date().getTimezoneOffset() / 60) : 0;
    const tzLabel = state.tz === "utc" ? "UTC" : "Local";

    els.peakTableBody.innerHTML = rows
      .map((p) => {
        const displayTop = ((p.hour_utc + offsetHours) % 24 + 24) % 24;
        const displayOff = (displayTop + 23) % 24;
        const hStr = `${String(displayOff).padStart(2, "0")}:59 → ${String(displayTop).padStart(2, "0")}:00 ${tzLabel}`;
        const topStr = p.top ? `${fmtDuration(p.top.avg_s)} (${p.top.count})` : "—";
        const offStr = p.off ? `${fmtDuration(p.off.avg_s)} (${p.off.count})` : "—";
        let deltaStr = "—";
        let deltaCls = "muted";
        if (p.diff_pct != null) {
          const sign = p.diff_pct > 0 ? "+" : "";
          deltaStr = `${sign}${p.diff_pct}%`;
          deltaCls = p.diff_pct < 0 ? "delta-good" : p.diff_pct > 0 ? "delta-bad" : "muted";
        }
        return `
          <tr>
            <td class="mono">${hStr}</td>
            <td class="mono">${topStr}</td>
            <td class="mono">${offStr}</td>
            <td class="mono ${deltaCls}">${deltaStr}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderTrendChart() {
    const points = state.summary.daily_trend || [];
    if (points.length === 0) {
      els.trendChart.innerHTML = `<div class="chart-empty">Daily trend chart will appear once probes are recorded.</div>`;
      return;
    }

    const W = 1100;
    const H = 220;
    const padL = 56;
    const padR = 16;
    const padT = 16;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxVal = Math.max(600, ...points.map((d) => Math.max(d.avg_s, d.p95_s)));

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "trend-svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

    const defs = document.createElementNS(svgNS, "defs");
    const grad = document.createElementNS(svgNS, "linearGradient");
    grad.setAttribute("id", "avg-area-grad");
    grad.setAttribute("x1", "0");
    grad.setAttribute("y1", "0");
    grad.setAttribute("x2", "0");
    grad.setAttribute("y2", "1");
    const stop1 = document.createElementNS(svgNS, "stop");
    stop1.setAttribute("offset", "0%");
    stop1.setAttribute("stop-color", getCssVar("--accent-blue"));
    stop1.setAttribute("stop-opacity", "0.24");
    const stop2 = document.createElementNS(svgNS, "stop");
    stop2.setAttribute("offset", "100%");
    stop2.setAttribute("stop-color", getCssVar("--accent-blue"));
    stop2.setAttribute("stop-opacity", "0.0");
    grad.appendChild(stop1);
    grad.appendChild(stop2);
    defs.appendChild(grad);
    svg.appendChild(defs);

    for (let i = 0; i <= 4; i++) {
      const val = (maxVal / 4) * i;
      const y = padT + plotH - (val / maxVal) * plotH;
      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", String(padL));
      line.setAttribute("x2", String(W - padR));
      line.setAttribute("y1", String(y));
      line.setAttribute("y2", String(y));
      line.setAttribute("stroke", getCssVar("--border-muted"));
      svg.appendChild(line);

      const label = document.createElementNS(svgNS, "text");
      label.setAttribute("x", String(padL - 6));
      label.setAttribute("y", String(y + 4));
      label.setAttribute("text-anchor", "end");
      label.setAttribute("class", "hm-label");
      label.textContent = fmtDuration(val);
      svg.appendChild(label);
    }

    const xAt = (idx) =>
      points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
    const yAt = (val) => padT + plotH - (val / maxVal) * plotH;

    if (points.length > 1) {
      const p95Path = points
        .map((p, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(p.p95_s).toFixed(1)}`)
        .join(" ");
      const avgPath = points
        .map((p, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(p.avg_s).toFixed(1)}`)
        .join(" ");

      const avgAreaPath =
        `${avgPath} L${xAt(points.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} ` +
        `L${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

      const areaEl = document.createElementNS(svgNS, "path");
      areaEl.setAttribute("d", avgAreaPath);
      areaEl.setAttribute("fill", "url(#avg-area-grad)");
      svg.appendChild(areaEl);

      const p95El = document.createElementNS(svgNS, "path");
      p95El.setAttribute("d", p95Path);
      p95El.setAttribute("fill", "none");
      p95El.setAttribute("stroke", getCssVar("--accent-orange"));
      p95El.setAttribute("stroke-width", "1.75");
      svg.appendChild(p95El);

      const avgEl = document.createElementNS(svgNS, "path");
      avgEl.setAttribute("d", avgPath);
      avgEl.setAttribute("fill", "none");
      avgEl.setAttribute("stroke", getCssVar("--accent-blue"));
      avgEl.setAttribute("stroke-width", "2");
      svg.appendChild(avgEl);
    }

    const labelStep = Math.max(1, Math.ceil(points.length / 8));
    points.forEach((p, idx) => {
      const cx = xAt(idx);
      const cyAvg = yAt(p.avg_s);
      const dot = document.createElementNS(svgNS, "circle");
      dot.setAttribute("cx", String(cx));
      dot.setAttribute("cy", String(cyAvg));
      dot.setAttribute("r", "2.5");
      dot.setAttribute("fill", getCssVar("--accent-blue"));
      svg.appendChild(dot);

      const hit = document.createElementNS(svgNS, "circle");
      hit.setAttribute("cx", String(cx));
      hit.setAttribute("cy", String(cyAvg));
      hit.setAttribute("r", "9");
      hit.setAttribute("fill", "transparent");
      hit.addEventListener("mousemove", (ev) =>
        showTooltip(
          ev,
          `<strong>${p.date}</strong> (${p.count} probes)<br/>` +
            `Avg: ${fmtDuration(p.avg_s)} · P95: ${fmtDuration(p.p95_s)} · Max: ${fmtDuration(p.max_s)}`
        )
      );
      hit.addEventListener("mouseleave", hideTooltip);
      svg.appendChild(hit);

      if (idx % labelStep === 0 || idx === points.length - 1) {
        const lbl = document.createElementNS(svgNS, "text");
        lbl.setAttribute("x", String(cx));
        lbl.setAttribute("y", String(H - 8));
        lbl.setAttribute("text-anchor", "middle");
        lbl.setAttribute("class", "hm-label");
        lbl.textContent = p.date.slice(5);
        svg.appendChild(lbl);
      }
    });

    els.trendChart.innerHTML = "";
    els.trendChart.appendChild(svg);
    els.trendChart.scrollLeft = els.trendChart.scrollWidth;
  }

  function renderRecentTable() {
    const all = state.summary.recent || [];
    const filtered =
      state.recentFilter === "all"
        ? all
        : all.filter((p) => p.kind === state.recentFilter);

    if (filtered.length === 0) {
      els.recentTableBody.innerHTML =
        `<tr><td colspan="6" class="muted">No probes matching filter yet.</td></tr>`;
      return;
    }

    const repo = state.summary.repo || "PotatoPTT/actions-queue-watch";
    els.recentTableBody.innerHTML = filtered
      .map((p) => {
        const tagClass = p.kind === "off" ? "tag tag--off" : "tag";
        const runCell =
          p.run_id != null
            ? `<a href="https://github.com/${repo}/actions/runs/${p.run_id}" target="_blank" rel="noreferrer">#${p.run_id}</a>`
            : `<span class="tag">historical</span>`;
        return `
          <tr>
            <td><span class="${tagClass}">${p.cron}</span></td>
            <td class="mono">${fmtTimestamp(p.scheduled_at)}</td>
            <td class="mono">${fmtTimestamp(p.created_at)}</td>
            <td class="mono"><span class="delay-pill"><span class="delay-dot" style="background:${getDelayColor(p.delay_seconds)}"></span>${fmtDuration(p.delay_seconds)}</span></td>
            <td class="mono">${fmtDuration(p.runner_wait_seconds)}</td>
            <td>${runCell}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderAll() {
    if (!state.summary) return;
    renderKpis();
    renderHeatmap();
    renderHourlyChart();
    renderPeakTable();
    renderTrendChart();
    renderRecentTable();
  }

  function setActiveButton(buttons, activeBtn) {
    buttons.forEach((b) => b.classList.toggle("is-active", b === activeBtn));
  }

  function wireEvents() {
    els.themeToggle.addEventListener("click", () => {
      applyTheme(state.theme === "dark" ? "light" : "dark");
      renderAll();
    });

    els.tzUtc.addEventListener("click", () => {
      state.tz = "utc";
      setActiveButton([els.tzUtc, els.tzLocal], els.tzUtc);
      renderAll();
    });

    els.tzLocal.addEventListener("click", () => {
      state.tz = "local";
      setActiveButton([els.tzUtc, els.tzLocal], els.tzLocal);
      renderAll();
    });

    els.hourly30d.addEventListener("click", () => {
      state.hourlyWindow = "30d";
      setActiveButton([els.hourly30d, els.hourlyAll], els.hourly30d);
      renderHourlyChart();
    });

    els.hourlyAll.addEventListener("click", () => {
      state.hourlyWindow = "all";
      setActiveButton([els.hourly30d, els.hourlyAll], els.hourlyAll);
      renderHourlyChart();
    });

    els.filterAll.addEventListener("click", () => {
      state.recentFilter = "all";
      setActiveButton([els.filterAll, els.filterTop, els.filterOff], els.filterAll);
      renderRecentTable();
    });

    els.filterTop.addEventListener("click", () => {
      state.recentFilter = "top";
      setActiveButton([els.filterAll, els.filterTop, els.filterOff], els.filterTop);
      renderRecentTable();
    });

    els.filterOff.addEventListener("click", () => {
      state.recentFilter = "off";
      setActiveButton([els.filterAll, els.filterTop, els.filterOff], els.filterOff);
      renderRecentTable();
    });

    els.dayInspectorClose.addEventListener("click", () => {
      state.selectedDay = null;
      els.dayInspector.classList.add("hidden");
      renderHeatmap();
    });

    window.addEventListener("scroll", hideTooltip, { passive: true });
    document.addEventListener("touchstart", (ev) => {
      if (!ev.target.closest("svg")) hideTooltip();
    }, { passive: true });
  }

  async function init() {
    applyTheme(state.theme);
    updateLocalTzLabel();
    wireEvents();
    try {
      const resp = await fetch("./data/summary.json", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.summary = await resp.json();
      renderAll();
    } catch (err) {
      els.statusPill.textContent = "Error loading data";
      els.statusPill.className = "status-pill status-pill--bad";
      console.error(err);
    }
  }

  init();
})();
