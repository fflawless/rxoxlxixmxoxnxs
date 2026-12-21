(function () {
    "use strict";

    const placeholder = document.querySelector(".item-page-nav");
    if (!placeholder) return;

    function removeRobloxCatalogLinks(navigation) {
        navigation.querySelectorAll('a[href^="/roblox-catalog"]').forEach(function (link) {
            link.remove();
        });
    }

    removeRobloxCatalogLinks(placeholder);

    fetch("/", { cache: "no-cache" })
        .then(function (response) {
            if (!response.ok) {
                throw new Error("Homepage returned HTTP " + response.status);
            }
            return response.text();
        })
        .then(function (html) {
            const homepage = new DOMParser().parseFromString(html, "text/html");
            const sourceNavigation = homepage.querySelector("nav.navbar");
            if (!sourceNavigation) {
                throw new Error("Could not find the homepage navigation.");
            }

            const sharedStyles = Array.from(homepage.querySelectorAll("style"))
                .map(function (style) {
                    return style.textContent || "";
                })
                .filter(function (css) {
                    return css.includes(".main-navbar-ul") ||
                        css.includes(".item_card_limited_icon_container") ||
                        css.includes(".global_search_tab_icon_svg");
                })
                .join("\n");
            if (sharedStyles) {
                const style = document.createElement("style");
                style.textContent = sharedStyles;
                document.head.appendChild(style);
            }

            const navigation = document.importNode(sourceNavigation, true);
            navigation.classList.add("item-page-nav");
            removeRobloxCatalogLinks(navigation);

            const menuToggler = navigation.querySelector(".navbar-toggler");
            const collapsibleMenu = navigation.querySelector(".navbar-collapse");
            if (menuToggler && collapsibleMenu) {
                menuToggler.addEventListener("click", function () {
                    const expanded = collapsibleMenu.classList.toggle("show");
                    menuToggler.setAttribute("aria-expanded", String(expanded));
                });
            }

            navigation.querySelectorAll(".dropdown-toggle").forEach(function (toggle) {
                toggle.addEventListener("click", function (event) {
                    if (!window.matchMedia("(max-width: 767px)").matches) return;
                    event.preventDefault();
                    const dropdown = toggle.closest(".dropdown");
                    const menu = dropdown && dropdown.querySelector(".dropdown-menu");
                    if (!menu) return;
                    const willOpen = !menu.classList.contains("show");
                    navigation.querySelectorAll(".dropdown-menu.show").forEach(function (openMenu) {
                        openMenu.classList.remove("show");
                    });
                    if (willOpen) menu.classList.add("show");
                });
            });

            const searchTrigger = navigation.querySelector(
                '[onclick*="show_global_search_modal"]'
            );
            if (searchTrigger) {
                searchTrigger.removeAttribute("onclick");
                searchTrigger.setAttribute("data-site-search-trigger", "");
                searchTrigger.setAttribute("role", "button");
                searchTrigger.setAttribute("tabindex", "0");
                searchTrigger.setAttribute("aria-label", "Search limited items");
            }
            placeholder.replaceWith(navigation);
        })
        .catch(function (error) {
            console.error("Could not load the homepage navigation.", error);
        });
})();
