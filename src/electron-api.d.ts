import type { CatalogoCategoria, Order, OrderStatus } from './types'

export interface DesktopConfig {
  connections: { id: string; apiBaseUrl: string; label: string }[]
  apiBaseUrl: string
  desktopApiKeyConfigured: boolean
  printerName: string
  /** '58' (32 colunas) ou '80' (48 colunas). */
  printerWidth: string
  autoPrint: string
  /** 'all' | 'own' | 'ifood' — quais canais a impressão automática imprime. */
  autoPrintChannels: string
  /** Vias impressas por pedido novo: '1' a '3'. */
  printCopies: string
  /** 'true' ativa impressão e leitura do QR para marcar pedido pronto. */
  scannerReady: string
  autoStart: string
}

export interface NotificationSoundsResponse {
  orderSoundUrl: string | null
  messageSoundUrl: string | null
  driverSoundUrl: string | null
}

export interface DesktopConfigInput {
  printerName?: string
  printerWidth?: string
  autoPrint?: string
  autoPrintChannels?: string
  printCopies?: string
  scannerReady?: string
  autoStart?: string
}

export interface IfoodCancelReason {
  code: string
  description: string
}

export interface IfoodDispute {
  id: string
  disputeId: string
  ifoodOrderId: string | null
  displayId: string | null
  action: string | null
  timeoutAction: string | null
  expiresAt: string | null
  message: string | null
  handshakeType: string | null
  refundMaxCents: number | null
  connectionId?: string
  storeLabel?: string
}

/** Uma resposta pronta do cartão de um toque — calculada no servidor (lib/atendimento/cartao.ts no web). */
export interface RespostaCaso {
  id: string
  /** O botão: o verbo do que acontece. */
  rotulo: string
  /** O que o cliente recebe. */
  previa: string
  /** O que acontece além da mensagem (cancela, credita), ou null. */
  efeito: string | null
}

/** Caso que o atendente de WhatsApp encaminhou e espera alguém do turno decidir. */
export interface CasoAtendente {
  id: string
  conversationId: string
  telefone: string
  nome: string | null
  titulo: string
  motivo: string
  motivoTexto: string
  resumo: string | null
  ultimaDoCliente: string | null
  criadoEm: string
  esperandoMin: number
  pedido: { id: string; numero: string; status: string; statusTexto: string; totalCents: number; canal: string } | null
  respostas: RespostaCaso[]
  connectionId?: string
  storeLabel?: string
}

export type ResolverCasoResult =
  | { ok: true; mensagemEnviada: boolean; aviso: string | null }
  | { ok: false; error: string }

/** Uma loja ligada neste aparelho, como o servidor dela respondeu por último. */
export interface LojaLigada {
  id: string
  storeName: string | null
  online: boolean
  ifoodConectado: boolean
  ifoodPollingParadoSegundos: number | null
  /** Chave geral do cardápio próprio. Nulo: o servidor não disse. */
  cardapioLigado: boolean | null
  /** Pausa com hora para acabar (ISO), ou nulo. */
  pausadaAte: string | null
}

export interface StorePauseState {
  ok: boolean
  error?: string
  loja?: {
    /** Efetivo: chave geral ligada E dentro do horário. */
    aberta: boolean
    /** A chave geral (is_open_override). */
    overrideAtivo: boolean
    /** O relógio: está dentro de uma janela de funcionamento agora. */
    dentroDoHorario: boolean
    /** Pausa com hora para acabar (ISO). Ausente em servidor antigo. */
    pausadaAte?: string | null
    /** A pausa acaba com a loja fora do horário: quando ela abre de verdade, "amanhã às 11h". Ausente em servidor antigo. */
    abreDepoisDaPausa?: string | null
    /**
     * O servidor entende `minutos` para o cardápio. Sem isto a tela não oferece
     * a pausa com hora: servidor que ignora `minutos` fecha até alguém reabrir.
     */
    aceitaPausaComHora?: boolean
  }
  ifood?: {
    conectada: boolean
    pausada: boolean
    pausadaAte: string | null
    recebendo: boolean | null
    /** Motivo de o iFood não estar recebendo (ex.: "Fora do horário"), quando há. */
    motivo: string | null
  }
  food99?: {
    conectada: boolean
    /** sub_biz_status 2 (pausa temporária) ou 3 (fechada manualmente). */
    pausada: boolean
    subStatus: number | null
  }
}

