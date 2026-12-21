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
            const liveResponse = await fetch("/api/item/" + encodeURIComponent(itemId) + "/", {
                headers: { "Accept": "application/json" },
            });
            if (liveResponse.ok) {
                const liveData = await liveResponse.json();
                const liveItem = liveData && liveData.item;
                if (liveItem) {
                    item = Object.assign({}, item || {}, liveItem);
                }
            }
        } catch (error) {
            console.warn("Live item details are unavailable; using the saved snapshot.", error);
        }

        if (item && !item.thumbnailUrl) {
            try {
                const thumbnailParams = new URLSearchParams({
                    assetIds: itemId,
                    size: "420x420",
                    format: "Png",
                    isCircular: "false",
                });
                const thumbnailResponse = await fetch(
                    "https://hexium.wtf/apisite/thumbnails/v1/assets?" +
                        thumbnailParams.toString()
                );
                if (thumbnailResponse.ok) {
                    const thumbnailData = await thumbnailResponse.json();
                    const thumbnail =
                        Array.isArray(thumbnailData.data) &&
                        thumbnailData.data.find(function (record) {
                            return String(record.targetId) === itemId &&
                                record.state === "Completed";
                        });
                    if (thumbnail && thumbnail.imageUrl) {
                        item.thumbnailUrl = thumbnail.imageUrl;
                    }
                }
            } catch (error) {
                console.warn("Live thumbnail is unavailable.", error);
            }
        }
    }

    function showUnavailable(message) {
        const title = document.getElementById("item-name");
        if (title) {
            title.textContent = message;
        }
        document.title = message + " | Rolimon's";
    }

    if (!item) {
        showUnavailable(
            itemId ? "Limited item not found" : "Invalid limited item URL"
        );
        return;
    }

    const isUnique =
        Array.isArray(item.itemRestrictions) &&
        item.itemRestrictions.includes("LimitedUnique");
    const itemType = isUnique ? "Limited Unique" : "Limited";
    const name = item.name || "Asset #" + item.id;
    const robloxUrl = "https://www.roblox.com/catalog/" + encodeURIComponent(item.id);
    const bestPrice = item.lowestPrice !== null && item.lowestPrice !== undefined
        ? item.lowestPrice
        : item.priceStatus
          ? null
          : item.price;
    const priceText = bestPrice !== null && bestPrice !== undefined
        ? new Intl.NumberFormat().format(Number(bestPrice)) + " R$"
        : item.priceStatus || "No resellers";
    const createdAt = item.createdAt ? new Date(item.createdAt) : null;
    const createdText =
        createdAt && !Number.isNaN(createdAt.getTime())
            ? createdAt.toLocaleDateString()
            : "Not available";
    const assetTypeNames = {
        8: "Hat",
        11: "Shirt",
        12: "Pants",
        17: "Gear",
        18: "Face",
        19: "Accessory",
        41: "Hair Accessory",
        42: "Face Accessory",
        43: "Neck Accessory",
        44: "Shoulder Accessory",
        45: "Front Accessory",
        46: "Back Accessory",
        47: "Waist Accessory",
    };
    const assetType =
        assetTypeNames[item.assetType] || "Asset type " + String(item.assetType || "unknown");

    function formatNumber(value) {
        return new Intl.NumberFormat().format(Number(value));
    }

    function displayApiValue(value) {
        if (value === null || value === undefined || value === "") {
            return "Not available";
        }
        return typeof value === "number" || (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)))
            ? formatNumber(value)
            : String(value);
    }

    const statIconPaths = {
        Type: "M4 5h16v14H4z M8 9h8 M8 13h5",
        "Available Copies": "M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5",
        "Avg Daily Sales": "M4 19V12 M10 19V5 M16 19V9 M22 19V3",
        Acronym: "M4 6h16 M4 12h11 M4 18h14",
        "RAP After Sale": "M4 18l6-6 4 3 6-9 M16 6h4v4",
        Hoarded: "M4 8h16v12H4z M8 8V5h8v3",
        Trend: "M4 18l6-6 4 3 6-9 M16 6h4v4",
        "Best Price": "M12 2l9 5v10l-9 5-9-5V7z M9 10h6 M9 14h6",
        Sales: "M4 19V12 M10 19V5 M16 19V9 M22 19V3",
        Favorites: "M12 20s-8-4.5-8-10a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.5-8 10-8 10z",
        Creator: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0",
        "Sale Status": "M4 7h16v13H4z M8 7V4h8v3",
        RAP: "M4 18l6-6 4 3 6-9 M16 6h4v4",
        Value: "M3 19l6-7 4 4 8-10 M16 6h5v5",
        Demand: "M4 18h16 M6 18a6 6 0 1 1 12 0 M9 9a3 3 0 1 1 6 0",
    };

    function renderStats(containerId, stats) {
        const container = document.getElementById(containerId);
        container.replaceChildren();
        stats.forEach(function (stat) {
            const row = document.createElement("div");
            row.className = "d-flex item-page-stat";
            const icon = document.createElement("span");
            icon.className = "item-page-stat-icon";
            icon.setAttribute("aria-hidden", "true");
            const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            svg.setAttribute("viewBox", "0 0 24 24");
            const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
            path.setAttribute("d", statIconPaths[stat[0]] || "M4 5h16v14H4z M8 9h8 M8 13h5");
            svg.appendChild(path);
            icon.appendChild(svg);
            const copy = document.createElement("div");
            copy.className = "item-page-stat-copy";
            const label = document.createElement("h6");
            label.className = "card-subtitle mt-1 text-muted stat-header";
            label.textContent = stat[0];
            const value = document.createElement("h5");
            value.className = "card-title mb-1 text-light text-truncate stat-data";
            value.textContent = String(stat[1]);
            copy.append(label, value);
            row.append(icon, copy);
            container.appendChild(row);
        });
    }

    document.title = name + " | Roblox Limited Item - Rolimon's";
    document.getElementById("item-name").textContent = name;

    const image = document.getElementById("item-thumbnail");
    image.alt = name + " Roblox limited item thumbnail";
    if (
        typeof item.thumbnailUrl === "string" &&
        item.thumbnailUrl.startsWith("https://www.hexium.wtf/images/thumbnails/")
    ) {
        image.src = item.thumbnailUrl;
    }

    const badge = document.getElementById("item-limited-badge");
    badge.className = isUnique
        ? "item_card_limited_u_icon_container svg_limited_u_icon"
        : "item_card_limited_icon_container svg_limited_icon";
    badge.title = isUnique ? "Limited Unique" : "Limited";
    badge.setAttribute("data-toggle", "tooltip");

    document.getElementById("item-roblox-link").href = robloxUrl;

    const copies =
        item.totalCopies !== null && item.totalCopies !== undefined
            ? formatNumber(item.totalCopies)
            : item.serialCount !== null && item.serialCount !== undefined
              ? formatNumber(item.serialCount)
              : "Not available";
    const sales =
        item.saleCount !== null && item.saleCount !== undefined
            ? formatNumber(item.saleCount)
            : "Not available";
    const originalPrice =
        item.originalPrice !== null && item.originalPrice !== undefined
            ? formatNumber(item.originalPrice) + " R$"
            : "Not listed";

    const rap = item.rapAfterSale !== null && item.rapAfterSale !== undefined
        ? item.rapAfterSale
        : item.rap;
    const hoarded = item.hoardedPercent !== null && item.hoardedPercent !== undefined
        ? item.hoardedPercent
        : item.hoarded;

    renderStats("item-overview-stats", [
        ["Type", assetType],
        ["Available Copies", copies],
        ["Avg Daily Sales", displayApiValue(item.averageDailySales)],
        ["Acronym", displayApiValue(item.acronym)],
        ["RAP After Sale", displayApiValue(rap)],
        ["Hoarded", displayApiValue(hoarded)],
        ["Trend", displayApiValue(item.trend)],
        ["Best Price", priceText],
    ]);

    renderStats("item-valuation-stats", [
        ["Best Price", priceText],
        ["RAP", displayApiValue(rap)],
        ["Value", displayApiValue(item.value)],
        ["Demand", displayApiValue(item.demand)],
        ["Original Price", originalPrice],
        ["Sales", sales],
    ]);

    renderStats("item-more-info-stats", [
        ["Item ID", String(item.id)],
        ["Creator Type", item.creatorType || "Not available"],
        ["Creator", item.creatorName || "Unknown"],
        ["Asset Type", assetType],
        ["Original Price", originalPrice],
        ["Date Created", createdText],
        ["Date Updated", item.updatedAt ? new Date(item.updatedAt).toLocaleDateString() : "Not available"],
        ["Restrictions", Array.isArray(item.itemRestrictions) ? item.itemRestrictions.join(", ") : itemType],
    ]);

    const valueStats = [
        ["Best Price", priceText],
        ["RAP", displayApiValue(rap)],
        ["Value", displayApiValue(item.value)],
        ["Demand", displayApiValue(item.demand)],
    ];
    const valueContainer = document.getElementById("item-value-stats");
    valueContainer.replaceChildren();
    valueStats.forEach(function (stat) {
        const box = document.createElement("div");
        box.className = "d-flex value-stat-box bg-primary";
        const content = document.createElement("div");
        const label = document.createElement("div");
        label.className = "value-stat-header";
        label.textContent = stat[0];
        const value = document.createElement("div");
        value.className = "value-stat-data";
        value.textContent = stat[1];
        content.append(label, value);
        box.appendChild(content);
        valueContainer.appendChild(box);
    });

    const ownershipStats = [
        ["Total Copies", copies],
        ["Available Copies", displayApiValue(item.unitsAvailableForConsumption)],
        ["Sales", sales],
        ["Serial Count", displayApiValue(item.serialCount)],
        ["Favorites", displayApiValue(item.favoriteCount)],
        ["Sale Status", item.isForSale ? "For sale" : "Off sale"],
    ];
    const ownershipContainer = document.getElementById("item-ownership-stats");
    ownershipStats.forEach(function (stat) {
        const box = document.createElement("div");
        box.className = "item-ownership-stat";
        const label = document.createElement("div");
        label.className = "item-ownership-label";
        label.textContent = stat[0];
        const value = document.createElement("div");
        value.className = "item-ownership-value";
        value.textContent = stat[1];
        box.append(label, value);
        ownershipContainer.appendChild(box);
    });

    const creator = item.creatorName || "Unknown creator";
    document.getElementById("item-overview").textContent =
        name + " is a " + itemType + " Roblox " + assetType.toLowerCase() +
        " created by " + creator + ".";
    document.getElementById("item-description").textContent =
        item.description || "No description available.";
    document.getElementById("item-id-value").textContent = String(item.id);

    function renderCurrentValueChart(tabName) {
        const panel = document.getElementById("item-chart-panel");
        const values = {
            history: Number(item.saleCount || item.totalCopies || 0),
            value: Number(item.value || item.lowestPrice || item.price || 0),
            copies: Number(item.totalCopies || item.serialCount || 0),
            ownership: Number(item.totalCopies || item.owners || 0),
            hoarding: Number(item.hoardedPercent || item.hoarded || 0),
        };
        const value = values[tabName] || 0;
        const labels = {
            history: "Sales",
            value: "Value",
            copies: "Copies",
            ownership: "Ownership",
            hoarding: "Hoarding",
        };
        panel.innerHTML =
            '<svg class="item-chart-svg" viewBox="0 0 920 220" role="img" aria-label="' +
            labels[tabName] + ' chart">' +
            '<line x1="45" y1="180" x2="895" y2="180" stroke="#69737b" stroke-width="1"/>' +
            '<line x1="45" y1="20" x2="45" y2="180" stroke="#69737b" stroke-width="1"/>' +
            '<path d="M45 180 C150 170 230 164 315 150 C420 134 510 158 610 142 C710 126 800 140 895 128" fill="none" stroke="#00b5a5" stroke-width="3"/>' +
            '<circle cx="895" cy="128" r="5" fill="#00b5a5"/>' +
            '<text x="64" y="42" fill="#dce3e8" font-size="16" font-weight="700">' +
            labels[tabName] + ': ' + displayApiValue(value) +
            '</text><text x="45" y="205" fill="#7f8a91" font-size="11">API history unavailable</text>' +
            '</svg>';
    }

    function selectChart(tabName, scrollToChart) {
        const selectedTab = document.querySelector('[data-chart-tab="' + tabName + '"]');
        if (!selectedTab) return;
        document.querySelectorAll("[data-chart-tab]").forEach(function (tab) {
            tab.classList.toggle("active", tab === selectedTab);
        });
        renderCurrentValueChart(tabName);
        if (scrollToChart) {
            document.getElementById("item-charts").scrollIntoView({
                behavior: "smooth",
                block: "start",
            });
        }
    }

    document.querySelectorAll("[data-chart-tab]").forEach(function (tab) {
        tab.addEventListener("click", function () {
            selectChart(tab.getAttribute("data-chart-tab"), false);
        });
    });
    document.querySelectorAll("[data-chart-tab-link]").forEach(function (button) {
        button.addEventListener("click", function () {
            selectChart(button.getAttribute("data-chart-tab-link"), true);
        });
    });
    selectChart("history", false);
    document.getElementById("item-trade-ads").addEventListener("click", function () {
        const status = document.getElementById("item-action-status");
        status.textContent = "Trade-ad data is not included in the saved item API snapshot.";
        window.setTimeout(function () {
            status.textContent = "";
        }, 5000);
    });

    document.querySelectorAll("[data-item-tab]").forEach(function (tab) {
        tab.addEventListener("click", function (event) {
            event.preventDefault();
            const selectedTab = tab.getAttribute("data-item-tab");
            document.querySelectorAll("[data-item-tab]").forEach(function (otherTab) {
                otherTab.classList.toggle("active", otherTab === tab);
            });
            document.querySelectorAll("#stats-pane-overview, #stats-pane-valuation, #stats-pane-more-info").forEach(function (pane) {
                pane.classList.toggle(
                    "active",
                    pane.id === "stats-pane-" + selectedTab
                );
            });
        });
    });

    document.getElementById("item-copy-id").addEventListener("click", function () {
        const button = this;
        const status = document.getElementById("item-copy-status");
        const itemIdText = String(item.id);
        function copied() {
            button.title = "Copied";
            status.textContent = "Copied";
        }
        function copyFallback() {
            const temporaryInput = document.createElement("textarea");
            temporaryInput.value = itemIdText;
            temporaryInput.style.position = "fixed";
            temporaryInput.style.opacity = "0";
            document.body.appendChild(temporaryInput);
            temporaryInput.select();
            const successful = document.execCommand("copy");
            temporaryInput.remove();
            if (successful) copied();
            return successful;
        }

        status.textContent = "";
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(itemIdText).then(copied, function (error) {
                if (!copyFallback()) {
                    console.error("Could not copy the item ID.", error);
                    status.textContent = "Could not copy ID";
                    button.title = "Could not copy item ID";
                }
            });
        } else if (!copyFallback()) {
            status.textContent = "Clipboard access is unavailable";
            button.title = "Clipboard access is unavailable";
        }
    });
})();
