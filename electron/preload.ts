import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('api', {
  getConfig:         ()                                => ipcRenderer.invoke('get-config'),
  saveConfig:        (cfg: unknown)                   => ipcRenderer.invoke('save-config', cfg),
  getPrinters:       ()                                => ipcRenderer.invoke('get-printers'),
  printOrder:        (order: unknown, includeReadyQr?: boolean) => ipcRenderer.invoke('print-order', order, includeReadyQr),
  fetchOrders:       ()                                => ipcRenderer.invoke('fetch-orders'),
  fetchOrderHistory: (opts: unknown)                   => ipcRenderer.invoke('fetch-order-history', opts),
  updateOrderStatus: (id: string, status: string, connectionId?: string) => ipcRenderer.invoke('update-order-status', id, status, connectionId),
  scanOrderReady:    (id: string, connectionId?: string) => ipcRenderer.invoke('scan-order-ready', id, connectionId),
  getCatalogo:       (connectionId?: string) => ipcRenderer.invoke('get-catalogo', connectionId),
  criarPedidoBalcao: (pedido: unknown, connectionId?: string) => ipcRenderer.invoke('criar-pedido-balcao', pedido, connectionId),
  getProdutosEsgotar: (connectionId?: string) => ipcRenderer.invoke('get-produtos-esgotar', connectionId),
  esgotarProduto:    (productId: string, modo: string, connectionId?: string) => ipcRenderer.invoke('esgotar-produto', productId, modo, connectionId),
  acknowledgeOrder:  (id: string, connectionId?: string) => ipcRenderer.invoke('acknowledge-order', id, connectionId),
  getIfoodCancelReasons: (id: string, connectionId?: string) => ipcRenderer.invoke('get-ifood-cancel-reasons', id, connectionId),
  requestIfoodCancel: (id: string, code: string, description: string, connectionId?: string) => ipcRenderer.invoke('request-ifood-cancel', id, code, description, connectionId),
  getStorePauseState: (connectionId?: string) => ipcRenderer.invoke('get-store-pause-state', connectionId),
  setStorePause: (body: unknown, connectionId?: string) => ipcRenderer.invoke('set-store-pause', body, connectionId),
  getIfoodDisputes: () => ipcRenderer.invoke('get-ifood-disputes'),
  respondIfoodDispute: (disputeId: string, resposta: 'accept' | 'reject', motivo: string | null, connectionId?: string) =>
    ipcRenderer.invoke('respond-ifood-dispute', disputeId, resposta, motivo, connectionId),
  getCasos: () => ipcRenderer.invoke('get-casos'),
  resolverCaso: (casoId: string, escolha: string, texto: string | null, connectionId?: string) =>
    ipcRenderer.invoke('resolver-caso', casoId, escolha, texto, connectionId),
  marcarEntregador: (orderId: string, designacaoId: string, motivo: string | null, connectionId?: string) =>
    ipcRenderer.invoke('marcar-entregador', orderId, designacaoId, motivo, connectionId),
  onPrintError:      (cb: (err: string) => void) => {
    // removeListener com a referência, não removeAllListeners — aquele
    // apagaria também um segundo assinante deste canal que viesse a existir,
    // não só este. Mesmo padrão que onNewOrder já usa corretamente ao lado.
    const listener = (_e: unknown, err: string) => cb(err)
    ipcRenderer.on('print-error', listener)
    return () => ipcRenderer.removeListener('print-error', listener)
  },
  onFalhaImpressao: (cb: (f: { orderId: string; rotulo: string; motivo: string; viasQueFaltaram: number }) => void) => {
    const listener = (_e: unknown, f: { orderId: string; rotulo: string; motivo: string; viasQueFaltaram: number }) => cb(f)
    ipcRenderer.on('falha-impressao', listener)
    return () => ipcRenderer.removeListener('falha-impressao', listener)
  },
  onSaude: (cb: (s: unknown) => void) => {
    const listener = (_e: unknown, s: unknown) => cb(s)
    ipcRenderer.on('saude-app', listener)
    // Pede o último retrato já calculado: sem isto, quem assina entre dois
    // ciclos do vigia (7 s) ficaria sem estado até o próximo.
    ipcRenderer.send('saude-assinou')
    return () => ipcRenderer.removeListener('saude-app', listener)
  },
  onNewOrder: (cb: (info: { id: string; label: string; canal: string; customerName: string; isPickup: boolean }) => void) => {
    const listener = (_e: unknown, info: { id: string; label: string; canal: string; customerName: string; isPickup: boolean }) => cb(info)
    ipcRenderer.on('novo-pedido', listener)
    return () => ipcRenderer.removeListener('novo-pedido', listener)
  },
  onOrdersUpdated: (cb: (orders: unknown[]) => void) => {
    const listener = (_e: unknown, orders: unknown[]) => cb(orders)
    ipcRenderer.on('pedidos-atualizados', listener)
    return () => ipcRenderer.removeListener('pedidos-atualizados', listener)
  },
  getStores:           ()                                          => ipcRenderer.invoke('get-stores'),
  addConnection:       (url: string, token: string)                 => ipcRenderer.invoke('add-connection', url, token),
  pairDevice:          (url: string, code: string)                  => ipcRenderer.invoke('pair-device', url, code),
  removeConnection:    (id: string)                                 => ipcRenderer.invoke('remove-connection', id),
  getWhatsappStatus:   ()                                          => ipcRenderer.invoke('get-whatsapp-status'),
  getWhatsappMessages: (conversationId: string, connectionId?: string) => ipcRenderer.invoke('get-whatsapp-messages', conversationId, connectionId),
  sendWhatsappReply:   (conversationId: string, message: string, connectionId?: string) => ipcRenderer.invoke('send-whatsapp-reply', conversationId, message, connectionId),
  resumeWhatsappBot:   (conversationId: string, connectionId?: string) => ipcRenderer.invoke('resume-whatsapp-bot', conversationId, connectionId),
  markWhatsappConversationSeen: (conversationId: string, connectionId?: string) => ipcRenderer.invoke('mark-whatsapp-conversation-seen', conversationId, connectionId),
  getNotificationSounds: () => ipcRenderer.invoke('get-notification-sounds'),
  minimizeWindow: () => ipcRenderer.invoke('window-minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window-toggle-maximize'),
  isWindowMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  closeWindow: () => ipcRenderer.invoke('window-close'),
  onWindowMaximizedChange: (callback: (maximized: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => callback(maximized)
    ipcRenderer.on('window-maximized-changed', listener)
    return () => ipcRenderer.removeListener('window-maximized-changed', listener)
  },
})
