// Trasporto tra tab dello stesso browser (BroadcastChannel).
// L'interfaccia è volutamente minuscola: { id, send, onMessage, close }.
// Quando integriamo peerodactyl basta scrivere un adapter con la stessa forma.
export function createTransport(channelName = 'd-rex') {
  const bc = new BroadcastChannel(channelName)
  const id = Math.random().toString(36).slice(2, 8)
  const handlers = new Set()

  bc.onmessage = (e) => handlers.forEach((h) => h(e.data))

  return {
    id,
    send(msg) {
      bc.postMessage({ ...msg, from: id })
    },
    onMessage(handler) {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    close() {
      bc.close()
    },
  }
}
