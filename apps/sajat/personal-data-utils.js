"use strict";

(() => {
  // The shared DOM layer is loaded before this module in the SAJÁT entry.
  // Keep the legacy global API, but route pagination through one implementation.
  const fetchAllRows = (...args) => window.MYSHIFT_DOM.fetchAllRows(...args);

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"\\']/g, character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[character]));
  }

  window.myshiftEscapeHtml = escapeHtml;
  window.myshiftFetchAllRows = fetchAllRows;
  window.MYSHIFT_PERSONAL_DATA_UTILS = Object.freeze({ fetchAllRows, escapeHtml });
})();