export type UpdateStatusResult =
  | { ok: true; requested: boolean; message: string | null }
  | { ok: false; error: string }

export type CatalogoResult =
  | { ok: true; categorias: CatalogoCategoria[] }
  | { ok: false; error: string }

// ── Esgotar (GET /api/desktop/produtos, POST /api/desktop/produtos/[id]/esgotado) ──

/** Por que o item não pode ser pedido agora — `ItemIndisponivel` de types/index.ts do web. */
export interface ItemIndisponivel {
  motivo: 'esgotado' | 'fora_da_janela'
  /** Quem barrou: o próprio produto ou a categoria dele. */
  origem: 'produto' | 'categoria'
  /** Esgotado sem previsão de volta (até alguém reativar). */
  semPrevisao: boolean
  /** Selo curto: "Esgotado hoje", "Esgotado", "A partir das 18h". */
  selo: string
  /** Frase inteira: "Esgotado hoje.", "Disponível sex a dom, das 18h às 23h." */
  frase: string
}

export interface ProdutoEsgotar {
  id: string
  nome: string
  precoCents: number
  imagemUrl: string | null
  /** Valor cru de `sold_out_until`: ISO, 'infinity' ou null. */
  esgotadoAte: string | null
  /** "volta amanhã às 18h", "até você reativar"; null = não está esgotado. */
  voltaQuando: string | null
  indisponivel: ItemIndisponivel | null
}

export interface CategoriaEsgotar {
  id: string
  nome: string
  esgotadoAte: string | null
  voltaQuando: string | null
  indisponivel: ItemIndisponivel | null
  produtos: ProdutoEsgotar[]
}

export type ProdutosEsgotarResult =
  | { ok: true; categorias: CategoriaEsgotar[] }
  | { ok: false; error: string }

/** 'ate_abrir' = até a loja abrir de novo (calculado no servidor pelo horário); 'ate_reativar'; 'disponivel' = voltar a vender. */
export type ModoEsgotado = 'ate_abrir' | 'ate_reativar' | 'disponivel'

export type EsgotarProdutoResult =
  | {
      ok: true; id: string; esgotadoAte: string | null; voltaQuando: string | null
      /** O que aconteceu no iFood e na 99Food, em frase pronta do servidor. Nulo sem marketplace ligado ou em servidor antigo. */
      marketplaces: { frase: string; problema: boolean } | null
    }
  | { ok: false; error: string }

export interface PedidoBalcaoItemInput {
  productId: string
  variationId: string | null
  quantity: number
  notes: string | null
  addonSelections: { groupId: string; optionIds: string[] }[]
}

/** Mesmo shape que RequestedOrder em lib/order-validation.ts (app web) — parseRequestedOrder lê os dois. */
export interface PedidoBalcaoInput {
  items: PedidoBalcaoItemInput[]
  customerName: string
  customerPhone: string
  fulfillmentType: 'delivery' | 'pickup'
  cep: string | null
  address: string | null
  addressNumber: string | null
  addressComplement: string | null
  paymentMethod: string
  cardOnDelivery: boolean
  changeForCents: number | null
  notes: string | null
}

export type CriarPedidoBalcaoResult =
  | { ok: true; orderId: string; totalCents: number }
  | { ok: false; error: string }

export type ScanReadyResult =
  | {
      ok: true
      success: true
      requested: boolean
      label: string
      channel: string
      message: string | null
      connectionId: string
    }
  | { ok: false; error: string }

export interface PrinterInfo {
  name: string
  displayName: string
}

export type WhatsappConversationStatus = 'bot_active' | 'human_active' | 'awaiting_human' | 'closed'

