(function () {
    "use strict";

    const route = window.location.pathname.match(/^\/item\/(\d+)\/?$/);
    if (!route) {
        document.body.textContent = "Invalid item URL.";
        return;
    }

    fetch("/item-page.html", { cache: "no-cache" })
        .then(function (response) {
            if (!response.ok) {
                throw new Error("Item page template returned HTTP " + response.status);
            }
            return response.text();
        })
        .then(function (html) {
            document.open();
            document.write(html);
            document.close();
        })
        .catch(function (error) {
            console.error("Could not load the limited-item page.", error);
            document.body.textContent = "Could not load this item page. Please try again.";
        });
})();
