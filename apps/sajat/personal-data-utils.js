"use strict";

(() => {
  async function fetchAllRows(queryFactory, pageSize = 1000) {
    if (typeof queryFactory !== "function") {
      throw new TypeError("queryFactory must be a function");
    }
    if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
      throw new RangeError("pageSize must be a positive safe integer");
    }

    const rows = [];
    for (let from = 0; ; from += pageSize) {
      const query = queryFactory();
      if (!query || typeof query.range !== "function") {
        throw new TypeError("queryFactory must return a query with range()");
      }
      const { data, error } = await query.range(from, from + pageSize - 1);
      if (error) return { data: null, error };
      const page = Array.isArray(data) ? data : [];
      rows.push(...page);
      if (page.length < pageSize) break;
    }
    return { data: rows, error: null };
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"\']/g, character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '" ': "&quot;",
      "'": "&#39;"
    }[character]));
  }

  window.myshiftEscapeHtml = escapeHtml;
  window.myshiftFetchAllRows = fetchAllRows;
  window.MYSHIFT_PERSONAL_DATA_UTILS = Object.freeze({ fetchAllRows, escapeHtml });
})();
