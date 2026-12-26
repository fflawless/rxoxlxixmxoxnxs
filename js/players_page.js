(function () {
  "use strict";

  var input = document.getElementById("players_search_input");
  var clearBtn = document.getElementById("players_search_clear");
  var addBtn = document.getElementById("players_add_btn");
  var container = document.getElementById("players_mix_container");

  var modal = document.getElementById("add_player_modal");
  var modalInput = document.getElementById("add_player_input");
  var modalAddBtn = document.getElementById("add_player_add_btn");
  var modalCloseBtn = document.getElementById("add_player_close_btn");
  var modalMsg = document.getElementById("add_player_msg");

  var debounceTimer = null;
  var latestQuery = "";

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
  function playerCard(p) {
    var id = p.id || p.userId || p.playerId;
    var name = p.name || p.username || p.displayName || ("User " + id);
    var avatar = p.avatarUrl || ("/static/player_thumbs/" + id + ".png");
    var value = p.totalValue != null ? p.totalValue : (p.value != null ? p.value : 0);
    var rap = p.inventoryRap != null ? p.inventoryRap : (p.totalRap != null ? p.totalRap : (p.rap != null ? p.rap : 0));
    return (
      '<div class="mix_item" role="listitem">' +
        '<a href="/player/' + id + '/">' +
          '<div class="player_search_card">' +
            '<div class="player-thumbnail">' +
              '<img src="' + esc(avatar) + '" alt="' + esc(name) + '" loading="lazy" onerror="this.onerror=null;this.src=\'https://octomons.wtf/img/placeholder.png\';">' +
            '</div>' +
            '<div class="player_search_name">' + esc(name) + '</div>' +
            '<div class="player_search_stats">' +
              '<div class="stat-row"><span class="label">Value</span><span>' + fmtNum(value) + '</span></div>' +
              '<div class="stat-row"><span class="label">RAP</span><span>' + fmtNum(rap) + '</span></div>' +
            '</div>' +
          '</div>' +
        '</a>' +
      '</div>'
    );
  }
  function clearCards() { container.querySelectorAll(".mix_item").forEach(function (el) { el.remove(); }); }
  function renderPlayers(list) {
    clearCards();
    if (!list || !list.length) return;
    var html = list.map(playerCard).join("");
    var temp = document.createElement("div");
    temp.innerHTML = html;
    while (temp.firstChild) container.appendChild(temp.firstChild);
  }
  function search(q) {
    q = (q || "").trim();
    if (!q) { clearCards(); return; }
    if (/^\d+$/.test(q)) { window.location.href = "/player/" + q; return; }
    fetch("/api/players/search?q=" + encodeURIComponent(q), { headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (q !== latestQuery) return;
        var list = (data && (data.players || data.results)) || [];
        renderPlayers(list);
      }).catch(function (err) { console.error(err); });
  }
  function onInput() {
    latestQuery = input.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () { search(input.value); }, 300);
  }
  if (input) {
    input.addEventListener("input", onInput);
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); clearTimeout(debounceTimer); search(input.value); }
    });
  }
  if (clearBtn) clearBtn.addEventListener("click", function () { input.value = ""; latestQuery = ""; clearCards(); input.focus(); });

  function openAddModal() {
    if (!modal) return;
    modal.classList.add("show");
    if (modalMsg) modalMsg.textContent = "";
    setTimeout(function () { if (modalInput) modalInput.focus(); }, 60);
  }
  function closeAddModal() {
    if (!modal) return;
    modal.classList.remove("show");
  }
  function submitAdd() {
    if (!modalInput) return;
    var q = (modalInput.value || "").trim();
    if (!q) { if (modalMsg) modalMsg.textContent = "Enter a player name or ID."; return; }
    if (/^\d+$/.test(q)) { window.location.href = "/player/" + q; return; }
    if (modalMsg) modalMsg.textContent = "Looking up...";
    fetch("/api/players/search?q=" + encodeURIComponent(q), { headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var list = (data && (data.players || data.results)) || [];
        if (list.length && (list[0].id || list[0].userId)) {
          window.location.href = "/player/" + (list[0].id || list[0].userId) + "/";
        } else if (modalMsg) {
          modalMsg.textContent = "Player not found.";
        }
      }).catch(function () {
        if (modalMsg) modalMsg.textContent = "Search failed.";
      });
  }

  document.addEventListener("click", function (e) {
    if (e.target.closest("#players_add_btn")) { e.preventDefault(); openAddModal(); return; }
    if (e.target.closest("#add_player_close_btn")) { e.preventDefault(); closeAddModal(); return; }
    if (e.target.closest("#add_player_add_btn")) { e.preventDefault(); submitAdd(); return; }
    if (e.target === modal) { closeAddModal(); return; }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && modal && modal.classList.contains("show")) closeAddModal();
  });
  if (modalInput) {
    modalInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); submitAdd(); }
    });
  }

  var params = new URLSearchParams(window.location.search);
  var q0 = params.get("q") || params.get("id");
  if (q0 && input) { input.value = q0; onInput(); }
})();