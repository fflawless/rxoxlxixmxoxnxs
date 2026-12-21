(async function () {
    "use strict";

    const snapshot = window.HEXIUM_LIMITED_ITEM_SNAPSHOT;
    const result = snapshot && snapshot.apis && snapshot.apis.hexium_limited_items;
    const match = window.location.pathname.match(/^\/item\/(\d+)\/?$/);
    const itemId = match && match[1];

    let item =
        result &&
        Array.isArray(result.items) &&
        result.items.find(function (record) {
            return String(record.id) === itemId;
        });

    if (itemId) {
        try {
            const res = await fetch("/api/item/" + encodeURIComponent(itemId) + "/", {
                headers: { "Accept": "application/json" },
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.item) {
                    item = Object.assign({}, item || {}, data.item);
                }
            }
        } catch (err) {
            console.warn("Live item details unavailable.", err);
        }
    }

    if (!item || item.limited === false) {
        try {
            const res = await fetch("/404.html", { cache: "no-cache" });
            const html = await res.text();
            document.open();
            document.write(html);
            document.close();
        } catch (e) {
            const nameEl = document.getElementById("item_name") || document.getElementById("item-name");
            if (nameEl) nameEl.textContent = "Page not found - Invalid asset Id";
        }
        return;
    }

    const isUnique =
        Array.isArray(item.itemRestrictions) &&
        item.itemRestrictions.includes("LimitedUnique");
    const name = item.name || "Asset #" + item.id;
    const link = "https://www.chronorev.com/catalog/" + encodeURIComponent(item.id);

    const rawBest =
        item.lowestPrice !== null && item.lowestPrice !== undefined
            ? item.lowestPrice
            : item.price;
    const bestPrice =
        rawBest !== null &&
        rawBest !== undefined &&
        Number.isFinite(Number(rawBest)) &&
        Number(rawBest) > 0 &&
        Number(rawBest) < 100000000
            ? rawBest
            : null;

    const rap =
        item.rapAfterSale !== null && item.rapAfterSale !== undefined
            ? item.rapAfterSale
            : item.rap;

    const fmtNum = (v) => {
        if (v === null || v === undefined || v === "") return null;
        const n = Number(v);
        return Number.isFinite(n) ? new Intl.NumberFormat().format(n) : null;
    };

    const display = (v) => {
        if (v === null || v === undefined || v === "") return "Not Assigned";
        if (typeof v === "string") return v;
        const f = fmtNum(v);
        return f !== null ? f : String(v);
    };

    const assetTypeNames = {
        8: "Hat", 11: "Shirt", 12: "Pants", 17: "Gear", 18: "Face",
        19: "Accessory", 41: "Hair Accessory", 42: "Face Accessory",
        43: "Neck Accessory", 44: "Shoulder Accessory", 45: "Front Accessory",
        46: "Back Accessory", 47: "Waist Accessory",
    };
    const assetType = assetTypeNames[item.assetType] || "Asset type " + String(item.assetType || "unknown");

    const createdAt = item.createdAt ? new Date(item.createdAt) : null;
    const createdText = createdAt && !Number.isNaN(createdAt.getTime())
        ? createdAt.toISOString().slice(0, 10)
        : "Not available";

    const stock = item.stock !== null && item.stock !== undefined ? item.stock : item.unitsAvailableForConsumption;
    const copiesText = stock !== null && stock !== undefined
        ? fmtNum(stock)
        : item.totalCopies !== null && item.totalCopies !== undefined
          ? fmtNum(item.totalCopies)
          : "Not available";

    const sales = item.sales !== null && item.sales !== undefined ? item.sales : item.saleCount;

    let rapAfterSale = display(rap);
    if (rap !== null && rap !== undefined && bestPrice !== null && bestPrice !== undefined) {
        const r = Number(rap), p = Number(bestPrice);
        if (Number.isFinite(r) && Number.isFinite(p)) {
            rapAfterSale = fmtNum(Math.round(r + (p - r) / 10));
        }
    }

    let avgDaily = "Not available";
    if (sales !== null && sales !== undefined && createdAt && !Number.isNaN(createdAt.getTime())) {
        const days = Math.max(1, (Date.now() - createdAt.getTime()) / 86400000);
        const avg = Number(sales) / days;
        if (Number.isFinite(avg)) avgDaily = avg.toFixed(2);
    }

    const priceText = bestPrice !== null && bestPrice !== undefined ? fmtNum(bestPrice) : "-";

    document.title = name + " | Rolimon's";

    const nameEl = document.getElementById("item_name") || document.getElementById("item-name");
    if (nameEl) nameEl.textContent = name;
    const subEl = document.getElementById("item_subtitle") || document.getElementById("item-subtitle");
    if (subEl) subEl.textContent = "Chrono Limited";
    const linkEl = document.getElementById("item_link") || document.getElementById("item-roblox-link");
    if (linkEl) linkEl.href = link;

    const thumb = (typeof item.thumbnailUrl === "string" && item.thumbnailUrl.trim())
        ? item.thumbnailUrl
        : "/static/thumbs/" + item.id + ".png";

    ["item_thumbnail", "item_thumbnail_mobile", "item-thumbnail", "item-thumbnail-mobile"].forEach(function (id) {
        const img = document.getElementById(id);
        if (!img) return;
        img.alt = name + " Chrono limited item thumbnail";
        img.onerror = function () { this.src = "https://octomons.wtf/img/placeholder.png"; };
        img.src = thumb;
    });

    ["item_badge", "item_badge_mobile", "item-limited-badge", "item-limited-badge-mobile"].forEach(function (id) {
        const el = document.getElementById(id);
        if (!el) return;
        el.className = isUnique ? "item_card_limited_u_icon_container" : "item_card_limited_icon_container";
        el.title = isUnique ? "Limited U" : "Limited";
        el.setAttribute("aria-label", el.title);
        el.innerHTML = '<div class="' + (isUnique ? "svg_limited_u_icon" : "svg_limited_icon") + '"></div>';
    });

    const ICON_TYPE = '<svg aria-hidden="true" focusable="false" height="2em" style="fill-rule:evenodd;clip-rule:evenodd;stroke-linejoin:round;stroke-miterlimit:2;" viewBox="0 0 62 62" width="2em"><g transform="matrix(1.72008,0,0,1.72008,-22.3238,-22.3379)"><path d="M14.066,24.577C16.139,22.766 19.327,24.693 19.142,27.299L17.873,27.125C17.873,27.125 16.701,24.219 15.025,25.72C13.349,27.222 15.577,29.121 17.302,31.107C19.026,33.092 20.857,35.243 20.857,35.243L27.212,42.547L31,47.818L26.273,43.293L19.956,35.989L13.495,28.559C13.157,28.065 12.976,27.479 12.978,26.881C12.978,25.956 13.4,25.128 14.061,24.581L14.066,24.577ZM41.114,27.9C40.827,27.674 40.51,27.491 40.17,27.357L40.145,27.348C38.02,26.335 35.395,25.304 32.696,24.438L32.221,24.306C30.073,23.484 27.367,22.659 24.598,21.999L24.122,21.903C23.735,21.793 23.331,21.75 22.929,21.778L22.94,21.777C22.727,21.777 22.727,21.864 22.727,21.893L22.184,23.482C22.184,23.482 23.318,24.973 31.097,27.608C38.876,30.243 40.687,29.759 40.687,29.759L41.23,28.17C41.23,28.17 41.375,28.093 41.114,27.899L41.114,27.9ZM32.938,22.766C35.582,23.657 37.539,24.374 38.983,24.945L40.92,19.133C41.53,17.341 35.301,15.326 35.301,15.326C35.301,15.326 29.14,13.136 28.52,14.928L26.534,20.799C28.055,21.225 30.099,21.855 32.87,22.795L32.938,22.766ZM38.75,37.084C38.75,37.084 35.427,42.683 32.744,43.216C32.744,43.216 32.066,43.526 30.496,38.643C28.927,33.761 29.663,33.625 29.663,33.625C32.162,32.502 38.12,35.127 38.12,35.127L39.777,34.604C39.777,34.604 43.1,28.995 45.783,28.462C45.783,28.462 46.461,28.162 48.021,33.034C49.581,37.907 48.854,38.053 48.854,38.053C46.355,39.176 40.397,36.551 40.397,36.551L38.75,37.084Z" fill="#7a8288"/></g></svg>';
    const ICON_COPIES = '<svg aria-hidden="true" focusable="false" height="2em" viewBox="0 0 24 24" width="2em"><path d="M12 2c5.5 0 10 4.5 10 10s-4.5 10-10 10S2 17.5 2 12 6.5 2 12 2zm0 2c-4.4 0-8 3.6-8 8s3.6 8 8 8 8-3.6 8-8-3.6-8-8-8zm4.9 3.1c1.3 1.2 2.1 3 2.1 4.9 0 1.9-.9 3.6-2.1 4.9-1.2 1.3-3 2.1-4.9 2.1-1.9 0-3.6-.9-4.9-2.1C5.8 15.7 5 13.9 5 12h7V5c1.9 0 3.7.8 4.9 2.1z" fill="#7a8288"/></svg>';
    const ICON_SALES = '<svg aria-hidden="true" focusable="false" height="2em" viewBox="0 0 100 100" width="2em"><path d="M46.05 60.163H31.923c-.836 0-1.513.677-1.513 1.513V83.61c0 .836.677 1.513 1.513 1.513H46.05c.836 0 1.512-.677 1.512-1.513V61.675c0-.836-.677-1.512-1.512-1.512z" fill="#7a8288"/><path d="M68.077 14.878H53.95c-.836 0-1.513.677-1.513 1.513v67.218c0 .836.677 1.513 1.513 1.513h14.127c.836 0 1.513-.677 1.513-1.513V16.391c0-.836-.677-1.513-1.513-1.513z" fill="#7a8288"/><path d="M90.217 35.299H76.09c-.836 0-1.513.677-1.513 1.513v46.797c0 .836.677 1.513 1.513 1.513h14.126c.836 0 1.513-.677 1.513-1.513V36.812c0-.835-.677-1.513-1.512-1.513z" fill="#7a8288"/><path d="M23.91 35.299H9.783c-.836 0-1.513.677-1.513 1.513v46.797c0 .836.677 1.513 1.513 1.513H23.91c.836 0 1.513-.677 1.513-1.513V36.812c0-.835-.677-1.513-1.513-1.513z" fill="#7a8288"/></svg>';
    const ICON_ACRONYM = '<svg aria-hidden="true" focusable="false" height="2em" viewBox="0 0 512 512" width="2em"><path d="M416 64H257.6L76.5 251.6c-8 8-12.3 18.5-12.5 29-.3 11.3 3.9 22.6 12.5 31.2l123.7 123.6c8 8 20.8 12.5 28.8 12.5s22.8-3.9 31.4-12.5L448 256V96l-32-32zm-30.7 102.7c-21.7 6.1-41.3-10-41.3-30.7 0-17.7 14.3-32 32-32 20.7 0 36.8 19.6 30.7 41.3-2.9 10.3-11.1 18.5-21.4 21.4z" fill="#7a8288"/></svg>';
    const ICON_RAP = '<svg aria-hidden="true" focusable="false" height="2em" viewBox="0 0 32 32" width="2em"><path d="M23 24c-3.6 0-5.03-4.176-6.413-8.214C15.277 11.958 13.92 8 11 8a3.44 3.44 0 0 0-3.053 2.321L6.05 9.684C6.101 9.534 7.321 6 11 6c4.35 0 6.012 4.855 7.48 9.138C19.689 18.667 20.83 22 23 22a3.44 3.44 0 0 0 3.053-2.321l1.896.637C27.899 20.466 26.679 24 23 24z" fill="#7a8288"/><path d="M4 28V17h2v-2H4V2H2v26a2 2 0 0 0 2 2h26v-2z" fill="#7a8288"/></svg>';
    const ICON_HOARD = '<svg aria-hidden="true" focusable="false" height="2em" viewBox="0 0 24 24" width="2em"><path d="M5 4h14a3 3 0 0 1 3 3v4h-7v-1H9v1H2V7a3 3 0 0 1 3-3zm6 7h2v2h-2v-2zm-9 1h7v1l2 2h2l2-2v-1h7v8H2v-8z" fill="#7a8288"/></svg>';
    const ICON_TREND = '<svg aria-hidden="true" focusable="false" height="2em" viewBox="0 0 512 512" width="2em"><path d="M222.2 188.1L97.8 64 64 97.8l124.1 124.1 34.1-33.8zM316 64l49 49L64 414.2 97.8 448 399 147l49 49V64H316zm7.9 225.8l-33.8 33.8 75.1 75.1L316 448h132V316l-49 49-75.1-75.2z" fill="#7a8288"/></svg>';

    function stat(icon, label, value, extra) {
        return (
            '<div class="d-flex">' +
              '<div class="mt-3 mt-sm-2 mt-md-3 pt-sm-1 pt-md-1">' + (icon || "") + '</div>' +
              '<div class="mx-2 mt-2 pt-0 pt-md-1">' +
                '<h6 class="card-subtitle mt-1 text-muted stat-header">' + label + '</h6>' +
                '<h5 class="card-title mb-1 text-light text-truncate stat-data">' + (extra || value) + '</h5>' +
              '</div>' +
            '</div>'
        );
    }

    const overviewEl = document.getElementById("item_overview_stats");
    if (overviewEl) {
        overviewEl.innerHTML =
            '<div>' +
              stat(ICON_TYPE, "Type", assetType) +
              stat(ICON_COPIES, "Available Copies", copiesText) +
              stat(ICON_SALES, "Avg Daily Sales", avgDaily) +
            '</div>' +
            '<div>' +
              stat(ICON_ACRONYM, "Acronym", display(item.acronym || "None")) +
              stat(ICON_RAP, "RAP After Sale", rapAfterSale) +
              stat(ICON_HOARD, "Hoarded", display(item.hoardedPercent ?? item.hoarded ?? "Not Assigned")) +
              stat(ICON_TREND, "Trend", display(item.trend ?? "Not Assigned")) +
            '</div>';
    }

    const moreEl = document.getElementById("item_more_info_stats");
    if (moreEl) {
        moreEl.innerHTML =
            '<div class="ml-4">' +
              stat("", "Favorites", display(item.favoriteCount ?? 0)) +
              stat("", "Sellers", display(item.sellers ?? "-")) +
              stat("", "Original Price", item.price !== null && item.price !== undefined ? fmtNum(item.price) : "Not listed") +
              stat("", "Item ID", String(item.id), '<button aria-label="Copy Item ID" class="copy-id-button copy-id-inline" data-copy-value="' + item.id + '" type="button" title="Copy Item ID"><span class="copy-id-value">' + item.id + '</span><span aria-hidden="true" class="copy-id-icon"><svg viewBox="0 0 256 256"><path d="M216 28H88a12 12 0 0 0-12 12v36H40a12 12 0 0 0-12 12v128a12 12 0 0 0 12 12h128a12 12 0 0 0 12-12v-36h36a12 12 0 0 0 12-12V40a12 12 0 0 0-12-12m-60 176H52V100h104Zm48-48h-24V88a12 12 0 0 0-12-12h-68V52h104Z" fill="currentColor"/></svg></span></button>') +
            '</div>' +
            '<div>' +
              stat("", "Date Created", createdText) +
              stat("", "Date Discovered", createdText) +
              stat("", "", '<a class="about-item-more-info-link" href="#about-this-item">More details</a>') +
            '</div>';
    }

    const V_BEST = '<svg clip-rule="evenodd" fill-rule="evenodd" stroke-linejoin="round" stroke-miterlimit="2" viewBox="0 0 24 24"><path d="M19.6656 5.2204c1.3099.7457 2.1183 2.1261 2.1183 3.62v6.3192c0 1.4938-.8084 2.873-2.1183 3.62l-5.5487 3.1601c-1.3098.747-2.9254.747-4.2352 0L4.333 18.7795c-1.3098-.7469-2.117-2.126-2.117-3.62V8.8405c0-1.4939.8072-2.8743 2.117-3.62l5.5487-3.1602c1.3098-.747 2.9254-.747 4.2352 0l5.5487 3.1602ZM10.6241 3.495l-5.4032 3.077c-.8512.485-1.3746 1.3804-1.3746 2.3505v6.1551c0 .969.5234 1.8655 1.3746 2.3506l5.4032 3.077a2.7813 2.7813 0 0 0 2.7505 0l5.4032-3.077c.8512-.485 1.3758-1.3816 1.3758-2.3506v-6.155c0-.9702-.5246-1.8656-1.3758-2.3506l-5.4032-3.077a2.7813 2.7813 0 0 0-2.7505 0Zm2.5047 1.7195 4.2633 2.4278c.6996.3981 1.13 1.1342 1.13 1.9318v4.8556c0 .7963-.4304 1.5324-1.13 1.9306l-4.2633 2.429a2.285 2.285 0 0 1-2.2589 0l-4.2633-2.429c-.6984-.3982-1.1289-1.1343-1.1289-1.9306V9.574c0-.7976.4305-1.5337 1.1289-1.9318l4.2633-2.4278a2.285 2.285 0 0 1 2.2589 0ZM9.554 14.415h4.892V9.5885H9.554v4.8266Z" fill="#7a8288"/></svg>';
    const V_RAP = '<svg clip-rule="evenodd" fill-rule="evenodd" stroke-linejoin="round" stroke-miterlimit="2" viewBox="0 0 490 490"><path d="M460 459.96v-26.875l-402.601.04L56.875 30 30 30.027 30.551 460 460 459.96Z" fill="#7a8288"/><path d="M341.3208 373.4443c-53.3779 0-74.5808-61.9184-95.0868-121.7906-19.4236-56.7585-39.5441-115.4446-82.8396-115.4446-20.6394 1.2158-38.5803 14.8569-45.2674 34.414l-28.1272-9.445c.7562-2.224 18.8454-54.6234 73.3946-54.6234 64.4984 0 89.1412 71.986 110.9075 135.491 17.926 52.3251 34.844 101.7442 67.019 101.7442 20.6394-1.2158 38.5803-14.8569 45.2674-34.414l28.1123 9.445c-.7413 2.224-18.8305 54.6234-73.3798 54.6234Z" fill="#7a8288"/></svg>';
    const V_VALUE = '<svg clip-rule="evenodd" fill-rule="evenodd" stroke-linejoin="round" stroke-miterlimit="2" viewBox="0 0 490 490"><path d="M460 459.9596v-26.875l-402.6011.0404L56.875 30 30 30.0272 30.5511 460 460 459.9596Z" fill="#7a8288"/><path d="M164.822 222.652 74.555 352.456l25.143 17.487 72.995-104.936 143.753 97.54 101.844-169.8" fill="none" stroke="#7a8288" stroke-width="18"/></svg>';
    const V_DEMAND = '<svg viewBox="0 0 24 24"><path d="M12 3l8 7h-5v10h-6V10H4l8-7z" fill="#7a8288"/></svg>';

    function box(svg, label, val) {
        return (
            '<div class="d-flex value-stat-box bg-primary">' +
              '<div class="value_svg_container"><span class="value_svg">' + svg + '</span></div>' +
              '<div><div class="value-stat-header">' + label + '</div><div class="value-stat-data">' + val + '</div></div>' +
            '</div>'
        );
    }

    const valEl = document.getElementById("item_value_stats");
    if (valEl) {
        valEl.innerHTML =
            box(V_BEST, "Best Price", priceText) +
            box(V_RAP, "RAP", display(item.rap)) +
            box(V_VALUE, "Value", display(item.value ?? "Not Assigned")) +
            box(V_DEMAND, "Demand", display(item.demand ?? "Not Assigned"));
    }

    const ownEl = document.getElementById("item_ownership_stats");
    if (ownEl) {
        ownEl.innerHTML = [
            ["Total Copies", copiesText],
            ["Available Copies", display(stock)],
            ["Sales", display(sales)],
            ["Serial Count", display(item.serialCount ?? stock)],
            ["Favorites", display(item.favoriteCount ?? 0)],
            ["Sale Status", item.isForSale ? "For sale" : "Off sale"],
        ].map(([k, v]) => '<div class="ownership-stat-box bg-primary"><div class="value-stat-header">' + k + '</div><div class="value-stat-data">' + v + '</div></div>').join("");
    }

    const creator = item.creatorName || "Unknown creator";
    const ovEl = document.getElementById("item_overview");
    if (ovEl) {
        ovEl.textContent =
            name + " is a " + (isUnique ? "Limited Unique" : "Limited") + " Chrono " +
            assetType.toLowerCase() + " created by " + creator + ".";
    }
    const descEl = document.getElementById("item_description");
    if (descEl) descEl.textContent = item.description || "No description available.";
    const idValEl = document.getElementById("item_id_value");
    if (idValEl) idValEl.textContent = String(item.id);

    document.addEventListener("click", function (e) {
        const btn = e.target.closest("#item_copy_id, .copy-id-button");
        if (!btn) return;
        const text = String(item.id);
        const status = document.getElementById("item_copy_status");
        const done = () => { if (status) status.textContent = "Copied"; };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, done);
        } else {
            const t = document.createElement("textarea");
            t.value = text;
            document.body.appendChild(t);
            t.select();
            document.execCommand("copy");
            t.remove();
            done();
        }
    });

    // ─── Highstock dark chart — dynamic ────────────────────────────────────
    var _highstockLoading = false;
    var _highstockCallbacks = [];
    function loadHighstock(cb) {
        if (window.Highcharts) { cb(true); return; }
        _highstockCallbacks.push(cb);
        if (_highstockLoading) return;
        _highstockLoading = true;
        var sources = [
            "https://code.highcharts.com/stock/10.3.3/highstock.js",
            "https://cdn.jsdelivr.net/npm/highcharts@10.3.3/highstock.js"
        ];
        var idx = 0;
        function tryNext() {
            if (window.Highcharts) {
                _highstockLoading = false;
                var cbs = _highstockCallbacks.slice(); _highstockCallbacks = [];
                cbs.forEach(function (fn) { fn(true); });
                return;
            }
            if (idx >= sources.length) {
                _highstockLoading = false;
                var cbs2 = _highstockCallbacks.slice(); _highstockCallbacks = [];
                cbs2.forEach(function (fn) { fn(false); });
                return;
            }
            var s = document.createElement("script");
            s.src = sources[idx++];
            s.async = true;
            s.onload = function () {
                if (window.Highcharts) {
                    _highstockLoading = false;
                    var cbs3 = _highstockCallbacks.slice(); _highstockCallbacks = [];
                    cbs3.forEach(function (fn) { fn(true); });
                } else { tryNext(); }
            };
            s.onerror = function () { s.remove(); tryNext(); };
            document.head.appendChild(s);
        }
        tryNext();
    }

    function safeParseDate(str) {
        if (!str) return NaN;
        var s = String(str).replace(/(\.\d{3})\d+/, "$1");
        return Date.parse(s);
    }

    function toTsPoints(arr) {
        return (arr || []).map(function (p) {
            var ts = safeParseDate(p.date || p[0] || "");
            var val = Number(p.value != null ? p.value : p[1]);
            return [ts, val];
        }).filter(function (p) { return Number.isFinite(p[0]) && Number.isFinite(p[1]); })
          .sort(function (a, b) { return a[0] - b[0]; });
    }

    function normalizeVolume(volPts) {
        if (!volPts || volPts.length < 3) return (volPts || []).slice();
        var monotonic = true;
        for (var i = 1; i < volPts.length; i++) {
            if (volPts[i][1] + 1e-6 < volPts[i - 1][1]) { monotonic = false; break; }
        }
        if (!monotonic) return volPts.slice();
        var out = [[volPts[0][0], 0]];
        for (var j = 1; j < volPts.length; j++) {
            var delta = volPts[j][1] - volPts[j - 1][1];
            if (delta < 0) delta = 0;
            out.push([volPts[j][0], delta]);
        }
        return out;
    }

    function dayKey(ts) {
        var d = new Date(ts);
        return d.getUTCFullYear() + "-" + (d.getUTCMonth() + 1) + "-" + d.getUTCDate();
    }

    function findNearestDate(ts, unionDates) {
        if (!unionDates || !unionDates.length) return ts;
        var lo = 0, hi = unionDates.length - 1;
        while (lo <= hi) {
            var mid = (lo + hi) >> 1;
            if (unionDates[mid] === ts) return ts;
            if (unionDates[mid] < ts) lo = mid + 1; else hi = mid - 1;
        }
        var candidates = [];
        if (lo < unionDates.length) candidates.push(unionDates[lo]);
        if (hi >= 0) candidates.push(unionDates[hi]);
        if (!candidates.length) return ts;
        candidates.sort(function (a, b) { return Math.abs(a - ts) - Math.abs(b - ts); });
        return candidates[0];
    }

    function findLineValue(pts, ts) {
        if (!pts || !pts.length) return null;
        var tsDay = dayKey(ts);
        for (var i = 0; i < pts.length; i++) {
            if (dayKey(pts[i][0]) === tsDay) return pts[i][1];
        }
        for (var j = pts.length - 1; j >= 0; j--) {
            if (pts[j][0] <= ts) return pts[j][1];
        }
        return pts[0][1];
    }

    function findVolumeValue(volPts, ts) {
        if (!volPts || !volPts.length) return null;
        var tsDay = dayKey(ts);
        for (var i = 0; i < volPts.length; i++) {
            if (dayKey(volPts[i][0]) === tsDay) return volPts[i][1];
        }
        if (ts < volPts[0][0]) return null;
        return 0;
    }

    function extendLine(pts, startTs, endTs, startFallback, endFallback) {
        var arr = (pts || []).slice().sort(function (a, b) { return a[0] - b[0]; });
        if (!arr.length) {
            if (startFallback != null) arr.push([startTs, startFallback]);
            if (endFallback != null && endTs > startTs) arr.push([endTs, endFallback]);
            return arr;
        }
        if (arr[0][0] > startTs) {
            var sv = (arr[0][1] != null ? arr[0][1] : startFallback);
            if (sv != null) arr.unshift([startTs, sv]);
        }
        if (arr[arr.length - 1][0] < endTs - 12 * 3600 * 1000) {
            var ev = (arr[arr.length - 1][1] != null ? arr[arr.length - 1][1] : endFallback);
            if (ev != null) arr.push([endTs, ev]);
        }
        return arr;
    }

    function fmtNum2(v) {
        if (v === null || v === undefined || v === "") return "-";
        if (typeof v === "string") return v;
        var n = Number(v);
        return Number.isFinite(n) ? n.toLocaleString() : "-";
    }

    var chartPricePts = [];
    var chartVolPts = [];
    var chartRapPts = [];
    var chartBestPricePts = [];
    var chartUnionDates = [];
    var chartCreatedTs = Date.now() - 365 * 86400000;
    var chartEndTs = Date.now();


    function renderHtmlLegend(chart) {
        var legendEl = document.getElementById("item_chart_legend");
        if (!legendEl || !chart || !chart.series) return;
        legendEl.innerHTML = "";
        chart.series.forEach(function (s, idx) {
            var item = document.createElement("span");
            item.className = "rm-legend-item" + (s.visible ? "" : " off");
            item.title = "Click to toggle " + s.name;
            var marker = document.createElement("span");
            var color = s.color || "#6c757d";
            if (s.type === "column") {
                marker.className = "rm-legend-dot";
                marker.style.backgroundColor = color;
            } else {
                marker.className = "rm-legend-line";
                marker.style.backgroundColor = color;
            }
            var label = document.createElement("span");
            label.textContent = s.name;
            item.appendChild(marker);
            item.appendChild(label);
            item.addEventListener("click", function () {
                try {
                    s.setVisible(!s.visible, true);
                } catch (e) {}
                renderHtmlLegend(chart);
            });
            legendEl.appendChild(item);
        });
    }

    function renderRolimonsChart(activeTab) {
        var panel = document.getElementById("item_chart_panel");
        var msg = document.getElementById("item_chart_message");
        if (!panel) return;

        if (!window.Highcharts) {
            panel.style.display = "none";
            if (msg) { msg.style.display = "block"; msg.textContent = "Loading chart..."; }
            var _leg = document.getElementById("item_chart_legend"); if (_leg) _leg.innerHTML = "";
            loadHighstock(function (ok) {
                if (ok) {
                    panel.style.display = "block";
                    if (msg) msg.style.display = "none";
                    renderRolimonsChart(activeTab);
                } else if (msg) {
                    msg.textContent = "Chart library unavailable.";
                }
            });
            return;
        }
        panel.style.display = "block";
        if (msg) msg.style.display = "none";

        if (window._rmItemChart && window._rmItemChart.destroy) {
            try { window._rmItemChart.destroy(); } catch (e) {}
            window._rmItemChart = null;
        }

        var now = Date.now();
        var pricePtsRaw = toTsPoints(item.priceDataPoints);
        var volPtsRaw = toTsPoints(item.volumeDataPoints);
        var volPts = normalizeVolume(volPtsRaw);
        var rapPtsRaw = toTsPoints(item.rapDataPoints);
        var bestPricePtsRaw = toTsPoints(item.bestPriceDataPoints);

        var rawCreated = safeParseDate(item.createdAt || item.created_at || item.created || "");
        var allRawDates = [];
        [pricePtsRaw, volPtsRaw, rapPtsRaw, bestPricePtsRaw].forEach(function (arr) {
            arr.forEach(function (p) { allRawDates.push(p[0]); });
        });
        var earliestData = allRawDates.length ? Math.min.apply(null, allRawDates) : null;
        var createdTs = (Number.isFinite(rawCreated) && rawCreated > 0) ? rawCreated : (earliestData || (now - 365 * 86400000));
        if (earliestData && earliestData < createdTs) createdTs = earliestData;
        if (createdTs > now) createdTs = now - 365 * 86400000;

        var priceStartFallback = item.price != null ? Number(item.price) : (item.rap != null ? Number(item.rap) : (item.lowestPrice != null ? Number(item.lowestPrice) : 0));
        var priceEndFallback = item.rap != null ? Number(item.rap) : (item.lowestPrice != null ? Number(item.lowestPrice) : priceStartFallback);

        var pricePts = extendLine(pricePtsRaw, createdTs, now, priceStartFallback, priceEndFallback);
        var rapPts = extendLine(rapPtsRaw, createdTs, now, item.rap != null ? Number(item.rap) : priceEndFallback, item.rap != null ? Number(item.rap) : priceEndFallback);
        var bestPricePts = extendLine(bestPricePtsRaw, createdTs, now, item.lowestPrice != null ? Number(item.lowestPrice) : null, item.lowestPrice != null ? Number(item.lowestPrice) : null);
        var volPtsExt = volPts.slice();
        if (volPtsExt.length && volPtsExt[0][0] > createdTs) volPtsExt.unshift([createdTs, 0]);
        if (!volPtsExt.length) volPtsExt = [[createdTs, 0], [now, 0]];

        var sellersVal = item.sellers != null ? item.sellers : null;
        var favVal = item.favoriteCount != null ? item.favoriteCount : null;
        var sellersPts = sellersVal != null ? [[createdTs, sellersVal], [now, sellersVal]] : [];
        var favPts = favVal != null ? [[createdTs, favVal], [now, favVal]] : [];

        chartPricePts = pricePts;
        chartVolPts = volPtsExt;
        chartRapPts = rapPts;
        chartBestPricePts = bestPricePts;
        chartCreatedTs = createdTs;
        chartEndTs = now;

        var unionSet = new Set();
        [createdTs, now].forEach(function (t) { unionSet.add(t); });
        [pricePts, volPtsExt, rapPts, bestPricePts].forEach(function (arr) {
            arr.forEach(function (p) { unionSet.add(p[0]); });
        });
        chartUnionDates = Array.from(unionSet).sort(function (a, b) { return a - b; });

        var tab = activeTab || "history";
        var series;
        if (tab === "value") {
            series = [
                { name: "RAP", data: rapPts, color: "#00e676", lineWidth: 2, yAxis: 0, visible: true, findNearestPointBy: "x" },
                { name: "Best Price", data: bestPricePts, color: "#7a8288", lineWidth: 1, yAxis: 0, visible: false, findNearestPointBy: "x" }
            ];
        } else if (tab === "copies") {
            series = [
                { name: "Sales Volume", data: volPtsExt, color: "#e53935", type: "column", yAxis: 0, visible: true, findNearestPointBy: "x" }
            ];
        } else if (tab === "ownership") {
            series = [
                { name: "Favorites", data: favPts, color: "#7a8288", lineWidth: 1, yAxis: 0, visible: true, findNearestPointBy: "x" }
            ];
        } else if (tab === "hoarding") {
            series = [
                { name: "Sellers", data: sellersPts, color: "#7a8288", lineWidth: 1, yAxis: 0, visible: true, findNearestPointBy: "x" }
            ];
        } else {
            series = [
                { name: "Avg Daily Sales Price", data: pricePts, color: "#00e676", lineWidth: 2, yAxis: 0, visible: true, findNearestPointBy: "x" },
                { name: "Sales Volume", data: volPtsExt, color: "#e53935", type: "column", yAxis: 1, visible: true, findNearestPointBy: "x" },
                { name: "RAP", data: rapPts, color: "#6c757d", lineWidth: 1, yAxis: 0, visible: false, findNearestPointBy: "x" },
                { name: "Best Price", data: bestPricePts, color: "#6c757d", lineWidth: 1, yAxis: 0, visible: false, findNearestPointBy: "x" },
                { name: "Sellers", data: sellersPts, color: "#6c757d", lineWidth: 1, yAxis: 1, visible: false, findNearestPointBy: "x" },
                { name: "Favorites", data: favPts, color: "#6c757d", lineWidth: 1, yAxis: 1, visible: false, findNearestPointBy: "x" }
            ];
        }

        var chart = window.Highcharts.stockChart("item_chart_panel", {
            chart: {
                backgroundColor: "#30363c",
                borderColor: "#1e2226",
                borderWidth: 1,
                height: 380,
                spacing: [10, 10, 8, 10],
                style: { fontFamily: '"GothamSSm", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif' }
            },
            credits: { enabled: false },
            rangeSelector: {
                buttons: [
                    { type: "day", count: 1, text: "1d" },
                    { type: "day", count: 3, text: "3d" },
                    { type: "week", count: 1, text: "1w" },
                    { type: "month", count: 1, text: "1m" },
                    { type: "month", count: 3, text: "3m" },
                    { type: "month", count: 6, text: "6m" },
                    { type: "year", count: 1, text: "1y" },
                    { type: "all", text: "All" }
                ],
                selected: 7,
                inputEnabled: true,
                inputDateFormat: "%b %e, %Y",
                inputEditDateFormat: "%Y-%m-%d",
                inputBoxBorderColor: "#505860",
                inputBoxHeight: 24,
                buttonTheme: {
                    fill: "#3a4046",
                    stroke: "none",
                    r: 0,
                    style: { color: "#bcc2c7", fontSize: "11px", fontWeight: "normal" },
                    states: {
                        hover: { fill: "#4a525a", style: { color: "#fff" } },
                        select: { fill: "#000", style: { color: "#fff", fontWeight: "bold" } },
                        disabled: { style: { color: "#666" } }
                    }
                },
                inputStyle: { color: "#bcc2c7", backgroundColor: "#3a4046", border: "0", fontSize: "11px" },
                labelStyle: { color: "#bcc2c7", fontSize: "11px" },
                buttonSpacing: 4
            },
            navigator: {
                enabled: true,
                height: 34,
                maskFill: "rgba(0,132,221,0.18)",
                outlineColor: "#505860",
                outlineWidth: 1,
                handles: { backgroundColor: "#505860", borderColor: "#7a8288" },
                series: [{ type: "areaspline", color: "#6c757d", fillOpacity: 0.08 }],
                xAxis: { gridLineColor: "#3a4046", ordinal: false }
            },
            scrollbar: {
                enabled: true,
                barBackgroundColor: "#505860",
                barBorderColor: "#7a8288",
                buttonArrowColor: "#bcc2c7",
                rifleColor: "#bcc2c7",
                trackBackgroundColor: "#2a3036",
                trackBorderColor: "#1e2226"
            },
            xAxis: {
                ordinal: false,
                min: createdTs,
                max: now,
                gridLineColor: "#3a4046",
                lineColor: "#505860",
                tickColor: "#505860",
                crosshair: { width: 1, color: "#505860", dashStyle: "Solid" },
                labels: { style: { color: "#8b949c", fontSize: "11px" } },
                dateTimeLabelFormats: { day: "%e %b", week: "%e %b", month: "%b '%y", year: "%Y" }
            },
            yAxis: [
                {
                    gridLineColor: "#3a4046",
                    labels: { style: { color: "#8b949c", fontSize: "11px" } },
                    title: { text: null },
                    opposite: false
                },
                {
                    gridLineWidth: 0,
                    labels: { enabled: false },
                    title: { text: null },
                    opposite: true
                }
            ],
            tooltip: {
                backgroundColor: "#000",
                borderColor: "#333",
                style: { color: "#fff", fontSize: "12px", fontFamily: '"GothamSSm", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif' },
                shared: true,
                useHTML: true,
                padding: 10,
                snap: 1,
                formatter: function () {
                    var hoverTs = this.x;
                    var snapTs = findNearestDate(hoverTs, chartUnionDates);
                    if (!Number.isFinite(snapTs)) snapTs = hoverTs;
                    var dateStr = window.Highcharts.dateFormat("%b %e, %Y", snapTs);
                    var pVal = findLineValue(chartPricePts, snapTs);
                    var vVal = findVolumeValue(chartVolPts, snapTs);
                    var rVal = findLineValue(chartRapPts, snapTs);
                    var bVal = findLineValue(chartBestPricePts, snapTs);
                    var sVal = (item.sellers != null ? item.sellers : "-");
                    var fVal = (item.favoriteCount != null ? item.favoriteCount : "-");
                    function row(label, val, color) {
                        return '<div style="display:flex;justify-content:space-between;gap:12px;line-height:1.55;">' +
                            '<span style="color:' + color + ';">●</span>' +
                            '<span style="color:#bcc2c7;flex:1;text-align:left;">' + label + '</span>' +
                            '<span style="color:#fff;font-weight:600;">' + fmtNum2(val) + '</span>' +
                        '</div>';
                    }
                    return '<div style="min-width:220px;">' +
                        '<div style="font-weight:600;color:#fff;margin-bottom:4px;border-bottom:1px solid #333;padding-bottom:2px;">' + dateStr + '</div>' +
                        row("Avg Daily Sales Price", pVal, "#00e676") +
                        row("Sales Volume", vVal, "#e53935") +
                        row("RAP", rVal, "#6c757d") +
                        row("Best Price", bVal, "#6c757d") +
                        row("Sellers", sVal, "#6c757d") +
                        row("Favorites", fVal, "#6c757d") +
                    '</div>';
                }
            },
            legend: { enabled: false },
            plotOptions: {
                series: {
                    animation: false,
                    marker: { enabled: false },
                    states: { hover: { lineWidthPlus: 1 } }
                },
                column: { borderWidth: 0, pointWidth: 2 }
            },
            series: series
        });

        window._rmItemChart = chart;

        function applyAllRange() {
            if (!chart || !chart.xAxis || !chart.xAxis[0]) return;
            chart.xAxis[0].setExtremes(createdTs, now);
        }
        applyAllRange();

        var rButtons = panel.querySelectorAll(".highcharts-range-selector-buttons .highcharts-button, .highcharts-range-selector-buttons button");
        rButtons.forEach(function (btn) {
            if ((btn.textContent || "").trim().toLowerCase() === "all") {
                btn.addEventListener("click", function () { setTimeout(applyAllRange, 0); });
            }
        });
    }

    if (!window._rmChartResizeBound) {
        window._rmChartResizeBound = true;
        window.addEventListener("resize", function () {
            if (window._rmItemChart && window._rmItemChart.reflow) window._rmItemChart.reflow();
        });
    }

    var currentChartTab = "history";
    document.querySelectorAll(".rm-chart-tab").forEach(function (btn) {
        btn.addEventListener("click", function () {
            document.querySelectorAll(".rm-chart-tab").forEach(function (b) { b.classList.remove("active"); });
            btn.classList.add("active");
            currentChartTab = btn.getAttribute("data-chart-tab") || "history";
            renderRolimonsChart(currentChartTab);
        });
    });

    renderRolimonsChart("history");
})();
