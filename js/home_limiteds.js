(function () {
  "use strict";
  var MAX_CARDS = 12;
  var swiperInstance = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m];
    });
  }

  function bestPriceText(item) {
    var candidates = [item.lowestPrice, item.price];
    for (var i = 0; i < candidates.length; i++) {
      var v = candidates[i];
      if (v === null || v === undefined || v === "") continue;
      var n = Number(v);
      if (Number.isFinite(n) && n > 0 && n < 100000000) {
        return n.toLocaleString();
      }
    }
    return "-";
  }

  function cardHtml(item) {
    var id = item.id;
    var name = item.name || ("Asset #" + id);
    var creator = item.creatorName || "Roblox";
    var thumb = (typeof item.thumbnailUrl === "string" && item.thumbnailUrl.trim())
      ? item.thumbnailUrl
      : ("/static/thumbs/" + id + ".png");
    var isUnique = Array.isArray(item.itemRestrictions) && item.itemRestrictions.indexOf("LimitedUnique") !== -1;
    var badgeCls = isUnique
      ? "item_card_limited_u_icon_container svg_limited_u_icon"
      : "item_card_limited_icon_container svg_limited_icon";
    var badgeTitle = isUnique ? "Limited Unique" : "Limited";

    return (
      '<div class="gen_items_slider_card swiper-slide shift_up_sm">' +
        '<div class="gen_items_slider_card_container shadow_sm_25">' +
          '<div class="gen_items_slider_title_container">' +
            '<a class="gen_items_slider_title" href="/item/' + id + '/" title="' + esc(name) + '">' + esc(name) + '</a>' +
          '</div>' +
          '<a href="/item/' + id + '/">' +
            '<div class="gen_items_slider_main_image_container position-relative">' +
              '<img class="gen_items_slider_card_main_image" src="' + esc(thumb) + '" alt="' + esc(name) + '" width="110" height="110">' +
              '<div class="' + badgeCls + '" title="' + badgeTitle + '"></div>' +
            '</div>' +
          '</a>' +
          '<div class="gen_items_slider_info_section">' +
            '<a class="gen_items_slider_stat_row" href="/item/' + id + '/">' +
              '<div class="gen_items_slider_stat_header">By</div>' +
              '<div class="gen_items_slider_stat_data" style="color:#89b7d4;">' + esc(creator) + '</div>' +
            '</a>' +
            '<a class="gen_items_slider_stat_row" href="/item/' + id + '/">' +
              '<div class="gen_items_slider_stat_header">Best Price</div>' +
              '<div class="gen_items_slider_stat_data">' + bestPriceText(item) + '</div>' +
            '</a>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function render() {
    var snap = window.HEXIUM_LIMITED_ITEM_SNAPSHOT;
    var res = snap && snap.apis && snap.apis.hexium_limited_items;
    var items = res && Array.isArray(res.items) ? res.items : [];
    var sliderEl = document.getElementById("latest_roblox_limiteds_slider");
    if (!sliderEl) return;
    var wrapper = sliderEl.querySelector(".swiper-wrapper");
    if (!wrapper) return;

    if (!items.length) {
      wrapper.innerHTML = '<div class="p-3 text-muted">No limited items loaded.</div>';
      return;
    }

    var sorted = items.slice().sort(function (a, b) {
      var da = Date.parse(a.createdAt || "") || 0;
      var db = Date.parse(b.createdAt || "") || 0;
      if (db !== da) return db - da;
      return (Number(b.rap) || 0) - (Number(a.rap) || 0);
    }).slice(0, MAX_CARDS);

    wrapper.innerHTML = sorted.map(cardHtml).join("");

    if (window.Swiper) {
      if (swiperInstance) {
        try { swiperInstance.destroy(true, true); } catch (e) {}
        swiperInstance = null;
      }
      sliderEl.classList.remove("swiper-initialized", "swiper-horizontal", "swiper-pointer-events");
      wrapper.removeAttribute("style");

      swiperInstance = new window.Swiper(sliderEl, {
        slidesPerView: 3,
        spaceBetween: 10,
        observer: true,
        observeParents: true,
        breakpoints: {
          430: { slidesPerView: 4, spaceBetween: 10 },
          620: { slidesPerView: 5, spaceBetween: 12 },
          870: { slidesPerView: 6, spaceBetween: 12 },
          1070: { slidesPerView: 7, spaceBetween: 12 }
        },
        navigation: {
          nextEl: ".latest-roblox-limiteds-slider-button-next",
          prevEl: ".latest-roblox-limiteds-slider-button-prev"
        }
      });
    }
  }

  function boot() {
    render();
    setTimeout(render, 200);
    setTimeout(render, 800);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
