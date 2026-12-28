(() => {
  const origin = document.currentScript?.dataset.reviewOrigin;
  if (!origin || window.parent === window || document.querySelector('meta[name="prototype-prd-bridge"][content="1"]')) return;
  window.addEventListener("message", (event) => {
    const { type, page } = event.data ?? {};
    if (event.source !== window.parent || event.origin !== origin || type !== "prototype-prd-page") return;
    if (typeof page !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(page)) return;
    window.location.hash = "page=" + encodeURIComponent(page);
  });
})();
