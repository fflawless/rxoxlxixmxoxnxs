(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m];
    });
  }

  function getItems() {
    var snap = window.HEXIUM_LIMITED_ITEM_SNAPSHOT;
    var res = snap && snap.apis && snap.apis.hexium_limited_items;
    if (res && Array.isArray(res.items)) return res.items;
    return [];
  }

  function bestPrice(item) {
    var vals = [item.lowestPrice, item.price];
    for (var i = 0; i < vals.length; i++) {
      var v = vals[i];
      if (v === null || v === undefined || v === "") continue;
      var n = Number(v);
      if (Number.isFinite(n) && n > 0 && n < 100000000) return n.toLocaleString();
    }
    return "-";
  }

  function renderGlobalSearch() {
    var input = document.getElementById("global_item_search_textbox");
    var container = document.querySelector(".global_item_search_mix_container");
    if (!container) return;

    var q = (input && input.value || "").trim().toLowerCase();
    var items = getItems();

    container.style.display = "grid";
    container.style.gridTemplateColumns = "repeat(auto-fill, minmax(140px, 1fr))";
    container.style.gap = "10px";
    container.style.minHeight = "300px";

    var matches = items.filter(function (it) {
      if (!q) return true;
      var hay = [it.name || "", it.id || "", it.creatorName || "", it.acronym || ""].join(" ").toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    matches.sort(function (a, b) {
      return (Number(b.rap) || 0) - (Number(a.rap) || 0);
    });

    matches = matches.slice(0, 36);

    if (!matches.length) {
      container.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#9aa6af;padding:24px;">No limited items found.</div>';
      return;
    }

    container.innerHTML = matches.map(function (item) {
      var id = item.id;
      var name = item.name || ("Asset #" + id);
      var thumb = (typeof item.thumbnailUrl === "string" && item.thumbnailUrl.trim())
        ? item.thumbnailUrl
        : ("/static/thumbs/" + id + ".png");
      var isUnique = Array.isArray(item.itemRestrictions) && item.itemRestrictions.indexOf("LimitedUnique") !== -1;
      var badgeCls = isUnique ? "item_card_limited_u_icon_container svg_limited_u_icon" : "item_card_limited_icon_container svg_limited_icon";
      return (
        '<div class="gen_items_slider_card shift_up_sm">' +
          '<div class="gen_items_slider_card_container shadow_sm_25">' +
            '<div class="gen_items_slider_title_container">' +
              '<a class="gen_items_slider_title" href="/item/' + id + '/" title="' + esc(name) + '">' + esc(name) + '</a>' +
            '</div>' +
            '<a href="/item/' + id + '/">' +
              '<div class="gen_items_slider_main_image_container position-relative">' +
                '<img class="gen_items_slider_card_main_image" src="' + esc(thumb) + '" alt="' + esc(name) + '" width="110" height="110">' +
                '<div class="' + badgeCls + '" title="' + (isUnique ? "Limited Unique" : "Limited") + '"></div>' +
              '</div>' +
            '</a>' +
            '<div class="gen_items_slider_info_section">' +
              '<a class="gen_items_slider_stat_row" href="/item/' + id + '/">' +
                '<div class="gen_items_slider_stat_header">RAP</div>' +
                '<div class="gen_items_slider_stat_data">' + (item.rap != null ? Number(item.rap).toLocaleString() : "-") + '</div>' +
              '</a>' +
              '<a class="gen_items_slider_stat_row" href="/item/' + id + '/">' +
                '<div class="gen_items_slider_stat_header">Best Price</div>' +
                '<div class="gen_items_slider_stat_data">' + bestPrice(item) + '</div>' +
              '</a>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }).join("");
  }

  window.show_global_search_modal = function () {
    var modal = document.getElementById("search_modal");
    if (!modal) return;
    if (window.jQuery && window.jQuery.fn && window.jQuery.fn.modal) {
      window.jQuery("#search_modal").modal("show");
    } else {
      modal.style.display = "block";
      modal.classList.add("show");
    }
    setTimeout(renderGlobalSearch, 50);
  };

  function bindSearch() {
    var input = document.getElementById("global_item_search_textbox");
    var clearBtn = document.getElementById("global_item_search_textbox_clear");

    if (input && !input.dataset.searchBound) {
      input.dataset.searchBound = "1";
      input.addEventListener("input", renderGlobalSearch);
      input.addEventListener("keyup", renderGlobalSearch);
      input.addEventListener("focus", renderGlobalSearch);
    }
    if (clearBtn && !clearBtn.dataset.searchBound) {
      clearBtn.dataset.searchBound = "1";
      clearBtn.addEventListener("click", function () {
        if (input) input.value = "";
        renderGlobalSearch();
      });
    }
  }

  function boot() {
    bindSearch();
    // If snapshot isn't loaded yet, fetch JSON and inject
    if (!getItems().length) {
      fetch("/data/limited_items.json", { cache: "no-store" })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          window.HEXIUM_LIMITED_ITEM_SNAPSHOT = data;
          renderGlobalSearch();
        })
        .catch(function () {});
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();