export interface WhatsappStatusConversation {
  id: string
  phone: string
  status: 'awaiting_human' | 'human_active'
  handoffReason: string | null
  orderId: string | null
  updatedAt: string
  lastMessage: { role: string; content: string | null; createdAt: string } | null
  lastSeenAt: string | null
  /** Bot pediu atendente e ninguém atendeu ainda (calculado no servidor; ausente em servidor antigo). */
  aguardandoAtendente?: boolean
  /** De qual loja é esta conversa — ausente/vazia com uma loja só ligada. */
  connectionId?: string
  storeLabel?: string
}

export interface WhatsappConnectionState {
  connectionId: string
  storeLabel: string
  state: string
}

export interface WhatsappStatusResponse {
  conversations: WhatsappStatusConversation[]
  /** Uma por loja ligada — o WhatsApp é uma instância própria por loja, não um estado só. */
  connectionStates: WhatsappConnectionState[]
}

export interface WhatsappConversationDetail {
  id: string
  phone: string
  status: WhatsappConversationStatus
  handoff_reason: string | null
  order_id: string | null
  created_at: string
  updated_at: string
}

export interface WhatsappMessage {
  id: string
  conversation_id: string
  direction: 'inbound' | 'outbound'
  role: 'customer' | 'assistant' | 'tool' | 'human_agent'
  content: string | null
  created_at: string
}

export interface WhatsappMessagesResponse {
  conversation: WhatsappConversationDetail
  messages: WhatsappMessage[]
}

/** Estado da conexão de uma loja com o servidor (visto pelo vigia do processo principal). */
export type EstadoConexao = 'ok' | 'sem_rede' | 'nao_autorizado' | 'erro_servidor'

export type SaudeApp = {
  conexoes: { connectionId: string; label: string; estado: EstadoConexao; ultimoSucessoEm: number | null }[]
  /** relógio do servidor menos o deste aparelho, em ms (pelo header Date das respostas); 0 se desconhecido */
  diferencaRelogioMs: number
  /** impressão automática ligada sem impressora escolhida */
  autoPrintSemImpressora: boolean
}

export type FalhaImpressao = { orderId: string; rotulo: string; motivo: string; viasQueFaltaram: number }

/** Retorno de `printOrder`: `ok: false` com `error` quando nada saiu. */
export type ResultadoImpressao = { ok: true } | { ok: false; error: string }

