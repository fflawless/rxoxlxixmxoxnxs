(function () {
    "use strict";

    const snapshot = window.HEXIUM_LIMITED_ITEM_SNAPSHOT;
    const result = snapshot && snapshot.apis && snapshot.apis.hexium_limited_items;
    const searchInput = document.getElementById("catalog-search");
    const resultCount = document.getElementById("catalog-result-count");
    const resultsContainer = document.getElementById("catalog-results");
    const pageSize = 30;
    const selectedTypes = new Set();
    let sortBy = "highest-value";
    let currentPage = 1;

    if (!result || !Array.isArray(result.items)) {
        console.error("The bundled limited-item API snapshot is missing or invalid.");
        resultCount.textContent = "Limited items could not be loaded.";
        return;
    }

    const items = result.items.slice();

    function parseNumber(value) {
        if (value === "" || value === null || value === undefined) return null;
        const number = Number(value);
        return Number.isFinite(number) && number >= 0 ? number : null;
    }

    function itemPrice(item) {
        const price = parseNumber(item.lowestPrice);
        if (price !== null) return price;
        if (item.priceStatus) return null;
        return parseNumber(item.price);
    }

    function itemRap(item) {
        return parseNumber(item.rap) ?? parseNumber(item.recentAveragePrice);
    }

    function itemValue(item) {
        return parseNumber(item.value) ?? parseNumber(item.estimatedValue);
    }

    function availableCopies(item) {
        return parseNumber(item.unitsAvailableForConsumption);
    }

    const hasValueData = items.some(function (item) { return itemValue(item) !== null; });
    const hasRapData = items.some(function (item) { return itemRap(item) !== null; });
    const hasAvailableCopyData = items.some(function (item) { return availableCopies(item) !== null; });

    function itemPremium(item) {
        return parseNumber(item.premium) ?? parseNumber(item.premiumPercentage);
    }

    function updateMetricFilterAvailability() {
        ["lowest-value", "highest-value"].forEach(function (sort) {
            const option = document.querySelector('[data-sort="' + sort + '"]');
            if (option) {
                option.disabled = !hasValueData;
                if (!hasValueData) {
                    option.title = "Value data is missing; Highest Value falls back to Best Price.";
                }
            }
        });
        ["lowest-rap", "highest-rap"].forEach(function (sort) {
            const option = document.querySelector('[data-sort="' + sort + '"]');
            if (option) option.disabled = !hasRapData;
        });
        ["least-copies", "most-copies"].forEach(function (sort) {
            const option = document.querySelector('[data-sort="' + sort + '"]');
            if (option) option.disabled = !hasAvailableCopyData;
        });
        document.getElementById("filter-value-min").disabled = !hasValueData;
        document.getElementById("filter-value-max").disabled = !hasValueData;
        document.getElementById("filter-rap-min").disabled = !hasRapData;
        document.getElementById("filter-rap-max").disabled = !hasRapData;
        document.getElementById("filter-available-copies-min").disabled = !hasAvailableCopyData;
        document.getElementById("filter-available-copies-max").disabled = !hasAvailableCopyData;
    }

    function metricText(value) {
        return value === null ? "-" : value.toLocaleString();
    }

    function compareNullable(a, b, descending) {
        if (a === null && b !== null) return 1;
        if (a !== null && b === null) return -1;
        if (a === null && b === null) return 0;
        if (a === b) return 0;
        return descending ? b - a : a - b;
    }

    function compareItems(a, b) {
        let comparison = 0;
        if (sortBy === "newest") {
            const dateA = Date.parse(a.createdAt || "");
            const dateB = Date.parse(b.createdAt || "");
            const validA = Number.isFinite(dateA);
            const validB = Number.isFinite(dateB);
            if (!validA && validB) return 1;
            if (validA && !validB) return -1;
            if (validA && validB && dateA !== dateB) return dateB - dateA;
        } else if (sortBy === "highest-value" || sortBy === "lowest-value") {
            const valueA = itemValue(a) ?? itemPrice(a);
            const valueB = itemValue(b) ?? itemPrice(b);
            comparison = compareNullable(valueA, valueB, sortBy === "highest-value");
        } else if (sortBy === "lowest-rap" || sortBy === "highest-rap") {
            comparison = compareNullable(itemRap(a), itemRap(b), sortBy === "highest-rap");
        } else if (sortBy === "lowest-price" || sortBy === "highest-price") {
            comparison = compareNullable(itemPrice(a), itemPrice(b), sortBy === "highest-price");
        } else if (sortBy === "least-copies" || sortBy === "most-copies") {
            comparison = compareNullable(availableCopies(a), availableCopies(b), sortBy === "most-copies");
        }
        return comparison || String(a.name || "").localeCompare(String(b.name || ""));
    }

    function itemUrl(item) {
        return "/item/" + encodeURIComponent(item.id) + "/";
    }

    function formatPrice(item) {
        const price = itemPrice(item);
        return price === null ? "-" : price.toLocaleString();
    }

    function createStat(item, label, value, creator) {
        const row = document.createElement("a");
        row.className = "gen_items_slider_stat_row";
        row.href = itemUrl(item);

        const heading = document.createElement("div");
        heading.className = "gen_items_slider_stat_header";
        heading.textContent = label;

        const data = document.createElement("div");
        data.className = "gen_items_slider_stat_data";
        data.textContent = value;
        if (creator) data.style.color = "#89b7d4";

        row.append(heading, data);
        return row;
    }

    function createCard(item) {
        const wrapper = document.createElement("div");
        wrapper.className = "catalog-item";
        wrapper.setAttribute("role", "listitem");

        const card = document.createElement("div");
        card.className = "gen_items_slider_card shift_up_sm";
        const container = document.createElement("div");
        container.className = "gen_items_slider_card_container shadow_sm_25";

        const titleContainer = document.createElement("div");
        titleContainer.className = "gen_items_slider_title_container";
        const title = document.createElement("a");
        title.className = "gen_items_slider_title";
        title.href = itemUrl(item);
        title.title = item.name || "Limited item";
        title.textContent = item.name || "Limited item";
        titleContainer.appendChild(title);

        const imageLink = document.createElement("a");
        imageLink.href = itemUrl(item);
        const imageContainer = document.createElement("div");
        imageContainer.className = "gen_items_slider_main_image_container position-relative";
        const image = document.createElement("img");
        image.className = "gen_items_slider_card_main_image";
        image.alt = item.name || "Limited item";
        image.loading = "lazy";
        image.decoding = "async";
        image.width = 110;
        image.height = 110;
        image.src = typeof item.thumbnailUrl === "string" &&
            item.thumbnailUrl.startsWith("https://www.hexium.wtf/images/thumbnails/")
            ? item.thumbnailUrl
            : "/img/transparent-square-110.png";
        imageContainer.appendChild(image);

        imageLink.appendChild(imageContainer);

        const info = document.createElement("div");
        info.className = "gen_items_slider_info_section";
        info.append(
            createStat(item, "Price", formatPrice(item), false),
            createStat(item, "RAP", metricText(itemRap(item)), false),
            createStat(item, "Value", metricText(itemValue(item)), false),
            createStat(item, "Available", metricText(availableCopies(item)), false),
            createStat(item, "Premium", metricText(itemPremium(item)), false)
        );
        container.append(titleContainer, imageLink, info);
        card.appendChild(container);
        wrapper.appendChild(card);
        return wrapper;
    }

    function readRange(minId, maxId) {
        return {
            min: parseNumber(document.getElementById(minId).value),
            max: parseNumber(document.getElementById(maxId).value),
        };
    }

    function withinRange(value, range) {
        if (range.min === null && range.max === null) return true;
        if (value === null) return false;
        if (range.min !== null && value < range.min) return false;
        return range.max === null || value <= range.max;
    }

    function getFilteredItems() {
        const query = searchInput.value.trim().toLocaleLowerCase();
        const valueRange = readRange("filter-value-min", "filter-value-max");
        const rapRange = readRange("filter-rap-min", "filter-rap-max");
        const priceRange = readRange("filter-best-price-min", "filter-best-price-max");
        const copiesRange = readRange("filter-available-copies-min", "filter-available-copies-max");

        return items.filter(function (item) {
            const searchableText = [item.name || "", item.id || "", item.creatorName || ""]
                .join(" ")
                .toLocaleLowerCase();
            if (query && !searchableText.includes(query)) return false;
            if (selectedTypes.size && !selectedTypes.has(String(item.assetType))) return false;
            if (!withinRange(itemValue(item), valueRange)) return false;
            if (!withinRange(itemRap(item), rapRange)) return false;
            if (!withinRange(itemPrice(item), priceRange)) return false;
            if (!withinRange(availableCopies(item), copiesRange)) return false;
            return true;
        }).sort(compareItems);
    }

    function renderPagination(container, totalPages) {
        container.replaceChildren();
        if (totalPages <= 1) return;

        function addPageButton(label, page, disabled, active) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = label;
            button.disabled = disabled;
            if (active) button.classList.add("active");
            if (active) button.setAttribute("aria-current", "page");
            button.addEventListener("click", function () {
                currentPage = page;
                render();
            });
            container.appendChild(button);
        }

        function addArrowButton(direction, page, disabled, label) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "catalog-pagination-arrow";
            button.disabled = disabled;
            button.setAttribute("aria-label", label);
            button.innerHTML = direction === "previous"
                ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>'
                : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
            button.addEventListener("click", function () {
                currentPage = page;
                render();
            });
            container.appendChild(button);
        }

        addArrowButton("previous", Math.max(1, currentPage - 1), currentPage === 1, "Previous page");
        let visiblePages;
        if (totalPages <= 7) {
            visiblePages = Array.from({ length: totalPages }, function (_, index) { return index + 1; });
        } else if (currentPage <= 5) {
            visiblePages = [1, 2, 3, 4, 5, "ellipsis", totalPages];
        } else if (currentPage >= totalPages - 4) {
            visiblePages = [1, "ellipsis", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
        } else {
            visiblePages = [1, "ellipsis", currentPage - 1, currentPage, currentPage + 1, "ellipsis", totalPages];
        }
        visiblePages.forEach(function (page) {
            if (page === "ellipsis") {
                const jumpButton = document.createElement("button");
                jumpButton.type = "button";
                jumpButton.textContent = "\u2026";
                jumpButton.title = "Choose a page";
                jumpButton.setAttribute("aria-label", "Choose a page");
                jumpButton.addEventListener("click", function () {
                    const picker = document.createElement("input");
                    picker.className = "catalog-page-picker";
                    picker.type = "number";
                    picker.min = "1";
                    picker.max = String(totalPages);
                    picker.step = "1";
                    picker.value = String(currentPage);
                    picker.title = "Enter a page number";
                    picker.setAttribute("aria-label", "Go to page");
                    picker.addEventListener("keydown", function (event) {
                        if (event.key === "Enter") {
                            event.preventDefault();
                            goToEnteredPage();
                        } else if (event.key === "Escape") {
                            renderPagination(container, totalPages);
                        }
                    });
                    picker.addEventListener("change", goToEnteredPage);
                    function goToEnteredPage() {
                        const requestedPage = Number(picker.value);
                        if (!Number.isInteger(requestedPage) || requestedPage < 1 || requestedPage > totalPages) {
                            picker.value = String(currentPage);
                            return;
                        }
                        currentPage = requestedPage;
                        render();
                    }
                    jumpButton.replaceWith(picker);
                    picker.focus();
                    picker.select();
                });
                container.appendChild(jumpButton);
            } else {
                addPageButton(String(page), page, false, page === currentPage);
            }
        });
        addArrowButton("next", Math.min(totalPages, currentPage + 1), currentPage === totalPages, "Next page");
    }

    function render() {
        const matches = getFilteredItems();
        const totalPages = Math.max(1, Math.ceil(matches.length / pageSize));
        currentPage = Math.min(currentPage, totalPages);
        const start = (currentPage - 1) * pageSize;
        const visibleItems = matches.slice(start, start + pageSize);

        resultCount.textContent = matches.length
            ? "Showing " + (start + 1).toLocaleString() + "-" + (start + visibleItems.length).toLocaleString() +
              " of " + matches.length.toLocaleString() + " limited items"
            : "No limited items match these filters.";
        resultsContainer.replaceChildren();
        visibleItems.forEach(function (item) {
            resultsContainer.appendChild(createCard(item));
        });
        renderPagination(document.getElementById("catalog-pagination-top"), totalPages);
        renderPagination(document.getElementById("catalog-pagination-bottom"), totalPages);
    }

    document.querySelectorAll("[data-filter-toggle]").forEach(function (button) {
        button.addEventListener("click", function () {
            const panel = document.getElementById(button.getAttribute("data-filter-toggle"));
            const expanded = !panel.classList.contains("show");
            panel.classList.toggle("show", expanded);
            button.setAttribute("aria-expanded", String(expanded));
        });
    });

    const sortButton = document.getElementById("catalog-sort-toggle");
    const sortMenu = document.getElementById("catalog-sort-menu");
    sortButton.addEventListener("click", function (event) {
        event.stopPropagation();
        const expanded = !sortMenu.classList.contains("show");
        sortMenu.classList.toggle("show", expanded);
        sortButton.setAttribute("aria-expanded", String(expanded));
    });
    document.querySelectorAll("[data-sort]").forEach(function (option) {
        option.addEventListener("click", function () {
            if (option.disabled) return;
            sortBy = option.getAttribute("data-sort");
            document.getElementById("catalog-sort-label").textContent = option.textContent;
            document.querySelectorAll("[data-sort]").forEach(function (sortOption) {
                sortOption.classList.toggle("active", sortOption === option);
            });

            updateMetricFilterAvailability();
            sortMenu.classList.remove("show");
            sortButton.setAttribute("aria-expanded", "false");
            currentPage = 1;
            render();
        });
    });

    document.addEventListener("click", function (event) {
        if (!sortMenu.contains(event.target) && event.target !== sortButton) {
            sortMenu.classList.remove("show");
            sortButton.setAttribute("aria-expanded", "false");
        }
    });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
            sortMenu.classList.remove("show");
            sortButton.setAttribute("aria-expanded", "false");
        }
    });

    document.querySelectorAll("[data-type-filter]").forEach(function (button) {
        button.addEventListener("click", function () {
            const type = button.getAttribute("data-type-filter");
            if (selectedTypes.has(type)) {
                selectedTypes.delete(type);
                button.classList.remove("active");
                button.setAttribute("aria-pressed", "false");
            } else {
                selectedTypes.add(type);
                button.classList.add("active");
                button.setAttribute("aria-pressed", "true");
            }
            currentPage = 1;
            render();
        });
    });

    const filterInputs = [
        "catalog-search",
        "filter-value-min",
        "filter-value-max",
        "filter-rap-min",
        "filter-rap-max",
        "filter-best-price-min",
        "filter-best-price-max",
        "filter-available-copies-min",
        "filter-available-copies-max",
    ];
    filterInputs.forEach(function (id) {
        const input = document.getElementById(id);
        input.addEventListener("input", function () {
            currentPage = 1;
            render();
        });
        input.addEventListener("change", function () {
            currentPage = 1;
            render();
        });
    });

    updateMetricFilterAvailability();
    render();
})();
