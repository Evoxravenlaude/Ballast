// Runs before anything is drawn, so a page never flashes in the wrong colours.
(function () { var t = "auto"; try { t = localStorage.getItem("ballast.theme") || "auto"; } catch (e) {} if (!/^(auto|day|sunset|night|paper)$/.test(t)) t = "auto"; document.documentElement.dataset.theme = t; })();