declare global {
  interface Window {
    api: {
      /** Só o app Android preenche. Ausente = desktop (o preload do Electron não expõe). */
      plataforma?: 'android'
      getConfig: () => Promise<DesktopConfig>
      saveConfig: (config: DesktopConfigInput) => Promise<boolean>
      getPrinters: () => Promise<PrinterInfo[]>
      printOrder: (order: Order, includeReadyQr?: boolean) => Promise<ResultadoImpressao>
      fetchOrders: () => Promise<Order[]>
      /** offsetsPorConexao: quantas linhas DE CADA loja já apareceram — não um offset só compartilhado (ver fetch-order-history em main.ts). */
      fetchOrderHistory: (opts: { limit: number; offsetsPorConexao?: Record<string, number>; status?: OrderStatus | '' }) => Promise<{ orders: Order[]; hasMore: boolean }>
      updateOrderStatus: (id: string, status: OrderStatus, connectionId?: string) => Promise<UpdateStatusResult>
      scanOrderReady: (id: string, connectionId?: string) => Promise<ScanReadyResult>
      getCatalogo: (connectionId?: string) => Promise<CatalogoResult>
      criarPedidoBalcao: (pedido: PedidoBalcaoInput, connectionId?: string) => Promise<CriarPedidoBalcaoResult>
      /** Categorias e produtos ativos da loja, com o estado de venda de agora — para a tela Esgotar. */
      getProdutosEsgotar: (connectionId?: string) => Promise<ProdutosEsgotarResult>
      /** Esgota o produto (até abrir de novo / até reativar) ou devolve à venda, no cardápio próprio e também no iFood e na 99Food ligados. */
      esgotarProduto: (productId: string, modo: ModoEsgotado, connectionId?: string) => Promise<EsgotarProdutoResult>
      acknowledgeOrder: (id: string, connectionId?: string) => Promise<boolean>
      getIfoodCancelReasons: (id: string, connectionId?: string) => Promise<{ ok: boolean; reasons?: IfoodCancelReason[]; error?: string }>
      requestIfoodCancel: (id: string, code: string, description: string, connectionId?: string) => Promise<{ ok: boolean; error?: string }>
      getStorePauseState: (connectionId?: string) => Promise<StorePauseState>
      setStorePause: (
        body:
          | { alvo: 'loja'; acao: 'retomar' }
          /** Sem `minutos`, fecha até alguém reabrir. */
          | { alvo: 'loja'; acao: 'pausar'; minutos?: 15 | 30 | 60 }
          | { alvo: 'ifood'; acao: 'pausar'; minutos: number }
          | { alvo: 'ifood'; acao: 'retomar' }
          | { alvo: '99food'; acao: 'pausar'; pauseTime: 1 | 2 | 3 | 4 }
          | { alvo: '99food'; acao: 'retomar' },
        connectionId?: string
      ) => Promise<{ ok: boolean; error?: string }>
      getIfoodDisputes: () => Promise<{ disputas: IfoodDispute[] }>
      respondIfoodDispute: (disputeId: string, resposta: 'accept' | 'reject', motivo: string | null, connectionId?: string) => Promise<{ ok: boolean; error?: string }>
      /** Cartões de um toque de todas as lojas ligadas. Loja com servidor antigo (sem a rota) fica de fora, sem erro. */
      getCasos: () => Promise<{ casos: CasoAtendente[] }>
      /** `escolha`: id de uma resposta do cartão, `livre` (com `texto`) ou `encerrar`. */
      resolverCaso: (casoId: string, escolha: string, texto: string | null, connectionId?: string) => Promise<ResolverCasoResult>
      /** Marca o que aconteceu com o entregador, em lista fechada. `null` desfaz. */
      marcarEntregador: (orderId: string, designacaoId: string, motivo: string | null, connectionId?: string) => Promise<{ ok: boolean; error?: string }>
      onPrintError: (callback: (error: string) => void) => () => void
      /** Saúde do app (conexões, relógio, impressora). Emitido a cada ciclo do vigia e uma vez ao assinar. Pode faltar em build antigo: use `?.`. */
      onSaude?: (callback: (saude: SaudeApp) => void) => () => void
      /** Toda comanda que não saiu, automática ou manual. Pode faltar em build antigo: use `?.`. */
      onFalhaImpressao?: (callback: (falha: FalhaImpressao) => void) => () => void
      onNewOrder: (callback: (info: { id: string; label: string; canal: string; customerName: string; isPickup: boolean }) => void) => () => void
      /** Lista completa e pronta de pedidos, empurrada pelo processo principal — não é mais o renderer quem busca. */
      onOrdersUpdated: (callback: (orders: Order[]) => void) => () => void
      getStores: () => Promise<LojaLigada[]>
      addConnection: (url: string, token: string) => Promise<{ erro?: string }>
      /** Troca o código curto de pareamento pelo token longo e liga a loja. */
      pairDevice: (url: string, code: string) => Promise<{ erro?: string; storeName?: string | null }>
      removeConnection: (id: string) => Promise<{ ok: boolean }>
      getWhatsappStatus: () => Promise<WhatsappStatusResponse>
      getWhatsappMessages: (conversationId: string, connectionId?: string) => Promise<WhatsappMessagesResponse>
      sendWhatsappReply: (conversationId: string, message: string, connectionId?: string) => Promise<boolean>
      resumeWhatsappBot: (conversationId: string, connectionId?: string) => Promise<boolean>
      markWhatsappConversationSeen: (conversationId: string, connectionId?: string) => Promise<boolean>
      getNotificationSounds: () => Promise<NotificationSoundsResponse>
      minimizeWindow: () => Promise<void>
      toggleMaximizeWindow: () => Promise<boolean>
      isWindowMaximized: () => Promise<boolean>
      closeWindow: () => Promise<void>
      onWindowMaximizedChange: (callback: (maximized: boolean) => void) => () => void
    }
  }
}
