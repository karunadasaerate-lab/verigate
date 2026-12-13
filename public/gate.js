(function () {
  "use strict";

  var script = document.currentScript;
  if (!script || !script.src) return;

  var widgetOrigin = new URL(script.src).origin;
  var widgets = document.querySelectorAll("[data-sitekey]");

  Array.prototype.forEach.call(widgets, function (container) {
    if (container.getAttribute("data-verigate-mounted") === "true") return;

    var siteKey = container.getAttribute("data-sitekey");
    if (!siteKey) return;
    container.setAttribute("data-verigate-mounted", "true");

    var frame = document.createElement("iframe");
    frame.title = "VeriGate 18+ age self-attestation";
    frame.src =
      widgetOrigin + "/embed?siteKey=" + encodeURIComponent(siteKey);
    frame.loading = "lazy";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.style.width = "100%";
    frame.style.height = "250px";
    frame.style.border = "0";
    frame.style.display = "block";
    frame.style.maxWidth = "400px";

    var tokenInput = document.createElement("input");
    tokenInput.type = "hidden";
    tokenInput.name = "verigate_token";
    container.appendChild(frame);
    container.appendChild(tokenInput);

    window.addEventListener("message", function (event) {
      if (event.origin !== widgetOrigin || event.source !== frame.contentWindow) return;
      if (!event.data || typeof event.data !== "object") return;

      if (event.data.type === "VERIGATE_RESIZE") {
        var height = Number(event.data.height);
        if (Number.isFinite(height)) {
          frame.style.height = Math.max(180, Math.min(600, height)) + "px";
        }
      }

      if (event.data.type === "VERIGATE_VERIFIED" && typeof event.data.token === "string") {
        tokenInput.value = event.data.token;
        container.dispatchEvent(
          new CustomEvent("verigate:verified", {
            bubbles: true,
            detail: { token: event.data.token },
          }),
        );
      }
    });
  });
})();
