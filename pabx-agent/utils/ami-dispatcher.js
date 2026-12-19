// One physical listener, independently disposable logical subscriptions.
function createDispatcher(emitter, onError = console.error) {
  const subscribers = new Set();
  emitter.on("managerevent", (event) => {
    for (const entry of [...subscribers]) {
      if (!subscribers.has(entry)) continue;
      try {
        Promise.resolve(entry(event)).catch(onError);
      } catch (err) {
        onError(err);
      }
    }
  });
  return {
    subscribe(callback) {
      if (typeof callback !== "function") throw new TypeError("AMI callback inválido");
      const entry = (event) => callback(event);
      subscribers.add(entry);
      return () => subscribers.delete(entry);
    },
    count: () => subscribers.size,
  };
}
module.exports = { createDispatcher };
