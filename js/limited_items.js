(function () {
    "use strict";

    const snapshot = window.HEXIUM_LIMITED_ITEM_SNAPSHOT;
    const result = snapshot && snapshot.apis && snapshot.apis.hexium_limited_items;
    const wrapper = document.querySelector(
        "#page_content_body .gen_items_slider_outer_container .swiper-wrapper"
    );

    if (!result || !Array.isArray(result.items)) {
        console.error("The bundled limited-item API snapshot is missing or invalid.");
        return;
    }

    if (!wrapper) {
        console.error("Could not find the New Roblox Limiteds section.");
        return;
    }

    const fragment = document.createDocumentFragment();

    result.items.forEach(function (item) {
        const id = String(item.id);
        const url = "/item/" + encodeURIComponent(id) + "/";
        const slide = document.createElement("div");
        slide.className = "gen_items_slider_card swiper-slide shift_up_sm";

        const card = document.createElement("div");
        card.className = "gen_items_slider_card_container shadow_sm_25";

        const titleContainer = document.createElement("div");
        titleContainer.className = "gen_items_slider_title_container";
        const title = document.createElement("a");
        title.className = "gen_items_slider_title";
        title.href = url;
        title.title = item.name || "Asset " + id;
        title.textContent = item.name || "Asset #" + id;
        titleContainer.appendChild(title);

        const imageLink = document.createElement("a");
        imageLink.href = url;
        const art = document.createElement("div");
        art.className = "gen_items_slider_main_image_container position-relative";
        const imageUrl = item.thumbnailUrl;
        if (
            typeof imageUrl === "string" &&
            imageUrl.startsWith("https://www.hexium.wtf/images/thumbnails/")
        ) {
            const image = document.createElement("img");
            image.className = "gen_items_slider_card_main_image";
            image.src = imageUrl;
            image.alt = item.name || "Limited item " + id;
            image.loading = "lazy";
            image.decoding = "async";
            art.appendChild(image);
        }
        const isLimitedUnique =
            Array.isArray(item.itemRestrictions) &&
            item.itemRestrictions.includes("LimitedUnique");
        const limitedBadge = document.createElement("div");
        limitedBadge.className = isLimitedUnique
            ? "item_card_limited_u_icon_container svg_limited_u_icon"
            : "item_card_limited_icon_container svg_limited_icon";
        limitedBadge.setAttribute("data-toggle", "tooltip");
        limitedBadge.title = isLimitedUnique ? "Limited Unique" : "Limited";
        art.appendChild(limitedBadge);
        imageLink.appendChild(art);

        const info = document.createElement("div");
        info.className = "gen_items_slider_info_section";
        const price =
            item.lowestPrice !== null && item.lowestPrice !== undefined
                ? new Intl.NumberFormat().format(Number(item.lowestPrice)) + " R$"
                : item.priceStatus ||
                  (item.price !== null && item.price !== undefined
                      ? new Intl.NumberFormat().format(Number(item.price)) + " R$"
                      : "No resellers");
        [
            ["By", item.creatorName || "Unknown"],
            ["Best Price", price],
        ].forEach(function (rowData) {
            const row = document.createElement("div");
            row.className = "gen_items_slider_stat_row";
            const label = document.createElement("div");
            label.className = "gen_items_slider_stat_header";
            label.textContent = rowData[0];
            const value = document.createElement("div");
            value.className = "gen_items_slider_stat_data";
            value.textContent = String(rowData[1]);
            if (rowData[0] === "By") {
                value.style.color = "#89b7d4";
            }
            row.append(label, value);
            info.appendChild(row);
        });

        card.append(titleContainer, imageLink, info);
        slide.appendChild(card);
        fragment.appendChild(slide);
    });

    wrapper.replaceChildren(fragment);
    const swiperElement = wrapper.closest(".swiper");
    if (swiperElement && swiperElement.swiper) {
        swiperElement.swiper.update();
    }

    const searchScript = document.createElement("script");
    searchScript.src = "/js/limited_search.js";
    document.body.appendChild(searchScript);
})();
