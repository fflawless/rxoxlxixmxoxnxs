(function () {
  'use strict';
  var ID = (location.pathname.match(/\/item\/(\d+)/) || [])[1] ||
           new URLSearchParams(location.search).get('id');

  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function num(v) { if (v == null || v === '') return null; if (typeof v === 'string') v = v.replace(/[$,%\s,]/g,''); var n = Number(v); return isFinite(n) ? n : null; }
  function fmt(v) { if (v == null || v === '') return '\u2014'; if (typeof v === 'boolean') return v ? 'Yes' : 'No'; if (typeof v === 'number') return v.toLocaleString('en-US'); return String(v); }
  function pick(o, pats) { if (!o) return undefined; var ks = Object.keys(o); for (var i=0;i<pats.length;i++){ var re=pats[i]; for (var j=0;j<ks.length;j++) if (re.test(ks[j])) return o[ks[j]]; } return undefined; }

  function findArray(root) {
    if (!root) return null;
    var q = [root], n = 0, seen = new WeakSet();
    while (q.length && n++ < 4000) {
      var cur = q.shift();
      if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
      seen.add(cur);
      if (Array.isArray(cur)) {
        if (cur.length && cur[0] && typeof cur[0] === 'object' && !Array.isArray(cur[0]) &&
            Object.keys(cur[0]).some(function(k){return /name|title/i.test(k)})) return cur;
        var lim = Math.min(cur.length, 60);
        for (var i=0;i<lim;i++) q.push(cur[i]);
      } else {
        var keys = Object.keys(cur);
        for (var j=0;j<keys.length && j<150;j++) { var v=cur[keys[j]]; if (v && typeof v==='object') q.push(v); }
      }
    }
    return null;
  }
  function getSnapshot() {
    var cands = [];
    try { var v = (0, eval)('typeof HEXIUM_LIMITED_ITEM_SNAPSHOT !== "undefined" ? HEXIUM_LIMITED_ITEM_SNAPSHOT : null'); if (v) cands.push(v); } catch(e){}
    try { if (window.HEXIUM_LIMITED_ITEM_SNAPSHOT) cands.push(window.HEXIUM_LIMITED_ITEM_SNAPSHOT); } catch(e){}
    try { for (var k in window) if (/(limited|snapshot|item)/i.test(k)) { try { var w=window[k]; if (w && typeof w==='object') cands.push(w); } catch(e){} } } catch(e){}
    for (var i=0;i<cands.length;i++){ var a=findArray(cands[i]); if (a && a.length) return a; }
    return null;
  }
  function normalize(raw) {
    return {
      id: pick(raw, [/^id$/i, /item.?id/i, /asset.?id/i]),
      name: (pick(raw, [/^name$/i, /item.?name/i, /^title$/i]) || 'Unknown') + '',
      thumb: pick(raw, [/thumb/i, /image/i, /icon/i, /img/i]) || '',
      value: num(pick(raw, [/^value$/i, /item.?value/i])),
      rap: num(pick(raw, [/^rap$/i, /recent.?average/i])),
      best_price: num(pick(raw, [/best.?price/i, /lowest.?price/i, /^price$/i])),
      available: num(pick(raw, [/avail/i, /copies/i, /stock/i, /supply/i])),
      sales: num(pick(raw, [/^sales$/i, /sales.?count/i])),
      favorites: num(pick(raw, [/fav/i])),
      projected: num(pick(raw, [/project/i])),
      rare: pick(raw, [/^rare$/i, /rarity/i, /rare/i]),
      hype: pick(raw, [/^hype$/i, /hype/i]),
      desc: pick(raw, [/desc/i]) || '',
      creator: pick(raw, [/creator/i]) || '',
      category: pick(raw, [/category/i, /asset.?type/i, /type/i]) || '',
      unique: !!(pick(raw, [/limited.?u/i, /unique/i]))
    };
  }

  function applyGlobals(it) {
    var now = Math.floor(Date.now() / 1000);
    window.current_utc_time_sec = now;
    window.value_changes = [];
    window.history_data = { timestamp: [], rap: [], best_price: [], favorited: [], num_sellers: [] };
    window.sales_data = { timestamp: [], avg_daily_sales_price: [], sales_volume: [] };
    window.ownership_data = {
      timestamps: [], owners: [], bc_owners: [], bc_copies: [],
      hoarded_copies: [], own_one: [], own_two: [], own_three: [], own_five: [],
      own_ten: [], own_twenty: [], own_fifty: [], own_one_hundred: [],
      own_two_fifty: [], copies: [], deleted_copies: []
    };
    window.bc_copies_data = {
      num_bc_copies: 0, owner_ids: [], owner_names: [], bc_presence_update_time: [],
      bc_last_online: [], bc_serials: [], bc_uaids: [], bc_updated: [], bc_last_owner_change: null
    };
    window.all_copies_data = {
      num_copies: 0, owner_ids: [], owner_names: [], presence_update_time: [],
      last_online: [], serials: [], uaids: [], updated: [], owner_bc_levels: [], last_owner_change: null
    };
    window.hoards_data = { num_hoards: 0, owner_ids: [], owner_names: [], quantities: [] };
    window.all_copies_data_count = 0;
    window.oldest_history_timestamp = now;
    window.oldest_sales_timestamp = now;
    window.oldest_ownership_timestamp = now;
    window.oldest_value_change_timestamp = now;
  }

  function statBox(h, d) {
    return '<div class="value-stat-box"><div class="value-stat-header">' + esc(h) + '</div>' +
           '<div class="value-stat-data">' + esc(fmt(d)) + '</div></div>';
  }
  function fact(label, valueHtml) {
    return '<div class="about-item-fact"><span class="about-item-fact-label">' + esc(label) + ':</span> ' + valueHtml + '</div>';
  }

  function render(it) {
    document.title = it.name + " | Roblox Limited Item - Rolimon's";
    var nm = $('#item_name'); if (nm) nm.textContent = it.name;
    var rl = $('#item_roblox_link');
    if (rl && it.id != null) { rl.href = 'https://www.roblox.com/catalog/' + encodeURIComponent(it.id); rl.style.display = 'inline-flex'; }
    var img = $('#item_thumb');
    if (img) {
      img.src = it.thumb || 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="250" height="250"><rect width="250" height="250" fill="#3a3f44"/></svg>');
      img.onerror = function(){ img.onerror=null; img.src='data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="250" height="250"><rect width="250" height="250" fill="#3a3f44"/></svg>'); };
    }
    var wrap = $('#thumb_wrap');
    if (wrap) {
      var old = wrap.querySelector('.item_card_limited_u_icon_container, .item_card_limited_icon_container');
      if (old) old.remove();
      var c = document.createElement('div');
      c.className = it.unique ? 'item_card_limited_u_icon_container' : 'item_card_limited_icon_container';
      var d = document.createElement('div');
      d.className = it.unique ? 'svg_limited_u_icon' : 'svg_limited_icon';
      d.style.cssText = 'width:100%;height:100%;background-size:100% 100%;';
      c.appendChild(d); wrap.appendChild(c);
    }
    var main = $('#stats_main');
    if (main) main.innerHTML = statBox('Value', it.value) + statBox('RAP', it.rap) + statBox('Best Price', it.best_price) + statBox('Avail Copies', it.available);
    var second = $('#stats_second');
    if (second) second.innerHTML = statBox('Sales', it.sales) + statBox('Favorites', it.favorites) + statBox('Projected', it.projected) + statBox('Rare', it.rare) + (it.hype != null ? statBox('Hype', it.hype) : '');
    var ov = $('#about_overview');
    if (ov) ov.textContent = it.name + ' is a limited ' + (it.category || 'item') + ' in the Roblox Catalog. Its RAP is ' + fmt(it.rap) + ' and there are ' + fmt(it.available) + ' Available Copies.';
    var desc = $('#about_desc'), div = $('#about_divider');
    if (it.desc) { if (desc) { desc.textContent = it.desc; desc.style.display='block'; } if (div) div.style.display='block'; }
    var facts = [];
    if (it.id != null) facts.push(fact('Item ID', '<button type="button" class="copy-id-button" data-copy-value="' + esc(it.id) + '"><span class="about-item-fact-value">' + esc(it.id) + '</span><span class="copy-id-icon">\u29C9</span></button>'));
    if (it.creator) facts.push(fact('Creator', '<span class="about-item-fact-value">' + esc(it.creator) + '</span>'));
    if (it.category) facts.push(fact('Category', '<span class="about-item-fact-value">' + esc(it.category) + '</span>'));
    var fe = $('#about_facts'); if (fe) fe.innerHTML = facts.join('');
    var loading = $('#item_loading'); if (loading) loading.style.display = 'none';
    var root = $('#item_root'); if (root) root.style.display = 'block';
  }

  function notFound() {
    var l = $('#item_loading'); if (l) l.style.display='none';
    var nf = $('#item_not_found'); if (nf) nf.style.display='block';
  }

  function init() {
    var arr = getSnapshot();
    if (!arr) { try { arr = findArray(window.HEXIUM_LIMITED_ITEMS) || []; } catch(e){ arr = []; } }
    var raw = null;
    if (arr && arr.length) {
      for (var i=0;i<arr.length;i++) {
        var r = arr[i];
        var idv = pick(r, [/^id$/i, /item.?id/i, /asset.?id/i]);
        if (String(idv) === String(ID)) { raw = r; break; }
      }
      if (!raw && ID) raw = arr[Number(ID)] || null;
    }
    if (!raw) { applyGlobals(null); if (ID) notFound(); return; }
    var it = normalize(raw);
    applyGlobals(it);
    render(it);
    setTimeout(function () {
      if (typeof plot_history_chart === 'function') {
        try { plot_history_chart('history_chart_container', window.history_data, window.sales_data); } catch(e){}
      }
      if (typeof generate_bc_copies_table === 'function') { try { generate_bc_copies_table(); } catch(e){} }
    }, 50);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
