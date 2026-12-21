(function () {
  const snapshot = window.HEXIUM_LIMITED_ITEM_SNAPSHOT;
  const result = snapshot && snapshot.apis && snapshot.apis.hexium_limited_items;
  const items = result && Array.isArray(result.items) ? result.items.slice() : [];
  const searchInput = document.getElementById("global_item_search_textbox");
  const clearButton = document.getElementById("global_item_search_textbox_clear");
  const resultsContainer = document.querySelector('[data-ref="global_item_search_mix_container"]');

  if (!searchInput || !resultsContainer) return;
  if (!result || !Array.isArray(result.items)) {
    console.error("The bundled limited-item API snapshot is missing or invalid.");
  }

  function getPrice(item) {
    if (item.lowestPrice != null) {
      const lowestPrice = Number(item.lowestPrice);
      return Number.isFinite(lowestPrice) && lowestPrice >= 0 ? lowestPrice : null;
    }
    if (item.priceStatus) return null;
    const rawPrice = item.price;
    if (rawPrice == null || rawPrice === "") return null;
    const price = Number(rawPrice);
    return Number.isFinite(price) && price >= 0 ? price : null;
  }

  function compareByPriceDescending(a, b) {
    const priceA = getPrice(a);
    const priceB = getPrice(b);
    if (priceA == null && priceB != null) return 1;
    if (priceA != null && priceB == null) return -1;
    if (priceA != null && priceB != null && priceA !== priceB) return priceB - priceA;
    return String(a.name || "").localeCompare(String(b.name || ""));
  }

  items.sort(compareByPriceDescending);

  function itemUrl(item) {
    return "/item/" + encodeURIComponent(item.id) + "/";
  }

  function formatPrice(item) {
    const price = getPrice(item);
    if (price != null) return price.toLocaleString();
    if (item.priceStatus) return item.priceStatus;
    const listedPrice = Number(item.price);
    return item.price != null && Number.isFinite(listedPrice)
      ? listedPrice.toLocaleString()
      : "No resellers";
  }

  function createStatRow(item, label, value, isCreator) {
    const row = document.createElement("a");
    row.className = "gen_items_slider_stat_row";
    row.href = itemUrl(item);

    const header = document.createElement("div");
    header.className = "gen_items_slider_stat_header";
    header.textContent = label;

    const data = document.createElement("div");
    data.className = "gen_items_slider_stat_data";
    data.textContent = value;
    if (isCreator) data.style.color = "#89b7d4";

    row.append(header, data);
    return row;
  }

  function createItemCard(item) {
    const card = document.createElement("div");
    card.className = "gen_items_slider_card shift_up_sm";

    const content = document.createElement("div");
    content.className = "gen_items_slider_card_container shadow_sm_25";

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
    image.className = "gen_items_slider_card_main_image lazyload";
    image.alt = item.name || "Limited item";
    image.width = 110;
    image.height = 110;
    image.loading = "lazy";
    image.src = typeof item.thumbnailUrl === "string" &&
      item.thumbnailUrl.startsWith("https://www.hexium.wtf/images/thumbnails/")
      ? item.thumbnailUrl
      : "/img/transparent-square-110.png";
    imageContainer.appendChild(image);

    imageLink.appendChild(imageContainer);

    const info = document.createElement("div");
    info.className = "gen_items_slider_info_section";
    info.append(
      createStatRow(item, "By", item.creatorName || "Unknown creator", true),
      createStatRow(item, "Best Price", formatPrice(item), false)
    );

    content.append(titleContainer, imageLink, info);
    card.appendChild(content);
    return card;
  }

  function render() {
    const query = searchInput.value.trim().toLocaleLowerCase();
    const matches = items.filter(function (item) {
      return !query ||
        String(item.name || "").toLocaleLowerCase().includes(query) ||
        String(item.id || "").toLocaleLowerCase().includes(query) ||
        String(item.creatorName || "").toLocaleLowerCase().includes(query);
    }).slice(0, 15);

    resultsContainer.replaceChildren();
    resultsContainer.style.setProperty("--gen-items-slider-img-size", "110px");

    if (!matches.length) {
      const emptyState = document.createElement("div");
      emptyState.className = "text-muted text-center p-4";
      emptyState.textContent = "No limited items found.";
      resultsContainer.appendChild(emptyState);
      return;
    }

    const grid = document.createElement("div");
    grid.className = "local-limited-search-results";
    grid.setAttribute("role", "list");
    matches.forEach(function (item) {
      const card = createItemCard(item);
      card.setAttribute("role", "listitem");
      grid.appendChild(card);
    });
    resultsContainer.appendChild(grid);
  }

  const style = document.createElement("style");
  style.textContent =
    ".local-limited-search-results{display:grid;width:100%;min-width:0;flex:1 1 100%;box-sizing:border-box;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;align-items:stretch}" +
    ".local-limited-search-results .gen_items_slider_card{min-width:0;height:100%}" +
    ".local-limited-search-results .gen_items_slider_card_container{height:100%;box-shadow:0 2px 7px rgba(0,0,0,.24)!important}" +
    "@media(max-width:575px){.local-limited-search-results{grid-template-columns:repeat(2,minmax(0,1fr))}}";
  document.head.appendChild(style);

  searchInput.addEventListener("input", render);
  searchInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      const firstLink = resultsContainer.querySelector(".gen_items_slider_title");
      if (firstLink) firstLink.click();
    }
  });

  if (clearButton) {
    clearButton.addEventListener("click", function () {
      searchInput.value = "";
      render();
      searchInput.focus();
    });
  }

  render();

  if (new URLSearchParams(window.location.search).get("openSearch") === "1") {
    const searchTrigger = document.querySelector('[onclick*="show_global_search_modal"]');
    if (searchTrigger) {
      searchTrigger.click();
    } else if (typeof window.show_global_search_modal === "function") {
      window.show_global_search_modal();
    }
    window.history.replaceState(null, "", window.location.pathname + window.location.hash);
  }
})();
