// One callback per connection generation. A replacement waits for in-flight work.
function createAmiLifecycle(emitter, { onConnect = () => {}, onError = () => {} } = {}) {
  let ready = false;
  let generation = 0;
  let handled = 0;
  let callback;
  let running = false;

  async function drain() {
    if (running || !ready || !callback) return;
    running = true;
    try {
      while (ready && handled !== generation) {
        const active = generation;
        handled = active;
        try {
          await callback(() => ready && generation === active);
        } catch (error) {
          onError(error);
        }
      }
    } finally {
      running = false;
    }
  }

  function disconnected() {
    ready = false;
  }
  emitter.on("connect", () => {
    if (ready) return;
    ready = true;
    generation++;
    onConnect();
    void drain();
  });
  emitter.on("close", disconnected);
  emitter.on("end", disconnected);
  emitter.on("error", (error) => {
    disconnected();
    onError(error);
  });

  return {
    ready: () => ready,
    setCallback(next) {
      callback = next;
      void drain();
    },
  };
}
module.exports = { createAmiLifecycle };
