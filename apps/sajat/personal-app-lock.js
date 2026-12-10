(() => {
  document.body.classList.remove("myshift-company-active", "myshift-platform-active");
  const originalShowPage = window.showPage;
  if (typeof originalShowPage === "function") {
    window.showPage = function(page, ...args) {
      if (page === "company-workspace" || page === "companyPayrollSection" || page === "platform-admin" || String(page || "").startsWith("platform")) return;
      return originalShowPage.call(this, page, ...args);
    };
  }
  window.myshiftSelectWorkspace = async function(workspace) {
    if (workspace === "company") {
      window.location.assign("../ceges/");
      return;
    }
    if (workspace !== "personal") return;
    document.body.classList.remove("myshift-company-active", "myshift-platform-active");
    if (typeof originalShowPage === "function") originalShowPage.call(this, "home");
  };
  window.myshiftRestoreWorkspace = async function() {
    document.body.classList.remove("myshift-company-active", "myshift-platform-active");
    if (typeof originalShowPage === "function") originalShowPage.call(this, "home");
  };
})();
