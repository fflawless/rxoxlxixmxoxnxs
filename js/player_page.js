(function () {
  "use strict";

  var match = window.location.pathname.match(/^\/player\/(\d+)\/?$/);
  var playerId = match && match[1];

  var state = {
    tab: "limiteds",
    stackHoards: false,
    sort: "value_desc",
    filter: "all",
    min: null,
    max: null,
    search: "",
    inventory: [],
    player: null,
    history: []
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m];
    });
  }

  function fmtNum(v) {
    if (v === null || v === undefined || v === "") return "-";
    var n = Number(v);
    return Number.isFinite(n) ? n.toLocaleString() : String(v);
  }

  var ICON_VALUE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 19l6-6 4 3 6-9"/><path d="M15 7h5v5"/></svg>';
  var ICON_RANK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M7 4h10v4a5 5 0 01-10 0V4z"/><path d="M5 6H3v2a3 3 0 003 3M19 6h2v2a3 3 0 01-3 3"/><path d="M12 13v5M8 21h8"/></svg>';
  var ICON_RAP = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 19V5M4 19h16"/><path d="M8 15l3-4 3 2 5-6"/></svg>';
  var ICON_STATUS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 8.5a16 16 0 0120 0M5 12a11 11 0 0114 0M8.5 15.5a6 6 0 017 0"/><circle cx="12" cy="19" r="1"/></svg>';
  var ICON_COLLECT = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/></svg>';
  var ICON_HISTORY = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

  function statItem(icon, label, valueHtml) {
    return (
      '<div class="col-6 d-flex align-items-center">' +
        '<div style="width:24px;height:24px;margin-right:10px;opacity:0.75;flex:0 0 24px;color:#7A8288;">' + icon + '</div>' +
        '<div>' +
          '<div class="stat-header">' + esc(label) + '</div>' +
          '<div class="stat-data">' + valueHtml + '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function load() {
    if (!playerId) {
      document.getElementById("player_name").textContent = "Invalid player URL";
      return;
    }
    fetch("/api/player/" + playerId + "/", { headers: { Accept: "application/json" } })
      .then(function (res) {
        if (res.status === 404) {
          return fetch("/404.html", { cache: "no-cache" }).then(function (r) { return r.text(); }).then(function (html) {
            document.open(); document.write(html); document.close();
            return null;
          });
        }
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (data) {
          state.player = data.player || {};
          state.inventory = data.inventory || [];
          state.history = data.history || [];
          renderHeader();
          renderBadges();
          bindInventoryControls();
          renderInventory();
          loadHighstock(function (ok) { if (ok) renderCharts(); });
        }
      })
      .catch(function (err) {
        console.error(err);
        document.getElementById("player_name").textContent = "Failed to load player";
      });
  }

  function renderHeader() {
    var p = state.player || {};
    var displayName = p.displayName || p.name || ("User " + playerId);
    document.title = displayName + " | Roblox Player Profile - Rolimon's";
    document.getElementById("player_name").textContent = displayName;

    var link = document.getElementById("player_profile_link");
    link.href = "https://www.chronorev.com/users/" + (p.id || playerId);

    var avatar = document.getElementById("player_avatar");
    avatar.src = p.avatarUrl || ("/static/player_thumbs/" + playerId + ".png");
    avatar.onerror = function () { this.onerror = null; this.src = "https://octomons.wtf/img/placeholder.png"; };

    var statusText = p.isBanned ? "Banned" : (p.status || "Offline");
    var prevNames = p.previousNames || (p.name && p.name !== displayName ? p.name : "-");

    document.getElementById("player_stats_grid").innerHTML =
      statItem(ICON_VALUE, "Value", fmtNum(p.totalValue != null ? p.totalValue : 0)) +
      statItem(ICON_RANK, "Rank", "-") +
      statItem(ICON_RAP, "RAP", fmtNum(p.inventoryRap != null ? p.inventoryRap : p.totalRap)) +
      statItem(ICON_STATUS, "Status", esc(statusText)) +
      statItem(ICON_COLLECT, "Collectibles", fmtNum(p.collectibles != null ? p.collectibles : state.inventory.length)) +
      statItem(ICON_HISTORY, "Previous Names", esc(prevNames));

    document.getElementById("player_last_seen").textContent = p.lastSeen || "-";
    document.getElementById("player_location").textContent = p.location || "-";
    document.getElementById("player_trade_ads_count").textContent = p.tradeAdsCreated != null ? p.tradeAdsCreated : "0";
  }

  function renderBadges() {
    var p = state.player || {};
    var html = [];
    if (p.hasVerifiedBadge) html.push('<div class="roli_badge" title="Verified" style="display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:#30363c;color:#fff;font-size:0.7rem;font-weight:600;border:2px solid #00b757;">Verified</div>');
    if (p.hasStaffBadge || p.isStaff) html.push('<div class="roli_badge" title="Staff" style="display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:#30363c;color:#fff;font-size:0.7rem;font-weight:600;border:2px solid #0084dd;">Staff</div>');
    if (p.hasStarCreatorBadge) html.push('<div class="roli_badge" title="Star Creator" style="display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:#30363c;color:#fff;font-size:0.7rem;font-weight:600;border:2px solid #f9a825;">Star</div>');
    if (p.supporterTier) html.push('<div class="roli_badge" title="Supporter" style="display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:#30363c;color:#fff;font-size:0.7rem;font-weight:600;border:2px solid #6a1b9a;">Supporter</div>');
    if (!html.length) html.push('<span class="text-muted small">No badges</span>');
    document.getElementById("player_badges").innerHTML = html.join("");
  }

  var _hsLoading = false, _hsCbs = [];
  function loadHighstock(cb) {
    if (window.Highcharts) { cb(true); return; }
    _hsCbs.push(cb);
    if (_hsLoading) return;
    _hsLoading = true;
    var urls = [
      "https://code.highcharts.com/stock/10.3.3/highstock.js",
      "https://cdn.jsdelivr.net/npm/highcharts@10.3.3/highstock.js"
    ];
    var idx = 0;
    function next() {
      if (window.Highcharts) {
        _hsLoading = false;
        var cbs = _hsCbs.slice(); _hsCbs = [];
        cbs.forEach(function (fn) { fn(true); });
        return;
      }
      if (idx >= urls.length) {
        _hsLoading = false;
        var cbs2 = _hsCbs.slice(); _hsCbs = [];
        cbs2.forEach(function (fn) { fn(false); });
        return;
      }
      var s = document.createElement("script");
      s.src = urls[idx++];
      s.async = true;
      s.onload = function () {
        if (window.Highcharts) {
          _hsLoading = false;
          var cbs3 = _hsCbs.slice(); _hsCbs = [];
          cbs3.forEach(function (fn) { fn(true); });
        } else next();
      };
      s.onerror = function () { s.remove(); next(); };
      document.head.appendChild(s);
    }
    next();
  }

  function normPoints(history, key) {
    var arr = (history || []).map(function (h) {
      return [Number(h.timestamp), Number(h[key] || 0)];
    }).filter(function (p) { return Number.isFinite(p[0]) && Number.isFinite(p[1]); })
      .sort(function (a, b) { return a[0] - b[0]; });
    if (arr.length === 1) arr.unshift([arr[0][0] - 30 * 86400000, arr[0][1]]);
    if (!arr.length) { var now = Date.now(); arr = [[now - 365 * 86400000, 0], [now, 0]]; }
    return arr;
  }

  function renderCharts() {
    if (!window.Highcharts) { loadHighstock(function (ok) { if (ok) renderCharts(); }); return; }
    var history = state.history || [];
    var valuePts = normPoints(history, "value");
    var rapPts = normPoints(history, "rap");
    var countPts = normPoints(history, "count");

    window.Highcharts.stockChart("player_history_chart", {
      chart: {
        backgroundColor: "#30363c",
        borderColor: "#1e2226",
        borderWidth: 0,
        height: 468,
        spacing: [10, 10, 8, 10],
        style: { fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }
      },
      credits: { enabled: false },
      rangeSelector: {
        buttons: [
          { type: "week", count: 1, text: "1w" },
          { type: "month", count: 1, text: "1m" },
          { type: "month", count: 3, text: "3m" },
          { type: "month", count: 6, text: "6m" },
          { type: "year", count: 1, text: "1y" },
          { type: "all", text: "All" }
        ],
        selected: 4,
        inputEnabled: true,
        inputDateFormat: "%b %e, %Y",
        inputEditDateFormat: "%Y-%m-%d",
        inputBoxBorderColor: "#505860",
        inputBoxHeight: 24,
        buttonTheme: {
          fill: "#3a4046", stroke: "none", r: 0,
          style: { color: "#bcc2c7", fontSize: "11px", fontWeight: "normal" },
          states: { hover: { fill: "#4a525a", style: { color: "#fff" } }, select: { fill: "#000", style: { color: "#fff", fontWeight: "bold" } } }
        },
        inputStyle: { color: "#bcc2c7", backgroundColor: "#3a4046", border: "0", fontSize: "11px" },
        labelStyle: { color: "#bcc2c7", fontSize: "11px" },
        buttonSpacing: 4
      },
      navigator: {
        enabled: true, height: 34, maskFill: "rgba(0,132,221,0.18)", outlineColor: "#505860", outlineWidth: 1,
        handles: { backgroundColor: "#505860", borderColor: "#7a8288" },
        series: [{ type: "areaspline", color: "#6c757d", fillOpacity: 0.08 }],
        xAxis: { gridLineColor: "#3a4046" }
      },
      scrollbar: { enabled: true, barBackgroundColor: "#505860", barBorderColor: "#7a8288", buttonArrowColor: "#bcc2c7", rifleColor: "#bcc2c7", trackBackgroundColor: "#2a3036", trackBorderColor: "#1e2226" },
      xAxis: {
        gridLineColor: "#3a4046", lineColor: "#505860",
        labels: { style: { color: "#8b949c", fontSize: "11px" } }
      },
      yAxis: [
        { gridLineColor: "#3a4046", labels: { style: { color: "#8b949c", fontSize: "11px" } }, title: { text: "Value", style: { color: "#8b949c", fontSize: "11px" } }, opposite: false },
        { gridLineWidth: 0, labels: { enabled: true, style: { color: "#8b949c", fontSize: "11px" } }, title: { text: "Collectibles", style: { color: "#8b949c", fontSize: "11px" } }, opposite: true }
      ],
      tooltip: { backgroundColor: "#000", borderColor: "#333", style: { color: "#fff", fontSize: "12px" }, shared: true, valueDecimals: 0 },
      legend: { align: "center", verticalAlign: "bottom", backgroundColor: "transparent", itemStyle: { color: "#bcc2c7", fontSize: "11px" }, itemHoverStyle: { color: "#fff" }, symbolWidth: 14, symbolHeight: 2, y: 4 },
      plotOptions: { series: { animation: false, marker: { enabled: false } } },
      series: [
        { name: "Value", data: valuePts, color: "#00e676", lineWidth: 2, yAxis: 0 },
        { name: "RAP", data: rapPts, color: "#0084dd", lineWidth: 2, yAxis: 0, visible: false },
        { name: "Collectibles", data: countPts, color: "#6c757d", lineWidth: 1, yAxis: 1, visible: false }
      ]
    });
  }

  function bindInventoryControls() {
    var tLim = document.getElementById("inv_tab_limiteds");
    var tUgc = document.getElementById("inv_tab_ugc");
    if (tLim) tLim.addEventListener("click", function (e) {
      e.preventDefault();
      state.tab = "limiteds";
      tLim.classList.add("active");
      tUgc.classList.remove("active");
      renderInventory();
    });
    if (tUgc) tUgc.addEventListener("click", function (e) {
      e.preventDefault();
      state.tab = "ugc";
      tUgc.classList.add("active");
      tLim.classList.remove("active");
      renderInventory();
    });
    var st = document.getElementById("inv_stack_hoards");
    if (st) st.addEventListener("change", function () { state.stackHoards = st.checked; renderInventory(); });
    var sort = document.getElementById("inv_sort");
    if (sort) sort.addEventListener("change", function () { state.sort = sort.value; renderInventory(); });
    var filt = document.getElementById("inv_filter");
    if (filt) filt.addEventListener("change", function () { state.filter = filt.value; renderInventory(); });
    var mn = document.getElementById("inv_min");
    if (mn) mn.addEventListener("input", function () { state.min = mn.value === "" ? null : Number(mn.value); renderInventory(); });
    var mx = document.getElementById("inv_max");
    if (mx) mx.addEventListener("input", function () { state.max = mx.value === "" ? null : Number(mx.value); renderInventory(); });
    var sr = document.getElementById("inv_search");
    if (sr) sr.addEventListener("input", function () { state.search = sr.value || ""; renderInventory(); });
  }

  function invValueNum(it) {
    if (typeof it.value === "number") return it.value;
    return null;
  }

  function renderInventory() {
    var inv = (state.inventory || []).slice();
    if (state.tab === "ugc") inv = [];
    if (state.filter === "limited") inv = inv.filter(function (it) { return it.isLimited && !it.isLimitedUnique; });
    if (state.filter === "unique") inv = inv.filter(function (it) { return it.isLimitedUnique; });
    if (state.search) {
      var q = state.search.toLowerCase();
      inv = inv.filter(function (it) { return (it.name || "").toLowerCase().indexOf(q) !== -1; });
    }
    if (state.min !== null) inv = inv.filter(function (it) { var v = invValueNum(it); return v !== null && v >= state.min; });
    if (state.max !== null) inv = inv.filter(function (it) { var v = invValueNum(it); return v !== null && v <= state.max; });

    if (state.sort === "rap_desc") inv.sort(function (a, b) { return (b.rap || 0) - (a.rap || 0); });
    else if (state.sort === "value_asc") inv.sort(function (a, b) { return (invValueNum(a) || 0) - (invValueNum(b) || 0); });
    else if (state.sort === "name_asc") inv.sort(function (a, b) { return (a.name || "").localeCompare(b.name || ""); });
    else inv.sort(function (a, b) { return (invValueNum(b) || 0) - (invValueNum(a) || 0); });

    var container = document.getElementById("player_inventory");
    if (!inv.length) {
      container.innerHTML = '<div class="text-muted p-2">No items match.</div>';
      return;
    }
    container.innerHTML = inv.map(function (it) {
      var id = it.assetId;
      var name = it.name || ("Asset #" + id);
      var thumb = (typeof it.thumbnailUrl === "string" && it.thumbnailUrl.trim()) ? it.thumbnailUrl : ("/static/thumbs/" + id + ".png");
      var qty = Number(it.quantity) || 1;
      var rapText = fmtNum(it.rap);
      var valueText = (typeof it.value === "number") ? fmtNum(it.value) : (it.value || "Not Assigned");
      var serial = (it.serialNumber !== null && it.serialNumber !== undefined)
        ? '<div class="d-flex justify-content-between"><span class="item_card_stat_header">Serial</span><span>#' + esc(it.serialNumber) + '</span></div>'
        : "";
      return (
        '<div class="mix_item" role="listitem">' +
          '<div class="item_card_name"><a href="/item/' + id + '/" title="' + esc(name) + '">' + esc(name) + '</a></div>' +
          '<a href="/item/' + id + '/">' +
            '<div class="item_card_img_container">' +
              '<img src="' + esc(thumb) + '" alt="' + esc(name) + '" loading="lazy" onerror="this.style.display=\'none\';" style="width:100px;height:100px;object-fit:contain;">' +
              (qty > 1 ? '<div class="player-item-quantity">x' + qty + '</div>' : '') +
            '</div>' +
          '</a>' +
          '<div class="item_card_details_container">' +
            '<div class="d-flex justify-content-between"><span class="item_card_stat_header">RAP</span><span>' + rapText + '</span></div>' +
            '<div class="d-flex justify-content-between"><span class="item_card_stat_header">Value</span><span>' + valueText + '</span></div>' +
            serial +
          '</div>' +
        '</div>'
      );
    }).join("");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load);
  else load();
})();