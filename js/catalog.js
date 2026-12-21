(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m];
    });
  }

  function numOrNull(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return Number.isFinite(n) && n >= 0 && n < 100000000 ? n : null;
  }

  function itemPrice(item) {
    var p = numOrNull(item.lowestPrice);
    if (p !== null) return p;
    return numOrNull(item.price);
  }

  function itemRap(item) {
    var r = numOrNull(item.rap);
    if (r !== null) return r;
    return numOrNull(item.recentAveragePrice);
  }

  function itemValueNum(item) {
    if (typeof item.value === "string") return null;
    return numOrNull(item.value);
  }

    function itemValueText(item) {
    if (typeof item.value === "string") {
      var trimmed = item.value.trim();
      if (!trimmed || trimmed.toLowerCase() === "not assigned") return "-";
      return trimmed;
    }
    var v = itemValueNum(item);
    return v === null ? "-" : v.toLocaleString();
  }

  function availableCopies(item) {
    var c = numOrNull(item.unitsAvailableForConsumption);
    if (c !== null) return c;
    return numOrNull(item.stock);
  }

  function metricText(v) {
    return v === null || v === undefined ? "-" : Number(v).toLocaleString();
  }

  var TYPE_MAP = {
    "filter-button-asset-types-hats": 8,
    "filter-button-asset-types-faces": 18,
    "filter-button-asset-types-gears": 17,
    "filter-button-asset-types-hair-accessories": 41,
    "filter-button-asset-types-face-accessories": 42,
    "filter-button-asset-types-neck-accessories": 43,
    "filter-button-asset-types-shoulder-accessories": 44,
    "filter-button-asset-types-front-accessories": 45,
    "filter-button-asset-types-back-accessories": 46,
    "filter-button-asset-types-waist-accessories": 47
  };

  var state = {
    sort: "value_descending",
    search: "",
    assetTypes: new Set(),
    demands: new Set(),
    trends: new Set(),
    categories: new Set()
  };

  function getItems() {
    var snap = window.HEXIUM_LIMITED_ITEM_SNAPSHOT;
    var res = snap && snap.apis && snap.apis.hexium_limited_items;
    if (res && Array.isArray(res.items)) return res.items.slice();
    return [];
  }

  function readNum(id) {
    var el = document.getElementById(id);
    if (!el || el.value === "") return null;
    var n = Number(el.value);
    return Number.isFinite(n) ? n : null;
  }

  function inRange(val, min, max) {
    if (min === null && max === null) return true;
    if (val === null || val === undefined) return false;
    if (min !== null && val < min) return false;
    if (max !== null && val > max) return false;
    return true;
  }

  function filterItems(items) {
    var q = state.search.trim().toLowerCase();
    var minVal = readNum("filter-min-value"), maxVal = readNum("filter-max-value");
    var minRap = readNum("filter-min-rap"), maxRap = readNum("filter-max-rap");
    var minPrice = readNum("filter-min-price"), maxPrice = readNum("filter-max-price");
    var minAvail = readNum("filter-min-avail"), maxAvail = readNum("filter-max-avail");
    var minPrem = readNum("filter-min-premium"), maxPrem = readNum("filter-max-premium");

    return items.filter(function (it) {
      if (q) {
        var hay = [it.name || "", it.id || "", it.creatorName || ""].join(" ").toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      if (state.assetTypes.size > 0 && !state.assetTypes.has(Number(it.assetType))) return false;

      var dem = (it.demand || "Not Assigned").toString().toLowerCase();
      if (state.demands.size > 0) {
        var demKey = (dem === "not assigned" || !it.demand) ? "unassigned" : dem;
        if (!state.demands.has(demKey)) return false;
      }

      var tr = (it.trend || "Not Assigned").toString().toLowerCase();
      if (state.trends.size > 0) {
        var trKey = (tr === "not assigned" || !it.trend) ? "unassigned" : tr;
        if (!state.trends.has(trKey)) return false;
      }

      if (state.categories.size > 0) {
        var ok = false;
        if (state.categories.has("only-rares") && Number(it.rare) === 1) ok = true;
        if (state.categories.has("only-projected") && Number(it.projected) === 1) ok = true;
        if (state.categories.has("tablets") && /tablet/i.test(it.name || "")) ok = true;
        if (state.categories.has("unobtainables") && Array.isArray(it.itemRestrictions) && it.itemRestrictions.indexOf("Unobtainable") !== -1) ok = true;
        if (!ok) return false;
      }

      if (!inRange(itemValueNum(it), minVal, maxVal)) return false;
      if (!inRange(itemRap(it), minRap, maxRap)) return false;
      if (!inRange(itemPrice(it), minPrice, maxPrice)) return false;
      if (!inRange(availableCopies(it), minAvail, maxAvail)) return false;
      if (!inRange(null, minPrem, maxPrem)) return false;

      return true;
    });
  }

  function sortItems(items) {
    var list = items.slice();
    list.sort(function (a, b) {
      switch (state.sort) {
        case "date_added_descending": {
          var da = Date.parse(a.createdAt || "") || 0;
          var db = Date.parse(b.createdAt || "") || 0;
          return db - da;
        }
        case "value_ascending":
          return (itemValueNum(a) ?? Infinity) - (itemValueNum(b) ?? Infinity);
        case "rap_ascending":
          return (itemRap(a) ?? Infinity) - (itemRap(b) ?? Infinity);
        case "rap_descending":
          return (itemRap(b) ?? -Infinity) - (itemRap(a) ?? -Infinity);
        case "best_price_ascending":
          return (itemPrice(a) ?? Infinity) - (itemPrice(b) ?? Infinity);
        case "best_price_descending":
          return (itemPrice(b) ?? -Infinity) - (itemPrice(a) ?? -Infinity);
        case "available_copies_ascending":
          return (availableCopies(a) ?? Infinity) - (availableCopies(b) ?? Infinity);
        case "available_copies_descending":
          return (availableCopies(b) ?? -Infinity) - (availableCopies(a) ?? -Infinity);
        case "bc_copies_ascending":
        case "bc_copies_descending":
          return 0;
        case "value_descending":
        default: {
          var va = itemValueNum(a), vb = itemValueNum(b);
          if (va !== null && vb !== null && va !== vb) return vb - va;
          return (itemRap(b) ?? -Infinity) - (itemRap(a) ?? -Infinity);
        }
      }
    });
    return list;
  }

  function statRow(item, label, value) {
    return (
      '<a class="gen_items_slider_stat_row" href="/item/' + item.id + '/">' +
        '<div class="gen_items_slider_stat_header">' + label + '</div>' +
        '<div class="gen_items_slider_stat_data">' + value + '</div>' +
      '</a>'
    );
  }

    function cardHtml(item) {
    var id = item.id;
    var name = item.name || ("Asset #" + id);
    var thumb = (typeof item.thumbnailUrl === "string" && item.thumbnailUrl.trim())
      ? item.thumbnailUrl
      : ("/static/thumbs/" + id + ".png");

    return (
      '<div class="mix_item" role="listitem">' +
        '<div class="gen_items_slider_card shift_up_sm">' +
          '<div class="gen_items_slider_card_container shadow_sm_25">' +
            '<div class="gen_items_slider_title_container">' +
              '<a class="gen_items_slider_title" href="/item/' + id + '/" ' +
                'data-toggle="tooltip" data-placement="top" title="' + esc(name) + '">' +
                esc(name) +
              '</a>' +
            '</div>' +
            '<a href="/item/' + id + '/">' +
              '<div class="gen_items_slider_main_image_container position-relative">' +
                '<img class="gen_items_slider_card_main_image" src="' + esc(thumb) + '" alt="' + esc(name) + '" width="110" height="110" loading="lazy">' +
              '</div>' +
            '</a>' +
            '<div class="gen_items_slider_info_section">' +
              statRow(item, "Price", metricText(itemPrice(item))) +
              statRow(item, "RAP", metricText(itemRap(item))) +
              statRow(item, "Value", itemValueText(item)) +
              statRow(item, "Available", metricText(availableCopies(item))) +
              '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }


  function initTooltips() {
    if (window.jQuery && window.jQuery.fn && window.jQuery.fn.tooltip) {
      window.jQuery('.tooltip').remove();
      window.jQuery('[data-toggle="tooltip"]').tooltip({
        container: 'body',
        trigger: 'hover',
        boundary: 'window'
      });
    }
  }

  function render() {
    var container = document.getElementById("catalog-mix-container");
    if (!container) return;
    var items = sortItems(filterItems(getItems())).slice(0, 30);
    if (!items.length) {
      container.innerHTML = '<div style="width:100%;color:#9aa6af;padding:20px;">No limited items match these filters.</div>';
      return;
    }
    container.innerHTML = items.map(cardHtml).join("");
    initTooltips();
  }

  function fetchDataIfNeeded() {
    if (getItems().length > 0) {
      render();
      return;
    }
    fetch("/data/limited_items.json", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        window.HEXIUM_LIMITED_ITEM_SNAPSHOT = data;
        render();
      })
      .catch(function (err) {
        console.error("Could not fetch limited items:", err);
        var c = document.getElementById("catalog-mix-container");
        if (c) c.innerHTML = '<div style="width:100%;color:#9aa6af;padding:20px;">Failed to load limited items.</div>';
      });
  }

  function bind() {
    var search = document.getElementById("filter-textbox-search");
    if (search && !search.dataset.bound) {
      search.dataset.bound = "1";
      search.addEventListener("input", function () { state.search = search.value || ""; render(); });
    }

    document.querySelectorAll('[data-dropdown="sort_type"]').forEach(function (el) {
      if (el.dataset.bound) return;
      el.dataset.bound = "1";
      el.addEventListener("click", function (e) {
        e.preventDefault();
        state.sort = el.getAttribute("data-field") || "value_descending";
        var label = document.getElementById("sort-type-dropdown-text");
        if (label) label.textContent = el.textContent.trim();
        var menu = el.closest(".dropdown-menu");
        if (menu) menu.classList.remove("show");
        var btn = menu && menu.parentElement ? menu.parentElement.querySelector('[data-toggle="dropdown"]') : null;
        if (btn) btn.setAttribute("aria-expanded", "false");
        render();
      });
    });

    document.querySelectorAll('[id^="filter-button-asset-types-"]').forEach(function (btn) {
      var at = TYPE_MAP[btn.id];
      if (at === undefined || btn.dataset.bound) return;
      btn.dataset.bound = "1";
      btn.addEventListener("click", function () {
        if (state.assetTypes.has(at)) {
          state.assetTypes.delete(at);
          btn.classList.remove("active");
          btn.setAttribute("aria-pressed", "false");
        } else {
          state.assetTypes.add(at);
          btn.classList.add("active");
          btn.setAttribute("aria-pressed", "true");
        }
        render();
      });
    });

    function bindToggle(prefix, set) {
      document.querySelectorAll('[id^="' + prefix + '"]').forEach(function (btn) {
        if (btn.dataset.bound) return;
        btn.dataset.bound = "1";
        var key = btn.id.slice(prefix.length);
        btn.addEventListener("click", function () {
          if (set.has(key)) {
            set.delete(key);
            btn.classList.remove("active");
            btn.setAttribute("aria-pressed", "false");
          } else {
            set.add(key);
            btn.classList.add("active");
            btn.setAttribute("aria-pressed", "true");
          }
          render();
        });
      });
    }

    bindToggle("filter-button-demand-", state.demands);
    bindToggle("filter-button-trend-", state.trends);
    bindToggle("filter-button-categories-", state.categories);

    ["filter-min-value","filter-max-value","filter-min-rap","filter-max-rap","filter-min-price","filter-max-price","filter-min-avail","filter-max-avail","filter-min-premium","filter-max-premium"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && !el.dataset.bound) {
        el.dataset.bound = "1";
        el.addEventListener("input", render);
        el.addEventListener("change", render);
      }
    });

    fetchDataIfNeeded();
    setTimeout(fetchDataIfNeeded, 250);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
