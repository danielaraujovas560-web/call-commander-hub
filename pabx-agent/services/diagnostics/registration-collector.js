const { amiAction, onAmiEvent, nextActionId } = require("../../ami");
function registrations() {
  return new Promise((resolve) => {
    const id = nextActionId(),
      rows = [];
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unsubscribe();
      resolve({ status: ok ? "online" : "unavailable", rows: ok ? rows : [] });
    };
    const unsubscribe = onAmiEvent((e) => {
      if (e.actionid !== id) return;
      if (e.event === "OutboundRegistrationDetail") {
        if (rows.length >= 1000) return finish(false);
        rows.push({
          name: String(e.objectname || ""),
          endpoint: String(e.endpoint || "").trim(),
          status: String(e.status || "Unknown"),
        });
      }
      if (e.event === "OutboundRegistrationDetailComplete") finish(true);
    });
    const timer = setTimeout(() => finish(false), 4000);
    amiAction({ action: "PJSIPShowRegistrationsOutbound", actionid: id }, 3500)
      .then((r) => {
        if (String(r.response).toLowerCase() !== "success") finish(false);
      })
      .catch(() => finish(false));
  });
}
module.exports = { registrations };
