(function () {
  "use strict";

  function numOrNull(v) {
    if (v === null || v === undefined || v === "" || v === "Not Assigned") return null;
    var n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m];
    });
  }

  var state = {
    rangeField: "value",
    rangeMin: null,
    rangeMax: null,
    valuedOnly: false
  };

  var FIELD_MAP = {
    value: "_valueNum",
    rap: "_rapNum",
    lowestPrice: "_priceNum",
    stock: "_stockNum",
    sales: "_salesNum",
    favoriteCount: "_favNum"
  };

  function boot() {
    if (!window.jQuery || !window.jQuery.fn || !window.jQuery.fn.DataTable) {
      setTimeout(boot, 100);
      return;
    }
    var $ = window.jQuery;

    var snapshot = window.HEXIUM_LIMITED_ITEM_SNAPSHOT;
    var items = (snapshot && snapshot.apis && snapshot.apis.hexium_limited_items && snapshot.apis.hexium_limited_items.items) || [];

    items.forEach(function (it) {
      it._valueNum = numOrNull(it.value);
      it._rapNum = numOrNull(it.rap != null ? it.rap : it.recentAveragePrice);
      it._priceNum = numOrNull(it.lowestPrice != null ? it.lowestPrice : it.price);
      it._stockNum = numOrNull(it.unitsAvailableForConsumption != null ? it.unitsAvailableForConsumption : it.stock);
      it._salesNum = numOrNull(it.sales != null ? it.sales : it.saleCount);
      it._favNum = numOrNull(it.favoriteCount);
    });

    $.fn.dataTable.ext.search.push(function (settings, data, dataIndex, rowData) {
      if (settings.nTable.id !== "itemtable") return true;
      if (!rowData) return true;

      if (state.valuedOnly && rowData._valueNum === null) return false;

      var key = FIELD_MAP[state.rangeField] || "_valueNum";
      var val = rowData[key];

      if (state.rangeMin !== null && (val === null || val < state.rangeMin)) return false;
      if (state.rangeMax !== null && (val === null || val > state.rangeMax)) return false;
      return true;
    });

    var table = $("#itemtable").DataTable({
      data: items,
      order: [[1, "desc"]],
      pageLength: 25,
      lengthMenu: [[25, 50, 100, -1], [25, 50, 100, "All"]],
      autoWidth: false,
      columns: [
        {
          data: null,
          orderable: true,
          render: function (data, type, row) {
            var name = row.name || ("Asset #" + row.id);
            if (type === "sort" || type === "type") return name.toLowerCase();
            var thumb = (typeof row.thumbnailUrl === "string" && row.thumbnailUrl.trim())
              ? row.thumbnailUrl
              : ("/static/thumbs/" + row.id + ".png");
            return '<div class="item-cell"><a href="/item/' + row.id + '/">' +
              '<img src="' + esc(thumb) + '" class="item-thumb" onerror="this.style.display=\'none\'" alt="">' +
              '<span class="item-name">' + esc(name) + '</span>' +
            '</a></div>';
          }
        },
        {
          data: "_valueNum",
          render: function (data, type) {
            if (type === "sort" || type === "type") return data === null ? -1 : data;
            return data === null ? "-" : data.toLocaleString();
          }
        },
        {
          data: "_rapNum",
          render: function (data, type) {
            if (type === "sort" || type === "type") return data === null ? -1 : data;
            return data === null ? "-" : data.toLocaleString();
          }
        },
        {
          data: "_priceNum",
          render: function (data, type) {
            if (type === "sort" || type === "type") return data === null ? -1 : data;
            return data === null ? "-" : data.toLocaleString();
          }
        },
        {
          data: "_stockNum",
          render: function (data, type) {
            if (type === "sort" || type === "type") return data === null ? -1 : data;
            return data === null ? "-" : data.toLocaleString();
          }
        },
        {
          data: "_salesNum",
          render: function (data, type) {
            if (type === "sort" || type === "type") return data === null ? -1 : data;
            return data === null ? "-" : data.toLocaleString();
          }
        },
        {
          data: "_favNum",
          render: function (data, type) {
            if (type === "sort" || type === "type") return data === null ? -1 : data;
            return data === null ? "-" : data.toLocaleString();
          }
        },
        {
          data: "projected",
          render: function (data, type) {
            var v = Number(data) === 1 ? 1 : 0;
            if (type === "sort" || type === "type") return v;
            return v ? "Yes" : "No";
          }
        },
        {
          data: "rare",
          render: function (data, type) {
            var v = Number(data) === 1 ? 1 : 0;
            if (type === "sort" || type === "type") return v;
            return v ? "Yes" : "No";
          }
        },
        {
          data: "hype",
          render: function (data, type) {
            var v = Number(data) === 1 ? 1 : 0;
            if (type === "sort" || type === "type") return v;
            return v ? "Yes" : "No";
          }
        }
      ]
    });

    document.querySelectorAll('.dropdown-menu [data-field]').forEach(function (el) {
      el.addEventListener("click", function (e) {
        e.preventDefault();
        state.rangeField = el.getAttribute("data-field") || "value";
        document.getElementById("range-field-label").textContent = el.textContent;
        var dropdown = el.closest(".dropdown");
        if (dropdown && window.jQuery) {
          window.jQuery(dropdown).find(".dropdown-menu").removeClass("show");
          window.jQuery(dropdown).find('[data-toggle="dropdown"]').attr("aria-expanded", "false");
        }
        table.draw();
      });
    });

    document.getElementById("range-min").addEventListener("input", function () {
      state.rangeMin = this.value === "" ? null : Number(this.value);
      table.draw();
    });
    document.getElementById("range-max").addEventListener("input", function () {
      state.rangeMax = this.value === "" ? null : Number(this.value);
      table.draw();
    });
    document.getElementById("valued-only-toggle").addEventListener("change", function () {
      state.valuedOnly = this.checked;
      table.draw();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
