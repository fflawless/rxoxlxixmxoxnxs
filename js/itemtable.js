(function () {
  'use strict';

  var state = {
    items: [],
    rangeField: 'value',
    rangeMin: null,
    rangeMax: null,
    valuedOnly: false,
    dt: null
  };

  var PATTERNS = {
    name:          [/^name$/i, /item.?name/i, /^title$/i],
    value:         [/^value$/i, /item.?value/i],
    rap:           [/^rap$/i, /recent.?average/i],
    lowestPrice:   [/best.?price/i, /lowest.?price/i, /^price$/i],
    stock:         [/avail/i, /copies/i, /stock/i, /supply/i],
    sales:         [/^sales$/i, /sales.?count/i, /total.?sales/i],
    favoriteCount: [/fav/i],
    projected:     [/project/i],
    rare:          [/rare/i],
    hype:          [/hype/i],
    id:            [/^id$/i, /asset.?id/i, /item.?id/i],
    thumb:         [/thumb/i, /image/i, /icon/i, /img/i]
  };

  function pick(obj, pats) {
    if (!obj || typeof obj !== 'object') return undefined;
    var keys = Object.keys(obj);
    for (var i = 0; i < pats.length; i++) {
      var re = pats[i];
      for (var j = 0; j < keys.length; j++) {
        if (re.test(keys[j])) return obj[keys[j]];
      }
    }
    return undefined;
  }

  function numOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'string') v = v.replace(/[$,%\s,]/g, '');
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function looksLikeItems(arr) {
    if (!Array.isArray(arr) || !arr.length) return false;
    var first = arr[0];
    if (!first || typeof first !== 'object' || Array.isArray(first)) return false;
    var keys = Object.keys(first);
    if (keys.length < 2) return false;
    var hasName = keys.some(function (k) { return /name|title/i.test(k); });
    var hasId = keys.some(function (k) { return /^id$|asset.?id|item.?id/i.test(k); });
    var hasMetric = keys.some(function (k) { return /value|rap|price|avail|stock|copies|sales|fav/i.test(k); });
    return hasName || (hasId && hasMetric) || (hasMetric && keys.length >= 3);
  }

  function looksLikeItemDict(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    var keys = Object.keys(d);
    if (keys.length < 2) return null;
    var vals = [];
    for (var i = 0; i < keys.length; i++) {
      var v = d[keys[i]];
      if (v && typeof v === 'object' && !Array.isArray(v)) vals.push(v);
    }
    if (vals.length !== keys.length || !vals.length) return null;
    var firstKeys = Object.keys(vals[0]);
    if (!firstKeys.some(function (k) { return /name|title|value|rap|price|avail|stock|sales|fav/i.test(k); })) return null;
    return vals;
  }

  function findBFS(root) {
    var queue = [root], seen = 0, limit = 4000, dictCand = null;
    var visited = (typeof WeakSet !== 'undefined') ? new WeakSet() : null;
    while (queue.length && seen < limit) {
      var cur = queue.shift(); seen++;
      if (!cur || typeof cur !== 'object') continue;
      if (visited) { if (visited.has(cur)) continue; visited.add(cur); }
      if (Array.isArray(cur)) {
        if (looksLikeItems(cur)) return cur;
        var lim = Math.min(cur.length, 60);
        for (var i = 0; i < lim; i++) queue.push(cur[i]);
      } else {
        var d = looksLikeItemDict(cur);
        if (d && !dictCand) dictCand = d;
        if (cur.items) queue.push(cur.items);
        var keys = Object.keys(cur);
        for (var j = 0; j < keys.length && j < 150; j++) {
          var v = cur[keys[j]];
          if (v && typeof v === 'object') queue.push(v);
        }
      }
    }
    return dictCand;
  }

  function findItemsArray(root) {
    if (!root) return null;
    try {
      var apis = root.apis;
      if (apis && apis.hexium_limited_items) {
        var node = apis.hexium_limited_items;
        var it = node.items || node;
        if (Array.isArray(it) && looksLikeItems(it)) return it;
        if (it && typeof it === 'object' && !Array.isArray(it)) {
          var d = looksLikeItemDict(it);
          if (d) return d;
          var nested = findBFS(it);
          if (nested) return nested;
        }
      }
    } catch (e) {}
    return findBFS(root);
  }

  function getSnapshotItems() {
    var candidates = [];
    var names = ['HEXIUM_LIMITED_ITEM_SNAPSHOT', 'HEXIUM_LIMITED_ITEMS', 'LIMITED_ITEM_SNAPSHOT', 'LIMITED_ITEMS', 'ROBLOX_LIMITED_ITEMS', 'REVIVALS_LIMITED_ITEMS', 'SNAPSHOT', 'ITEM_DATA'];
    for (var i = 0; i < names.length; i++) {
      try { if (typeof window[names[i]] !== 'undefined' && window[names[i]]) candidates.push(window[names[i]]); } catch (e) {}
      try {
        var v = (0, eval)('typeof ' + names[i] + ' !== "undefined" ? ' + names[i] + ' : null');
        if (v) candidates.push(v);
      } catch (e) {}
    }
    try {
      for (var k in window) {
        if (/(limited|snapshot|item)/i.test(k)) {
          try { var w = window[k]; if (w && typeof w === 'object') candidates.push(w); } catch (e) {}
        }
      }
    } catch (e) {}
    for (var c = 0; c < candidates.length; c++) {
      var arr = findItemsArray(candidates[c]);
      if (arr && arr.length) return arr;
    }
    return null;
  }

  function normalize(raw) {
    var o = {};
    o.name = pick(raw, PATTERNS.name);
    if (o.name === undefined || o.name === null) o.name = 'Unknown';
    else o.name = String(o.name);
    o.value = numOrNull(pick(raw, PATTERNS.value));
    o.rap = numOrNull(pick(raw, PATTERNS.rap));
    o.lowestPrice = numOrNull(pick(raw, PATTERNS.lowestPrice));
    o.stock = numOrNull(pick(raw, PATTERNS.stock));
    o.sales = numOrNull(pick(raw, PATTERNS.sales));
    o.favoriteCount = numOrNull(pick(raw, PATTERNS.favoriteCount));
    o.projected = numOrNull(pick(raw, PATTERNS.projected));
    var rare = pick(raw, PATTERNS.rare);
    var hype = pick(raw, PATTERNS.hype);
    o.rare = (rare === undefined || rare === null || rare === '') ? null : rare;
    o.hype = (hype === undefined || hype === null || hype === '') ? null : hype;
    o.id = pick(raw, PATTERNS.id);
    if (o.id === undefined || o.id === null) o.id = raw.id !== undefined ? raw.id : null;
    var thumb = pick(raw, PATTERNS.thumb);
    o.thumb = (thumb === undefined || thumb === null) ? '' : String(thumb);
    return o;
  }

  function escHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtVal(v) {
    if (v === null || v === undefined || v === '') return '\u2014';
    if (typeof v === 'number') return v.toLocaleString('en-US');
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    return String(v);
  }

  function fmtSort(v) {
    if (v === null || v === undefined || v === '') return -Infinity;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    var n = Number(v);
    return isFinite(n) ? n : v;
  }

  function installFilter() {
    if (!window.jQuery || !jQuery.fn || !jQuery.fn.dataTable) return;
    var arr = jQuery.fn.dataTable.ext.search;
    for (var i = arr.length - 1; i >= 0; i--) {
      if (arr[i] && arr[i].__itemtableFilter) arr.splice(i, 1);
    }
    function itemtableFilter(settings, searchData, dataIndex, rowData) {
      if (!settings || !settings.nTable || settings.nTable.id !== 'itemtable') return true;
      var item = rowData || state.items[dataIndex];
      if (!item) return true;
      if (state.valuedOnly) {
        if (item.value === null || item.value === undefined || item.value <= 0) return false;
      }
      var val = item[state.rangeField];
      if (state.rangeMin !== null) {
        if (val === null || val === undefined || val < state.rangeMin) return false;
      }
      if (state.rangeMax !== null) {
        if (val === null || val === undefined || val > state.rangeMax) return false;
      }
      return true;
    }
    itemtableFilter.__itemtableFilter = true;
    arr.push(itemtableFilter);
  }

  function renderFallback(items) {
    var tbody = document.querySelector('#itemtable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    items.slice().sort(function (a, b) {
      return (b.value || 0) - (a.value || 0);
    }).forEach(function (it) {
      var tr = document.createElement('tr');
      var nameTd = document.createElement('td');
      var imgHtml = it.thumb ? '<img class="item-thumb" src="' + escHtml(it.thumb) + '" alt="">' : '';
      var href = it.id !== null && it.id !== undefined ? '/item/' + encodeURIComponent(it.id) : '#';
      nameTd.innerHTML = '<div class="item-cell">' + imgHtml + '<a class="item-name" href="' + href + '">' + escHtml(it.name) + '</a></div>';
      tr.appendChild(nameTd);
      var keys = ['value', 'rap', 'lowestPrice', 'stock', 'sales', 'favoriteCount', 'projected', 'rare', 'hype'];
      for (var k = 0; k < keys.length; k++) {
        var td = document.createElement('td');
        td.textContent = fmtVal(it[keys[k]]);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    });
  }

  function initTable(items) {
    state.items = items.map(normalize);
    console.log('[itemtable] items loaded:', state.items.length, 'sample keys:', items[0] ? Object.keys(items[0]) : []);

    if (!window.jQuery || !jQuery.fn || !jQuery.fn.DataTable) {
      console.warn('[itemtable] DataTables not available; fallback render');
      renderFallback(state.items);
      return;
    }

    var $table = jQuery('#itemtable');
    if (jQuery.fn.DataTable.isDataTable($table)) {
      $table.DataTable().destroy();
      $table.empty();
    }
    installFilter();

    var dt = $table.DataTable({
      data: state.items,
      columns: [
        {
          data: 'name',
          render: function (data, type, row) {
            if (type !== 'display') return row.name;
            var thumb = row.thumb ? '<img class="item-thumb" src="' + escHtml(row.thumb) + '" alt="">' : '';
            var href = (row.id !== null && row.id !== undefined) ? ('/item/' + encodeURIComponent(row.id)) : '#';
            return '<div class="item-cell">' + thumb + '<a class="item-name" href="' + href + '">' + escHtml(row.name) + '</a></div>';
          }
        },
        { data: 'value', render: function (d, type) { return type === 'display' ? fmtVal(d) : fmtSort(d); } },
        { data: 'rap', render: function (d, type) { return type === 'display' ? fmtVal(d) : fmtSort(d); } },
        { data: 'lowestPrice', render: function (d, type) { return type === 'display' ? fmtVal(d) : fmtSort(d); } },
        { data: 'stock', render: function (d, type) { return type === 'display' ? fmtVal(d) : fmtSort(d); } },
        { data: 'sales', render: function (d, type) { return type === 'display' ? fmtVal(d) : fmtSort(d); } },
        { data: 'favoriteCount', render: function (d, type) { return type === 'display' ? fmtVal(d) : fmtSort(d); } },
        { data: 'projected', render: function (d, type) { return type === 'display' ? fmtVal(d) : fmtSort(d); } },
        { data: 'rare', render: function (d, type) { return type === 'display' ? fmtVal(d) : fmtSort(d); } },
        { data: 'hype', render: function (d, type) { return type === 'display' ? fmtVal(d) : fmtSort(d); } }
      ],
      order: [[1, 'desc']],
      pageLength: 25,
      lengthMenu: [[10, 25, 50, 100, -1], [10, 25, 50, 100, 'All']],
      deferRender: true,
      autoWidth: false,
      language: {
        search: '',
        searchPlaceholder: 'Search',
        lengthMenu: 'Show _MENU_ entries',
        info: 'Showing _START_ to _END_ of _TOTAL_ entries',
        infoEmpty: 'Showing 0 to 0 of 0 entries',
        zeroRecords: 'No matching records found',
        paginate: { previous: 'Previous', next: 'Next' }
      }
    });
    state.dt = dt;

    jQuery('#range-field-button').closest('.dropdown').find('.dropdown-item').on('click', function (e) {
      e.preventDefault();
      var field = jQuery(this).data('field');
      if (!field) return;
      state.rangeField = field;
      jQuery('#range-field-label').text(jQuery(this).text());
      dt.draw();
    });

    function readNum(sel) {
      var el = document.querySelector(sel);
      if (!el) return null;
      var v = el.value.trim();
      if (v === '') return null;
      var n = Number(v);
      return isFinite(n) ? n : null;
    }
    jQuery('#range-min').on('input', function () { state.rangeMin = readNum('#range-min'); dt.draw(); });
    jQuery('#range-max').on('input', function () { state.rangeMax = readNum('#range-max'); dt.draw(); });
    jQuery('#valued-only-toggle').on('change', function () { state.valuedOnly = this.checked; dt.draw(); });
  }

  function showEmpty(msg) {
    var tbody = document.querySelector('#itemtable tbody');
    if (tbody) {
      tbody.innerHTML = '<tr><td colspan="10" style="color:#aab2b8;padding:8px 0;">' + escHtml(msg) + '</td></tr>';
    }
    console.warn('[itemtable]', msg);
  }

  function boot() {
    var items = getSnapshotItems();
    if (items && items.length) {
      initTable(items);
      return;
    }
    try {
      var gn = Object.keys(window).filter(function (k) { return /limited|snapshot|item/i.test(k); });
      console.log('[itemtable] globals matching limited/snapshot/item:', gn);
    } catch (e) {}

    fetch('/data/limited_items.json').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var arr = findItemsArray(j);
      if (arr && arr.length) initTable(arr);
      else showEmpty('No item data found in JSON.');
    }).catch(function (e) {
      console.warn('[itemtable] json fallback failed', e);
      showEmpty('Failed to load item data.');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
