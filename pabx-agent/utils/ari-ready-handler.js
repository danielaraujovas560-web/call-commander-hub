// Serialize initialization and reconciliation per ARI client.
function createReadyHandler({
  initialize,
  reconcile,
  onInitialized = () => {},
  onReconciled = () => {},
}) {
  const clients = new WeakMap();
  return async function ready(client, { reconectado = false } = {}) {
    let state = clients.get(client);
    if (!state) {
      state = { initializing: null, reconciling: null };
      clients.set(client, state);
      state.initializing = Promise.resolve()
        .then(() => initialize(client))
        .then(() => onInitialized(client));
      try {
        await state.initializing;
      } catch (err) {
        clients.delete(client);
        throw err;
      }
      return;
    }
    await state.initializing;
    if (!reconectado) return;
    if (!state.reconciling) {
      state.reconciling = Promise.resolve()
        .then(() => reconcile(client))
        .then(() => onReconciled(client))
        .finally(() => {
          state.reconciling = null;
        });
    }
    return state.reconciling;
  };
}
module.exports = { createReadyHandler };
