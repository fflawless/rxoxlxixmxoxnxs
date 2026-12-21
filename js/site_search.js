(function () {
    "use strict";

    let modalPromise;
    let dataPromise;
    let rendererPromise;
    let lastTrigger;
    let backdrop;

    function loadScript(src) {
        return new Promise(function (resolve, reject) {
            const script = document.createElement("script");
            script.src = src;
            script.onload = resolve;
            script.onerror = function () {
                reject(new Error("Could not load " + src));
            };
            document.body.appendChild(script);
        });
    }

    function ensureSnapshot() {
        if (
            window.HEXIUM_LIMITED_ITEM_SNAPSHOT &&
            window.HEXIUM_LIMITED_ITEM_SNAPSHOT.apis &&
            window.HEXIUM_LIMITED_ITEM_SNAPSHOT.apis.hexium_limited_items
        ) {
            return Promise.resolve();
        }
        if (!dataPromise) {
            dataPromise = loadScript("/data/limited_items.js").then(function () {
                if (
                    !window.HEXIUM_LIMITED_ITEM_SNAPSHOT ||
                    !window.HEXIUM_LIMITED_ITEM_SNAPSHOT.apis ||
                    !window.HEXIUM_LIMITED_ITEM_SNAPSHOT.apis.hexium_limited_items
                ) {
                    throw new Error("The bundled limited-item API snapshot is invalid.");
                }
            });
        }
        return dataPromise;
    }

    function ensureModal() {
        const existingModal = document.getElementById("search_modal");
        if (existingModal) return Promise.resolve(existingModal);
        if (!modalPromise) {
            modalPromise = fetch("/", { cache: "no-cache" })
                .then(function (response) {
                    if (!response.ok) {
                        throw new Error("Homepage returned HTTP " + response.status);
                    }
                    return response.text();
                })
                .then(function (html) {
                    const homepage = new DOMParser().parseFromString(html, "text/html");
                    const modal = homepage.querySelector("#search_modal");
                    if (!modal) {
                        throw new Error("Could not find the homepage search window.");
                    }
                    Array.from(homepage.querySelectorAll("style"))
                        .map(function (style) {
                            return style.textContent || "";
                        })
                        .filter(function (css) {
                            return css.includes(".global_search_tab_icon_svg");
                        })
                        .forEach(function (css) {
                            const style = document.createElement("style");
                            style.textContent = css;
                            document.head.appendChild(style);
                        });
                    const importedModal = document.importNode(modal, true);
                    document.body.appendChild(importedModal);
                    return importedModal;
                });
        }
        return modalPromise;
    }

    function selectTab(modal, tabLink) {
        const href = tabLink.getAttribute("href");
        if (!href || href.charAt(0) !== "#") return;
        const pane = modal.querySelector(href);
        if (!pane) return;

        modal.querySelectorAll(".nav-tabs .nav-link").forEach(function (link) {
            link.classList.toggle("active", link === tabLink);
            link.setAttribute("aria-selected", String(link === tabLink));
        });
        modal.querySelectorAll(".tab-content > .tab-pane").forEach(function (tabPane) {
            tabPane.classList.toggle("active", tabPane === pane);
        });
    }

    function closeModal(modal) {
        modal.classList.remove("show");
        modal.style.display = "none";
        modal.setAttribute("aria-hidden", "true");
        modal.removeAttribute("aria-modal");
        document.body.classList.remove("modal-open");
        if (backdrop) {
            backdrop.remove();
            backdrop = null;
        }
        if (lastTrigger && typeof lastTrigger.focus === "function") {
            lastTrigger.focus();
        }
    }

    function bindModal(modal) {
        if (modal.dataset.siteSearchBound === "true") return;
        modal.dataset.siteSearchBound = "true";

        const allowedTabs = ["#global_items_search_tab_pane", "#global_players_search_tab_pane"];
        modal.querySelectorAll(".nav-tabs .nav-item").forEach(function (tab) {
            const link = tab.querySelector("a[href]");
            if (!link || allowedTabs.indexOf(link.getAttribute("href")) === -1) {
                tab.remove();
            }
        });
        modal.querySelectorAll(".tab-content > .tab-pane").forEach(function (pane) {
            if (allowedTabs.indexOf("#" + pane.id) === -1) pane.remove();
        });

        const firstTab = modal.querySelector(".nav-tabs a[href^=\"#global_\"]");
        if (firstTab) selectTab(modal, firstTab);

        modal.querySelectorAll(".nav-tabs a[href^=\"#global_\"]").forEach(function (tabLink) {
            tabLink.removeAttribute("data-toggle");
            tabLink.addEventListener("click", function (event) {
                event.preventDefault();
                selectTab(modal, tabLink);
            });
        });

        modal.querySelectorAll("[data-dismiss=\"modal\"]").forEach(function (button) {
            button.removeAttribute("data-dismiss");
            button.addEventListener("click", function (event) {
                event.preventDefault();
                closeModal(modal);
            });
        });

        modal.addEventListener("click", function (event) {
            if (event.target === modal) closeModal(modal);
        });
    }

    function openSiteSearch(trigger) {
        lastTrigger = trigger || document.activeElement;
        return ensureModal()
            .then(function (modal) {
                bindModal(modal);
                return ensureSnapshot().then(function () {
                    if (!rendererPromise) {
                        rendererPromise = loadScript("/js/limited_search.js");
                    }
                    return rendererPromise.then(function () {
                        modal.style.display = "block";
                        modal.classList.add("show");
                        modal.removeAttribute("aria-hidden");
                        modal.setAttribute("aria-modal", "true");
                        document.body.classList.add("modal-open");
                        if (!backdrop) {
                            backdrop = document.createElement("div");
                            backdrop.className = "modal-backdrop fade show";
                            backdrop.addEventListener("click", function () {
                                closeModal(modal);
                            });
                            document.body.insertBefore(backdrop, modal);
                        }
                        const searchInput = modal.querySelector("#global_item_search_textbox");
                        if (searchInput) searchInput.focus();
                    });
                });
            });
    }

    function bindSearchTriggers(root) {
        const triggers = root.querySelectorAll(
            '[onclick*="show_global_search_modal"], [data-site-search-trigger]'
        );
        triggers.forEach(function (trigger) {
            trigger.removeAttribute("onclick");
            trigger.setAttribute("data-site-search-trigger", "");
            trigger.setAttribute("role", "button");
            trigger.setAttribute("tabindex", "0");
            trigger.setAttribute("aria-label", "Search limited items");
        });
    }

    bindSearchTriggers(document);
    new MutationObserver(function (mutations) {
        mutations.forEach(function (mutation) {
            mutation.addedNodes.forEach(function (node) {
                if (node.nodeType === Node.ELEMENT_NODE) {
                    bindSearchTriggers(node);
                }
            });
        });
    }).observe(document.body, { childList: true, subtree: true });

    document.addEventListener("click", function (event) {
        const trigger = event.target.closest("[data-site-search-trigger]");
        if (!trigger) return;
        event.preventDefault();
        openSiteSearch(trigger).catch(function (error) {
            console.error("Could not open limited-item search.", error);
        });
    });

    document.addEventListener("keydown", function (event) {
        const trigger = event.target.closest("[data-site-search-trigger]");
        if (trigger && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            openSiteSearch(trigger).catch(function (error) {
                console.error("Could not open limited-item search.", error);
            });
        }
        if (event.key === "Escape") {
            const modal = document.getElementById("search_modal");
            if (modal && modal.classList.contains("show")) closeModal(modal);
        }
    });

    window.openSiteSearch = openSiteSearch;
})();
