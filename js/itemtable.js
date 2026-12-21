(function () {
    "use strict";

    const snapshot = window.HEXIUM_LIMITED_ITEM_SNAPSHOT;
    const result = snapshot && snapshot.apis && snapshot.apis.hexium_limited_items;
    const items = result && Array.isArray(result.items) ? result.items : null;
    const searchInput = document.getElementById("itemtable-search");
    const minPriceInput = document.getElementById("itemtable-price-min");
    const maxPriceInput = document.getElementById("itemtable-price-max");
    const pageSizeInput = document.getElementById("itemtable-page-size");
    const tableHead = document.getElementById("itemtable-head");
    const tableBody = document.getElementById("itemtable-body");
    const summary = document.getElementById("itemtable-summary");
    const pageSummary = document.getElementById("itemtable-page-summary");
    const pagination = document.getElementById("itemtable-pagination");

    const columns = [
        { key: "name", label: "Item", align: "left", value: function (item) { return item.name || ""; } },
        { key: "assetType", label: "Type", value: function (item) { return assetType(item.assetType); } },
        { key: "bestPrice", label: "Best Price", numeric: true, value: bestPrice },
        { key: "rap", label: "RAP", numeric: true, value: function (item) { return numeric(item.rapAfterSale) ?? numeric(item.rap); } },
        { key: "value", label: "Value", numeric: true, value: function (item) { return numeric(item.value) ?? numeric(item.estimatedValue); } },
        { key: "available", label: "Available", numeric: true, value: function (item) { return numeric(item.unitsAvailableForConsumption); } },
        { key: "copies", label: "Total Copies", numeric: true, value: function (item) { return numeric(item.totalCopies) ?? numeric(item.serialCount); } },
        { key: "sales", label: "Sales", numeric: true, value: function (item) { return numeric(item.saleCount); } },
        { key: "favorites", label: "Favorites", numeric: true, value: function (item) { return numeric(item.favoriteCount); } },
        { key: "createdAt", label: "Created", value: function (item) { return timestamp(item.createdAt); } },
    ];
    const assetTypes = {
        8: "Hat", 11: "Shirt", 12: "Pants", 17: "Gear", 18: "Face",
        19: "Accessory", 41: "Hair", 42: "Face", 43: "Neck", 44: "Shoulder",
        45: "Front", 46: "Back", 47: "Waist",
    };
    const numberFormatter = new Intl.NumberFormat();
    let sortKey = "bestPrice";
    let sortDescending = true;
    let currentPage = 1;

    function numeric(value) {
        if (value === null || value === undefined || value === "") return null;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    function bestPrice(item) {
        const lowest = numeric(item.lowestPrice);
        if (lowest !== null) return lowest;
        if (item.priceStatus) return null;
        return numeric(item.price);
    }

    function assetType(type) {
        return assetTypes[type] || "Asset";
    }

    function timestamp(value) {
        if (!value) return null;
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    function formatNumber(value) {
        return value === null || value === undefined ? "—" : numberFormatter.format(value);
    }

    function formatDate(value) {
        if (!value) return "—";
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString();
    }

    function drawHeader() {
        tableHead.replaceChildren();
        columns.forEach(function (column) {
            const th = document.createElement("th");
            th.scope = "col";
            if (column.align === "left") th.style.textAlign = "left";
            const button = document.createElement("button");
            button.className = "itemtable-sort-button";
            button.type = "button";
            button.textContent = column.label;
            button.setAttribute("aria-label", "Sort by " + column.label);
            if (sortKey === column.key) {
                button.setAttribute("aria-sort", sortDescending ? "descending" : "ascending");
            }
            const mark = document.createElement("span");
            mark.className = "itemtable-sort-mark";
            mark.textContent = sortKey === column.key ? (sortDescending ? "▼" : "▲") : "↕";
            mark.setAttribute("aria-hidden", "true");
            button.appendChild(mark);
            button.addEventListener("click", function () {
                if (sortKey === column.key) {
                    sortDescending = !sortDescending;
                } else {
                    sortKey = column.key;
                    sortDescending = column.numeric;
                }
                currentPage = 1;
                render();
            });
            th.appendChild(button);
            tableHead.appendChild(th);
        });
    }

    function filteredItems() {
        const query = searchInput.value.trim().toLocaleLowerCase();
        const minPrice = numeric(minPriceInput.value);
        const maxPrice = numeric(maxPriceInput.value);
        return items.filter(function (item) {
            const searchText = [item.name, item.id, item.creatorName, assetType(item.assetType)]
                .join(" ").toLocaleLowerCase();
            if (query && !searchText.includes(query)) return false;
            const price = bestPrice(item);
            if (minPrice !== null && (price === null || price < minPrice)) return false;
            if (maxPrice !== null && (price === null || price > maxPrice)) return false;
            return true;
        }).sort(function (a, b) {
            const column = columns.find(function (entry) { return entry.key === sortKey; });
            const left = column.value(a);
            const right = column.value(b);
            if (left === null || left === undefined) return right === null || right === undefined ? 0 : 1;
            if (right === null || right === undefined) return -1;
            let comparison;
            if (typeof left === "number" && typeof right === "number") {
                comparison = left - right;
            } else {
                comparison = String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" });
            }
            return sortDescending ? -comparison : comparison;
        });
    }

    function createCell(item, column) {
        const td = document.createElement("td");
        if (column.key === "name") {
            const wrapper = document.createElement("div");
            wrapper.className = "itemtable-name-cell";
            const image = document.createElement("img");
            image.className = "itemtable-thumb";
            image.loading = "lazy";
            image.decoding = "async";
            image.alt = "";
            image.src = typeof item.thumbnailUrl === "string" &&
                item.thumbnailUrl.startsWith("https://www.hexium.wtf/images/thumbnails/")
                ? item.thumbnailUrl
                : "/img/transparent-square-110.png";
            const link = document.createElement("a");
            link.className = "itemtable-item-link";
            link.href = "/item/" + encodeURIComponent(item.id) + "/";
            link.textContent = item.name || "Asset #" + item.id;
            link.title = item.name || "";
            wrapper.append(image, link);
            td.appendChild(wrapper);
            return td;
        }

        const value = column.value(item);
        td.textContent = column.key === "createdAt"
            ? formatDate(item.createdAt)
            : column.numeric
              ? formatNumber(value)
              : value === null || value === undefined || value === ""
                ? "—"
                : String(value);
        if (column.key === "bestPrice") td.className = "itemtable-price";
        if (column.key === "assetType") td.className = "itemtable-type";
        return td;
    }

    function drawPagination(totalPages, totalItems, startIndex, visibleCount) {
        pagination.replaceChildren();
        const previous = document.createElement("button");
        previous.type = "button";
        previous.textContent = "‹";
        previous.setAttribute("aria-label", "Previous page");
        previous.disabled = currentPage <= 1;
        previous.addEventListener("click", function () {
            currentPage -= 1;
            render();
        });
        const next = document.createElement("button");
        next.type = "button";
        next.textContent = "›";
        next.setAttribute("aria-label", "Next page");
        next.disabled = currentPage >= totalPages;
        next.addEventListener("click", function () {
            currentPage += 1;
            render();
        });
        const pageInput = document.createElement("input");
        pageInput.type = "number";
        pageInput.min = "1";
        pageInput.max = String(totalPages);
        pageInput.value = String(currentPage);
        pageInput.setAttribute("aria-label", "Go to page");
        pageInput.addEventListener("change", function () {
            const requested = Number(pageInput.value);
            if (!Number.isInteger(requested) || requested < 1 || requested > totalPages) {
                pageInput.value = String(currentPage);
                return;
            }
            currentPage = requested;
            render();
        });
        pageInput.addEventListener("keydown", function (event) {
            if (event.key === "Enter") pageInput.dispatchEvent(new Event("change"));
        });
        pagination.append(previous, pageInput, document.createTextNode(" / " + totalPages), next);
        const first = totalItems ? startIndex + 1 : 0;
        pageSummary.textContent =
            "Showing " + first.toLocaleString() + "–" +
            (startIndex + visibleCount).toLocaleString() + " of " +
            totalItems.toLocaleString() + " items";
    }

    function render() {
        const matches = filteredItems();
        const pageSize = pageSizeInput.value === "all"
            ? Math.max(matches.length, 1)
            : Number(pageSizeInput.value);
        const totalPages = Math.max(1, Math.ceil(matches.length / pageSize));
        currentPage = Math.min(Math.max(currentPage, 1), totalPages);
        const startIndex = (currentPage - 1) * pageSize;
        const pageItems = matches.slice(startIndex, startIndex + pageSize);

        tableBody.replaceChildren();
        if (!pageItems.length) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");
            cell.className = "itemtable-empty";
            cell.colSpan = columns.length;
            cell.textContent = "No items match these filters.";
            row.appendChild(cell);
            tableBody.appendChild(row);
        } else {
            pageItems.forEach(function (item) {
                const row = document.createElement("tr");
                columns.forEach(function (column) {
                    row.appendChild(createCell(item, column));
                });
                tableBody.appendChild(row);
            });
        }

        summary.textContent = matches.length.toLocaleString() + " items";
        drawHeader();
        drawPagination(totalPages, matches.length, startIndex, pageItems.length);
    }

    if (!items) {
        console.error("The bundled limited-item API snapshot is missing or invalid.");
        summary.textContent = "Limited items could not be loaded.";
        return;
    }

    const fetchedAt = snapshot.fetched_at ? new Date(snapshot.fetched_at) : null;
    if (fetchedAt && !Number.isNaN(fetchedAt.getTime())) {
        document.getElementById("itemtable-updated").textContent =
            "Data updated " + fetchedAt.toLocaleDateString();
    }
    drawHeader();
    [searchInput, minPriceInput, maxPriceInput].forEach(function (input) {
        input.addEventListener("input", function () {
            currentPage = 1;
            render();
        });
    });
    pageSizeInput.addEventListener("change", function () {
        currentPage = 1;
        render();
    });
    render();
})();
