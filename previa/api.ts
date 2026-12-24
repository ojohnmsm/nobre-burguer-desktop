import type { DesktopConfig } from '../src/electron-api'
import type { Order } from '../src/types'
import { catalogo, historico, LOJA_A, LOJA_B, mensagens, montarCenario, paraEsgotar } from './dados'

/** `window.api` de mentira: responde na hora, com os dados de `dados.ts`. Nada sai desta página. */
export function instalarApiFalsa() {
  const parametros = new URLSearchParams(location.search)
  const cenario = montarCenario((parametros.get('cenario') ?? 'doze').split(','))
  let pedidos: Order[] = cenario.pedidos
  let esgotaveis = paraEsgotar()
  const ouvintes = new Set<(o: Order[]) => void>()
  const empurrar = () => ouvintes.forEach(f => f(structuredClone(pedidos)))
  const espera = (ms = 60) => new Promise(r => setTimeout(r, ms))
  const nada = () => () => {}

  let config: DesktopConfig = {
    connections: cenario.configurado ? cenario.lojas.map(l => ({ id: l.id, apiBaseUrl: 'https://www.cardapia.shop', label: l.storeName ?? '' })) : [],
    apiBaseUrl: 'https://www.cardapia.shop', desktopApiKeyConfigured: cenario.configurado,
    printerName: cenario.impressora, printerWidth: '58', autoPrint: 'true', autoPrintChannels: 'all', printCopies: '1', scannerReady: 'false', autoStart: 'true',
  }

  window.api = {
    ...(parametros.get('android') ? { plataforma: 'android' as const } : {}),
    getConfig: async () => structuredClone(config),
    saveConfig: async c => { config = { ...config, ...c }; return true },
    getPrinters: async () => [{ name: 'POS-58', displayName: 'POS-58' }, { name: 'Microsoft Print to PDF', displayName: 'Microsoft Print to PDF' }],
    printOrder: async () => { await espera(400); return cenario.falhas.length ? { ok: false, error: 'a impressora está sem papel' } : { ok: true } },
    fetchOrders: async () => { if (cenario.carregarFalha) throw new Error('fora'); return structuredClone(pedidos) },
    fetchOrderHistory: async ({ status }) => ({ orders: historico().filter(o => !status || o.status === status), hasMore: !status }),
    updateOrderStatus: async (id, status) => {
      await espera(350)
      const alvo = pedidos.find(o => o.id === id)
      pedidos = pedidos.map(o => o.id === id ? { ...o, status, updated_at: new Date().toISOString() } : o)
      const marketplace = alvo?.channel === 'ifood' || alvo?.channel === '99food'
      return { ok: true, requested: marketplace, message: null }
    },
    scanOrderReady: async () => ({ ok: false, error: 'sem leitor na prévia' }),
    getCatalogo: async () => ({ ok: true, categorias: catalogo() }),
    criarPedidoBalcao: async () => { await espera(500); return { ok: true, orderId: 'novo', totalCents: 5480 } },
    getProdutosEsgotar: async () => ({ ok: true, categorias: structuredClone(esgotaveis) }),
    esgotarProduto: async (id, modo) => {
      await espera(300)
      const voltaQuando = modo === 'disponivel' ? null : modo === 'ate_abrir' ? 'volta amanhã às 18h' : 'até você reativar'
      esgotaveis = esgotaveis.map(c => ({ ...c, produtos: c.produtos.map(p => p.id === id ? { ...p, voltaQuando, esgotadoAte: voltaQuando, indisponivel: null } : p) }))
      return { ok: true, id, esgotadoAte: voltaQuando, voltaQuando, marketplaces: { frase: modo === 'disponivel' ? 'Aberto de novo no iFood e na 99Food.' : 'Fechado também no iFood e na 99Food.', problema: false } }
    },
    acknowledgeOrder: async id => { pedidos = pedidos.map(o => o.id === id ? { ...o, acknowledged_at: new Date().toISOString() } : o); return true },
    getIfoodCancelReasons: async () => ({ ok: true, reasons: [
      { code: '501', description: 'Problemas de sistema na loja' }, { code: '503', description: 'Item indisponível' },
      { code: '506', description: 'Loja sem entregador disponível' }, { code: '509', description: 'Loja fechando mais cedo' },
    ] }),
    requestIfoodCancel: async () => ({ ok: true }),
    getStorePauseState: async () => { await espera(200); return structuredClone(cenario.pausa) },
    setStorePause: async body => {
      await espera(300)
      const pausar = body.acao === 'pausar'
      if (body.alvo === 'loja') {
        const ate = 'minutos' in body && body.minutos ? new Date(Date.now() + body.minutos * 60_000).toISOString() : null
        cenario.pausa.loja = { aberta: !pausar, overrideAtivo: !pausar, dentroDoHorario: true, pausadaAte: ate, aceitaPausaComHora: true }
        cenario.lojas = cenario.lojas.map(l => ({ ...l, cardapioLigado: !pausar || ate !== null, pausadaAte: ate }))
      }
      if (body.alvo === 'ifood') cenario.pausa.ifood = { ...cenario.pausa.ifood!, pausada: pausar, pausadaAte: pausar ? new Date(Date.now() + 30 * 60_000).toISOString() : null }
      if (body.alvo === '99food') cenario.pausa.food99 = { ...cenario.pausa.food99!, pausada: pausar }
      return { ok: true }
    },
    getIfoodDisputes: async () => ({ disputas: cenario.disputas }),
    respondIfoodDispute: async () => { cenario.disputas = []; return { ok: true } },
    getCasos: async () => ({ casos: cenario.casos }),
    resolverCaso: async () => { cenario.casos = []; return { ok: true, mensagemEnviada: true, aviso: null } },
    marcarEntregador: async () => ({ ok: true }),
    onPrintError: nada,
    onSaude: f => { setTimeout(() => f(cenario.saude), 30); return () => {} },
    onFalhaImpressao: f => { cenario.falhas.forEach(x => setTimeout(() => f(x), 50)); return () => {} },
    onNewOrder: nada,
    onOrdersUpdated: f => { ouvintes.add(f); return () => { ouvintes.delete(f) } },
    getStores: async () => cenario.configurado ? structuredClone(cenario.lojas) : [],
    addConnection: async () => ({}),
    pairDevice: async () => { await espera(400); return { erro: 'Código não encontrado. Confira os 8 caracteres ou gere outro no painel.' } },
    removeConnection: async () => ({ ok: true }),
    getWhatsappStatus: async () => cenario.whatsapp,
    getWhatsappMessages: async id => ({
      conversation: { id, phone: '(21) 98765-0001', status: 'awaiting_human', handoff_reason: 'O cliente pediu para falar com uma pessoa', order_id: null, created_at: '', updated_at: '' },
      messages: mensagens(),
    }),
    sendWhatsappReply: async () => true,
    resumeWhatsappBot: async () => true,
    markWhatsappConversationSeen: async () => true,
    getNotificationSounds: async () => ({ orderSoundUrl: null, messageSoundUrl: null, driverSoundUrl: null }),
    minimizeWindow: async () => {},
    toggleMaximizeWindow: async () => true,
    isWindowMaximized: async () => true,
    closeWindow: async () => {},
    onWindowMaximizedChange: nada,
  }
  if (parametros.get('android')) {
    window.cardapiaAndroid = {
      saudeDoBalcao: async () => ({ nativo: true, notificacoes: true, isentoBateria: false, podeTelaCheia: true, vigiaRodando: true, lojaPareada: true, bluetoothExiste: true, bluetoothLigado: true, bluetoothPermitido: true, telaLigada: true }),
      pedirPermissaoNotificacao: async () => true, pedirIsencaoBateria: async () => {}, abrirAjusteTelaCheia: async () => {}, abrirAjustesDoApp: async () => {},
      pedirPermissaoBluetooth: async () => true, manterTelaLigada: async () => {}, reiniciarVigia: async () => {}, motivoSemImpressoras: () => null,
    }
  }
  // Para as fotos: chega um pedido, muda alguma coisa.
  Object.assign(window, { previa: { empurrar, pedidos: () => pedidos, trocar: (l: Order[]) => { pedidos = l; empurrar() }, LOJA_A, LOJA_B } })
}
