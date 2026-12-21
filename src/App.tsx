import { useCallback, useEffect, useRef, useState } from 'react'
import { BellOff, BellRing, Bike, History, LayoutGrid, Maximize2, MessageCircle, Minimize2, Minus, PackageX, Plus, Power, Printer, RefreshCw, Settings as SettingsIcon, WifiOff, X } from 'lucide-react'
import { OrderCard } from './components/OrderCard'
import { NovoPedido } from './components/NovoPedido'
import { Esgotar } from './components/Esgotar'
import { Settings } from './components/Settings'
import { WhatsappPanel } from './components/WhatsappPanel'
import { CancelIfoodDialog } from './components/CancelIfoodDialog'
import { StorePausePanel } from './components/StorePausePanel'
import { DisputasPanel } from './components/DisputasPanel'
import { CasosPanel } from './components/CasosPanel'
import { CapivaraMark } from './components/CapivaraMark'
import { FaixaAlertas } from './components/FaixaAlertas'
import { ConfirmarProvider, useConfirmar } from './components/Confirmar'
import { ehMarketplace, fmtMoney, KANBAN_COLUMNS, STATUS_LABELS, timeAgo, type Order, type OrderStatus } from './types'
import { rankStatus } from './orderFlow'
import { useBarcodeScanner } from './useBarcodeScanner'
import { orderLabel } from './orderLabel'
import { agoraServidor, aguardandoHorario, ANTECEDENCIA_DA_FILA_MIN, compararFilaCozinha, definirDiferencaRelogio, entregadorDoPedido, inicioDaContagem } from './orderTiming'
import type { CasoAtendente, FalhaImpressao, ResultadoImpressao, SaudeApp, ScanReadyResult, WhatsappConnectionState, WhatsappStatusConversation } from './electron-api'
import { getEstadoAudio, loadNotificationSounds, onEstadoAudio, playCasoAlert, playDriverArrivedAlert, playMessageAlert, playOrderAlert, silenciadoAteMs, silenciarAlertas, tentarLiberarAudio } from './notification-sound'

type Tab = 'kanban' | 'novo-pedido' | 'esgotar' | 'historico' | 'whatsapp' | 'settings'
const ALL_STATUSES: OrderStatus[] = [
  'pending', 'awaiting_payment', 'paid', 'preparing', 'ready_to_pickup', 'out_for_delivery', 'delivered', 'cancelled'
]
const HISTORY_PAGE_SIZE = 30

// O desktop repete a proteção da API: uma resposta antiga não pode colocar um
// Pix ou cartão online ainda pendente na tela, no som ou na impressão.
function isOperationalOrder(order: Order): boolean {
  return order.status !== 'awaiting_payment'
}

// O estado cru da Evolution ("close", "connecting") não diz o que fazer.
function traduzirEstadoWhatsapp(estado: string): string {
  if (estado === 'close') return 'reconecte pelo painel'
  if (estado === 'connecting') return 'reconectando'
  return estado
}

// Com uma loja só, `storeLabel` vem vazio (ver get-whatsapp-status em
// main.ts) e isto mostra só o estado. Com mais de uma, nomeia qual está
// desconectada.
function rotuloLojasDesconectadas(desconectadas: WhatsappConnectionState[]): string {
  if (desconectadas.length === 0) return ''
  const partes = desconectadas.map(cs => cs.storeLabel
    ? `${cs.storeLabel}: ${traduzirEstadoWhatsapp(cs.state)}`
    : traduzirEstadoWhatsapp(cs.state))
  return ` · ${partes.join(', ')}`
}

// "o iFood", "o 99Food" — a mensagem tem que dizer quem não respondeu.
function nomeMarketplace(channel: string | null | undefined): string {
  return channel === '99food' ? '99Food' : channel === 'ifood' ? 'iFood' : 'marketplace'
}

function impressaoOk(resultado: ResultadoImpressao): boolean {
  return resultado.ok === true
}

function erroImpressao(resultado: ResultadoImpressao): string {
  return resultado.ok === false ? resultado.error : 'a impressora não respondeu'
}

type TipoAviso = 'info' | 'erro'
interface Aviso { id: number; texto: string; tipo: TipoAviso }
const DURACAO_AVISO_MS: Record<TipoAviso, number> = { info: 6000, erro: 12000 }
const REPETIR_ALERTA_PEDIDO_MS = 45_000
const BUCKET_MS = 15000

function formatarContagem(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

type BotaoNavProps = {
  ativo: boolean
  rotulo: string
  onClick: () => void
  children: React.ReactNode
}

function BotaoNav({ ativo, rotulo, onClick, children }: BotaoNavProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={rotulo}
      aria-label={rotulo}
      aria-current={ativo ? 'page' : undefined}
      className={`relative flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors ${ativo ? 'text-[var(--primary)] bg-[var(--primary-tint)]' : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border-light)]'}`}
    >
      {children}
      <span>{rotulo}</span>
    </button>
  )
}

export default function App() {
  return (
    <ConfirmarProvider>
      <AppInterno />
    </ConfirmarProvider>
  )
}

function AppInterno() {
  const confirmar = useConfirmar()
  const [tab, setTab] = useState<Tab>('kanban')
  const [stores, setStores] = useState<{ id: string; storeName: string | null; online: boolean; ifoodConectado: boolean; ifoodPollingParadoSegundos: number | null }[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [autoPrint, setAutoPrint] = useState(true)
  const [scannerReady, setScannerReady] = useState(false)
  const [avisos, setAvisos] = useState<Aviso[]>([])
  const [saude, setSaude] = useState<SaudeApp | null>(null)
  const [falhasImpressao, setFalhasImpressao] = useState<FalhaImpressao[]>([])
  const [enviandoIds, setEnviandoIds] = useState<Set<string>>(new Set())
  const enviandoRef = useRef<Set<string>>(new Set())
  // Pedidos de balcão lançados NESTE aparelho: já foram vistos por quem os digitou.
  const proprioIdsRef = useRef<Set<string>>(new Set())
  const [, forcarRenderAudio] = useState(0)
  const [configured, setConfigured] = useState(false)

  const avisoSeqRef = useRef(0)
  const avisoTimersRef = useRef<Set<number>>(new Set())
  const tabAnteriorRef = useRef<Tab>('kanban')
  const hasLoadedOrdersRef = useRef(false)
  const driverStageRef = useRef<Map<string, string>>(new Map())
  // Pedido do iFood: o card anda NA HORA ao clicar; este mapa segura a posição
  // otimista até o servidor alcançar (evento do iFood chegou) ou o prazo estourar.
  const optimisticRef = useRef<Map<string, { status: OrderStatus; ts: number }>>(new Map())
  const [windowMaximized, setWindowMaximized] = useState(false)

  // Espelha `orders` — permite updateStatus/ackOrder lerem o pedido mais
  // recente sem precisar de `orders` como dependência do próprio useCallback,
  // o que os recriaria a cada leva nova e anularia o React.memo(OrderCard).
  const ordersRef = useRef<Order[]>([])
  function setOrdersSynced(updater: (previous: Order[]) => Order[]) {
    setOrders(previous => {
      const next = updater(previous)
      ordersRef.current = next
      return next
    })
  }

  // "Agora" para os cartões, em blocos de 15s — ver o comentário na prop
  // `agoraBucket` de OrderCard sobre por que não é só `Date.now()` no render.
  const [agoraBucket, setAgoraBucket] = useState(() => Math.floor(agoraServidor() / BUCKET_MS))

  // Temporizador próprio: sem ele o "atrasado X min" congelava quando a rede
  // caía, porque o bucket só avançava ao chegar uma lista nova.
  useEffect(() => {
    const id = window.setInterval(() => setAgoraBucket(Math.floor(agoraServidor() / BUCKET_MS)), BUCKET_MS)
    return () => window.clearInterval(id)
  }, [])

  // ── Pedidos novos não vistos (abrir o card reconhece) ──────────────────────
  // O "visto" é persistido no banco (orders.acknowledged_at) via API em vez
  // de ficar só em memória local — assim o alerta sincroniza entre todos os
  // dispositivos (esse app rodando em vários PCs + o admin web) e sobrevive
  // a reload/restart, já que a fonte de verdade não é mais o estado de uma
  // instância específica.
  // "Pendente" é o pedido que ainda espera o botão "Confirmar pedido". Um só
  // nome para a faixa, o chip do card e o botão. Agendado que ainda não chegou
  // a hora (coluna "Agendados") não conta: não é para aceitar agora, e não
  // pode tocar o alerta de pedido parado.
  const pendentes = orders.filter(order =>
    isOperationalOrder(order)
    && (order.status === 'pending' || order.status === 'paid')
    && !aguardandoHorario(order, agoraBucket * BUCKET_MS)
  )
  const pendentesNaoVistos = pendentes.filter(order => !order.acknowledged_at)

  const ackOrder = useCallback((orderId: string) => {
    // Lido ANTES do setOrders, igual o closure de `orders` fazia antes — o
    // connectionId de um pedido não muda, então não precisa refletir a
    // atualização que está prestes a acontecer.
    const connectionId = ordersRef.current.find(o => o.id === orderId)?.connectionId
    setOrdersSynced(previous => previous.map(order =>
      order.id === orderId && !order.acknowledged_at
        ? { ...order, acknowledged_at: new Date().toISOString() }
        : order
    ))
    void window.api.acknowledgeOrder(orderId, connectionId)
  }, [])

  // Aviso com tipo: erro fica mais tempo e não é atropelado por um informativo
  // (cada um tem o próprio prazo, empilhados).
  const notify = useCallback((mensagem: string, tipo: TipoAviso = 'info') => {
    const id = ++avisoSeqRef.current
    setAvisos(previous => [{ id, texto: mensagem, tipo }, ...previous].slice(0, 5))
    const timer = window.setTimeout(() => {
      avisoTimersRef.current.delete(timer)
      setAvisos(previous => previous.filter(a => a.id !== id))
    }, DURACAO_AVISO_MS[tipo])
    avisoTimersRef.current.add(timer)
  }, [])

  // Aplica uma lista fresca de pedidos ao estado — merge otimista, som de
  // entregador chegou, etc. Separado de loadOrders() porque hoje há DUAS
  // origens para essa lista: um fetch sob demanda (loadOrders) e o push do
  // processo principal (ver a assinatura de 'pedidos-atualizados' abaixo),
  // que já vem pronta e não precisa de outro fetch.
  const aplicarPedidosRecebidos = useCallback((data: Order[]) => {
    const operationalOrders = data.filter(isOperationalOrder)

    // Segura a posição otimista de pedido de marketplace até o servidor
    // alcançar (evento chegou) ou o prazo de 90s estourar.
    const agoraMerge = Date.now()
    const idsAtuais = new Set(operationalOrders.map(o => o.id))
    for (const idOpt of [...optimisticRef.current.keys()]) {
      if (!idsAtuais.has(idOpt)) optimisticRef.current.delete(idOpt)
    }
    const marketplaceSemConfirmacao: Order[] = []
    const comOtimista = operationalOrders.map(order => {
      const opt = optimisticRef.current.get(order.id)
      if (!opt) return order
      if (rankStatus(order.status) >= rankStatus(opt.status)) {
        optimisticRef.current.delete(order.id)
        return order
      }
      if (agoraMerge - opt.ts > 90_000) {
        optimisticRef.current.delete(order.id)
        marketplaceSemConfirmacao.push(order)
        return order
      }
      return { ...order, status: opt.status }
    })

    // Estabiliza a referência: reaproveita o objeto ANTERIOR quando o
    // conteúdo é idêntico. Todo pedido chega do IPC com objeto NOVO (clone
    // estruturado, sempre), então sem isto o React.memo(OrderCard) nunca
    // bateria uma comparação igual mesmo quando nada mudou de verdade — e
    // cada cartão redesenharia a cada leva à toa. JSON.stringify (não uma
    // lista de campos à mão) porque um campo novo em Order não pode virar um
    // bug silencioso de "esqueceram de comparar esse campo": o pior caso de
    // errar aqui é só um redesenho a mais, nunca um a menos.
    const anterioresPorId = new Map(ordersRef.current.map(o => [o.id, o]))
    const estabilizados = comOtimista.map(order => {
      const anterior = anterioresPorId.get(order.id)
      return (anterior && JSON.stringify(anterior) === JSON.stringify(order)) ? anterior : order
    })

    ordersRef.current = estabilizados
    setOrders(estabilizados)
    setAgoraBucket(Math.floor(agoraServidor() / BUCKET_MS))
    hasLoadedOrdersRef.current = true

    for (const recusado of marketplaceSemConfirmacao) {
      notify(`O ${nomeMarketplace(recusado.channel)} não confirmou o pedido #${orderLabel(recusado)} · ele voltou para a etapa anterior`, 'erro')
    }

    // Pedido de balcão lançado neste aparelho: quem digitou já o viu, então não
    // fica "pendente não visto" tocando de novo.
    for (const order of estabilizados) {
      if (proprioIdsRef.current.has(order.id) && !order.acknowledged_at) {
        queueMicrotask(() => ackOrder(order.id))
      }
    }

    // Pedido NOVO (alerta sonoro + toast + impressão) é responsabilidade do
    // PROCESSO PRINCIPAL agora (evento 'novo-pedido'), porque o timer do
    // renderer para quando a janela está minimizada / na bandeja. Aqui só
    // atualizamos o kanban na tela.

    // Som de "entregador chegou": na transição para o estágio na_loja, uma
    // vez por pedido. A primeira aparição não conta — só quando já vimos o
    // entregador antes noutro estágio.
    // Vale para iFood e 99Food (antes só o iFood tocava).
    const novoStages = new Map<string, string>()
    const chegaram: Order[] = []
    const agoraSom = agoraServidor()
    for (const order of operationalOrders) {
      const estagio = entregadorDoPedido(order, agoraSom)?.estagio
      if (!estagio) continue
      const anterior = driverStageRef.current.get(order.id)
      if (estagio === 'na_loja' && anterior && anterior !== 'na_loja') chegaram.push(order)
      novoStages.set(order.id, estagio)
    }
    driverStageRef.current = novoStages
    if (chegaram.length > 0) {
      playDriverArrivedAlert()
      notify(chegaram.length === 1
        ? `Entregador chegou na loja · pedido #${orderLabel(chegaram[0])}`
        : `Entregador chegou na loja · pedidos ${chegaram.map(o => `#${orderLabel(o)}`).join(', ')}`)
    }
  }, [notify, ackOrder])

  const loadOrders = useCallback(async () => {
    if (!hasLoadedOrdersRef.current) setLoading(true)

    try {
      const data = await window.api.fetchOrders()
      aplicarPedidosRecebidos(data)
    } catch {
      if (!hasLoadedOrdersRef.current) { ordersRef.current = []; setOrders([]) }
      notify('Não deu para atualizar os pedidos · confira a conexão com o servidor', 'erro')
    } finally {
      setLoading(false)
    }
  }, [notify, aplicarPedidosRecebidos])

  const readConfig = useCallback(async () => {
    const config = await window.api.getConfig()
    // Pergunta à lista, não aos campos de compatibilidade: é a lista que
    // manda desde que o computador pode atender mais de uma loja.
    const ready = config.connections.length > 0
    setConfigured(ready)
    setAutoPrint(config.autoPrint !== 'false')
    setScannerReady(config.scannerReady === 'true')

    // Os nomes das lojas vêm junto: sem servidor configurado não há a quem
    // perguntar, e com ele configurado a resposta muda se o código for trocado.
    if (ready) {
      const lista = await window.api.getStores().catch(() => [])
      setStores(lista)
    } else {
      setStores([])
    }

    return ready
  }, [])

  useEffect(() => {
    let active = true
    void readConfig().then(ready => {
      if (active && ready) void loadOrders()
      if (active && !ready) setLoading(false)
    })

    // A faixa de "comanda que não saiu" (onFalhaImpressao) já cobre o erro de
    // impressão, e fica na tela; o aviso em pílula só vale em build sem ela.
    const unsubscribeError = window.api.onFalhaImpressao
      ? () => {}
      : window.api.onPrintError(error => notify(`A comanda não saiu · ${error}`, 'erro'))

    // Pedido novo detectado pelo PROCESSO PRINCIPAL — que roda mesmo com a
    // janela minimizada / na bandeja, quando os timers do renderer congelam.
    // Ele já imprimiu a comanda e disparou a notificação nativa do SO; aqui
    // só complementamos com o som configurável e o aviso dentro do app.
    const unsubscribeNovoPedido = window.api.onNewOrder(info => {
      // Pedido que esta própria tela acabou de lançar no balcão: sem alerta
      // nem aviso por cima do total que a pessoa está olhando.
      if (proprioIdsRef.current.has(info.id)) return
      playOrderAlert()
      const origem = info.canal === 'ifood' ? 'iFood · '
        : info.canal === '99food' ? '99Food · '
        : info.canal === 'whatsapp' ? 'WhatsApp · '
        : ''
      const retirada = info.isPickup ? 'Retirada · ' : ''
      notify(`${retirada}${origem}Novo pedido #${info.label} · ${info.customerName}`)
      // Sem fetch aqui: o processo principal já manda 'pedidos-atualizados'
      // com a lista fresca ANTES deste evento, no mesmo ciclo (ver
      // vigiarPedidosNovos em main.ts) — buscar de novo seria a mesma
      // duplicação que este push existe para eliminar.
    })

    return () => {
      active = false
      unsubscribeError()
      unsubscribeNovoPedido()
    }
  }, [notify, loadOrders, readConfig])

  useEffect(() => {
    const timers = avisoTimersRef.current
    return () => { timers.forEach(t => window.clearTimeout(t)); timers.clear() }
  }, [])

  // Saúde do app (conexões, relógio, impressora), empurrada pelo vigia do
  // processo principal. Defensivo: um build sem `onSaude` só fica sem as faixas.
  useEffect(() => {
    const cancelar = window.api.onSaude?.(estado => {
      definirDiferencaRelogio(estado.diferencaRelogioMs)
      setAgoraBucket(Math.floor(agoraServidor() / BUCKET_MS))
      setSaude(estado)
    })
    return () => { cancelar?.() }
  }, [])

  // Comanda que não saiu: uma linha por pedido, até resolver ou dispensar.
  useEffect(() => {
    const cancelar = window.api.onFalhaImpressao?.(falha => {
      setFalhasImpressao(previous => [falha, ...previous.filter(f => f.orderId !== falha.orderId)])
    })
    return () => { cancelar?.() }
  }, [])

  // Estado do áudio e silêncio: re-renderiza quando muda e, enquanto mudo,
  // a cada segundo para a contagem andar.
  useEffect(() => onEstadoAudio(() => forcarRenderAudio(n => n + 1)), [])
  const silenciadoAte = silenciadoAteMs()
  useEffect(() => {
    if (!silenciadoAte) return
    const id = window.setInterval(() => {
      forcarRenderAudio(n => n + 1)
    }, 1000)
    return () => window.clearInterval(id)
  }, [silenciadoAte])

  // O alerta de pedido repete enquanto houver pedido pendente que ninguém viu
  // (o de cliente esperando atendente já repetia): venda parada não pode
  // depender de alguém ter ouvido a primeira vez.
  const temPendenteNaoVisto = pendentesNaoVistos.length > 0
  useEffect(() => {
    if (!temPendenteNaoVisto) return
    const id = window.setInterval(() => playOrderAlert(), REPETIR_ALERTA_PEDIDO_MS)
    return () => window.clearInterval(id)
  }, [temPendenteNaoVisto])

  // Kanban ao vivo: o processo principal busca (uma vez, para os dois) e
  // empurra a lista pronta por aqui — o renderer não faz mais o próprio
  // polling de /api/desktop/orders. Ver a doc de vigiarPedidosNovos em
  // main.ts para o motivo (dobrava as requisições sem necessidade).
  useEffect(() => {
    if (!configured) return
    return window.api.onOrdersUpdated(data => aplicarPedidosRecebidos(data))
  }, [configured, aplicarPedidosRecebidos])

  // Reconsulta o estado das lojas (nome, online, saúde do polling do iFood)
  // periodicamente — é o que alimenta os chips de "sem conexão" na barra.
  useEffect(() => {
    if (!configured) return
    const interval = window.setInterval(() => {
      void window.api.getStores().then(setStores).catch(() => {})
    }, 60000)
    return () => window.clearInterval(interval)
  }, [configured])

  // Sons: carrega depois de parear, ao voltar de Configurações e a cada hora —
  // antes eram buscados uma vez, antes do pareamento, e ficavam no padrão.
  useEffect(() => {
    if (!configured) return
    void loadNotificationSounds()
    const id = window.setInterval(() => { void loadNotificationSounds() }, 60 * 60 * 1000)
    return () => window.clearInterval(id)
  }, [configured])

  useEffect(() => {
    if (tabAnteriorRef.current === 'settings' && tab !== 'settings' && configured) void loadNotificationSounds()
    tabAnteriorRef.current = tab
  }, [tab, configured])

  // ── Histórico (pedidos com mais de 24h, fora do Kanban operacional) ────────
  const [historyOrders, setHistoryOrders] = useState<Order[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false)
  const [historyStatusFilter, setHistoryStatusFilter] = useState<OrderStatus | ''>('')
  const [historyHasMore, setHistoryHasMore] = useState(true)
  const historyRef = useRef<Order[]>([])
  useEffect(() => { historyRef.current = historyOrders }, [historyOrders])

  const loadHistory = useCallback(async (reset: boolean) => {
    reset ? setHistoryLoading(true) : setHistoryLoadingMore(true)
    try {
      // Por CONEXÃO, não um offset só: cada loja informa quantas linhas DELA
      // já estão na tela, contadas do que já carregamos — não uma divisão
      // igual do total. Loja sem nenhuma linha ainda carregada começa do 0.
      const offsetsPorConexao: Record<string, number> = {}
      if (!reset) {
        for (const order of historyOrders) {
          const connId = order.connectionId
          if (!connId) continue
          offsetsPorConexao[connId] = (offsetsPorConexao[connId] ?? 0) + 1
        }
      }
      const { orders: fetched, hasMore } = await window.api.fetchOrderHistory({
        limit: HISTORY_PAGE_SIZE,
        offsetsPorConexao,
        status: historyStatusFilter,
      })
      setHistoryOrders(previous => reset ? fetched : [...previous, ...fetched])
      setHistoryHasMore(hasMore)
    } catch {
      notify('Não deu para carregar o histórico · tente de novo em instantes', 'erro')
    } finally {
      setHistoryLoading(false)
      setHistoryLoadingMore(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyStatusFilter])

  useEffect(() => {
    if (tab === 'historico' && configured) void loadHistory(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, configured, historyStatusFilter])

  // ── WhatsApp (mesma cobertura do painel web: lista persistente + chat) ────
  // "Visto" é persistido no banco via IPC em vez de ficar só em memória
  // local — senão o alerta sonoro voltava toda vez que o app reiniciava ou
  // era usado em outro PC, mesmo já tendo sido lido.
  const [whatsappConversations, setWhatsappConversations] = useState<WhatsappStatusConversation[]>([])
  const [connectionStates, setConnectionStates] = useState<WhatsappConnectionState[]>([])
  const [openConversation, setOpenConversation] = useState<WhatsappStatusConversation | null>(null)

  // ── Cartões de um toque do atendente (degrau 3) ──
  // Mesmo ciclo de 10 s dos pedidos. A conversa que tem cartão não toca o
  // alerta de "cliente esperando atendente": quem decide é o cartão, com o som
  // discreto dele, e as duas coisas tocando juntas seriam o mesmo caso duas vezes.
  const [casos, setCasos] = useState<CasoAtendente[]>([])
  const conversasComCartao = new Set(casos.map(caso => caso.conversationId))

  const loadCasos = useCallback(async () => {
    try {
      const data = await window.api.getCasos()
      setCasos(data?.casos ?? [])
    } catch {
      // Silencioso: cartão é reforço; a conversa continua na aba do WhatsApp.
    }
  }, [])

  useEffect(() => {
    if (!configured) return
    const initialLoad = window.setTimeout(() => { void loadCasos() }, 1200)
    const interval = window.setInterval(() => { void loadCasos() }, 10_000)
    return () => {
      window.clearTimeout(initialLoad)
      window.clearInterval(interval)
    }
  }, [configured, loadCasos])

  const idsDosCasos = casos.map(caso => caso.id).join(',')
  const casosJaAlertadosRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const atuais = new Set(idsDosCasos ? idsDosCasos.split(',') : [])
    const temNovo = [...atuais].some(id => !casosJaAlertadosRef.current.has(id))
    casosJaAlertadosRef.current = atuais
    if (temNovo) playCasoAlert()
    if (atuais.size === 0) return
    // Lembrete baixo a cada 3 min enquanto houver cliente esperando decisão.
    const repeticao = window.setInterval(() => playCasoAlert(), 3 * 60_000)
    return () => window.clearInterval(repeticao)
  }, [idsDosCasos])

  const resolverCaso = useCallback(async (caso: CasoAtendente, escolha: string, texto: string | null) => {
    const resultado = await window.api.resolverCaso(caso.id, escolha, texto, caso.connectionId)
    if (!resultado.ok) {
      notify(`Não resolveu · ${resultado.error}`, 'erro')
      void loadCasos()
      return
    }
    setCasos(previous => previous.filter(c => c.id !== caso.id))
    if (resultado.aviso) notify(resultado.aviso, 'erro')
    else notify(escolha === 'encerrar' ? 'Caso encerrado · o atendente voltou à conversa' : 'Cliente respondido · o atendente voltou à conversa')
    void loadCasos()
  }, [notify, loadCasos])

  function conversationNeedsAttention(conversation: WhatsappStatusConversation): boolean {
    if (conversasComCartao.has(conversation.id)) return false
    // Bot pediu atendente e ninguém atendeu: a última mensagem ali é a despedida
    // do bot, então o critério de baixo sozinho nunca acendia este caso.
    if (conversation.aguardandoAtendente) return true
    if (!conversation.lastMessage || conversation.lastMessage.role !== 'customer') return false
    return !conversation.lastSeenAt || new Date(conversation.lastMessage.createdAt) > new Date(conversation.lastSeenAt)
  }

  const conversationsNeedingAttention = whatsappConversations.filter(conversationNeedsAttention)
  // Cada loja tem a própria instância — uma desconectada já é o suficiente
  // pro alerta, mesmo com as outras normais.
  const conexoesWhatsappDesconectadas = connectionStates.filter(cs => cs.state !== 'open')
  const whatsappDisconnected = conexoesWhatsappDesconectadas.length > 0
  const semImpressora = saude?.autoPrintSemImpressora === true && saude.conexoes.length > 0
  const hasUrgentAlert = pendentes.length > 0 || conversationsNeedingAttention.length > 0 || whatsappDisconnected

  // Alerta sonoro toca UMA vez quando aparece, não em laço até reconhecer. O
  // som do pedido dispara em loadOrders() a cada pedido novo; o de mensagem,
  // aqui, na transição para "precisa de atenção".

  // Antes o som dependia só de "há algo pendente ou não": bastava UMA conversa
  // antiga ficar pendente (propaganda de fornecedor, por exemplo) para o alerta
  // nunca mais tocar para ninguém. Agora toca a cada conversa NOVA que pede
  // atenção, e repete de minuto em minuto enquanto houver cliente esperando
  // atendente — é venda parada, não pode depender de alguém olhar a tela.
  const idsPedindoAtencao = conversationsNeedingAttention.map(conversation => conversation.id).join(',')
  const esperandoAtendente = whatsappConversations.filter(conversation => conversation.aguardandoAtendente && !conversasComCartao.has(conversation.id))
  const idsEsperandoAtendente = esperandoAtendente.map(conversation => conversation.id).join(',')
  const idsJaAlertadosRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    const atuais = new Set(idsPedindoAtencao ? idsPedindoAtencao.split(',') : [])
    const temNova = [...atuais].some(id => !idsJaAlertadosRef.current.has(id))
    idsJaAlertadosRef.current = atuais
    if (temNova) playMessageAlert()
  }, [idsPedindoAtencao])

  useEffect(() => {
    if (whatsappDisconnected) playMessageAlert()
  }, [whatsappDisconnected])

  useEffect(() => {
    if (!idsEsperandoAtendente) return
    const quantos = idsEsperandoAtendente.split(',').length
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && !document.hasFocus()) {
        new Notification('Cliente esperando atendente', {
          body: quantos > 1 ? `${quantos} conversas do WhatsApp aguardam resposta.` : 'Uma conversa do WhatsApp aguarda resposta.',
        })
      }
    } catch {
      // Notificação do sistema é reforço; o som e a faixa na tela continuam valendo.
    }
    const repeticao = window.setInterval(() => playMessageAlert(), 60_000)
    return () => window.clearInterval(repeticao)
  }, [idsEsperandoAtendente])

  const loadWhatsappStatus = useCallback(async () => {
    try {
      const data = await window.api.getWhatsappStatus()
      setWhatsappConversations(data.conversations ?? [])
      setConnectionStates(data.connectionStates ?? [])
    } catch {
      // Silencioso: não deve travar o resto do app se o WhatsApp estiver fora do ar.
    }
  }, [])

  useEffect(() => {
    if (!configured) return
    const initialLoad = window.setTimeout(() => { void loadWhatsappStatus() }, 800)
    const interval = window.setInterval(() => { void loadWhatsappStatus() }, 15000)
    return () => {
      window.clearTimeout(initialLoad)
      window.clearInterval(interval)
    }
  }, [configured, loadWhatsappStatus])

  function markConversationSeen(conversation: WhatsappStatusConversation) {
    const seenAt = new Date().toISOString()
    setWhatsappConversations(previous => previous.map(c =>
      c.id === conversation.id ? { ...c, lastSeenAt: seenAt, aguardandoAtendente: false } : c
    ))
    void window.api.markWhatsappConversationSeen(conversation.id, conversation.connectionId)
  }

  function openWhatsappConversation(conversation: WhatsappStatusConversation) {
    markConversationSeen(conversation)
    setOpenConversation(conversation)
  }

  function closeWhatsappConversation() {
    if (openConversation) markConversationSeen(openConversation)
    setOpenConversation(null)
  }

  const updateStatus = useCallback(async (id: string, status: OrderStatus) => {
    // Um clique por vez por pedido: com o botão travado (`enviando`) e esta
    // guarda, duas pessoas/toques não mandam a mesma etapa duas vezes.
    if (enviandoRef.current.has(id)) return

    // A conexão de origem viaja junto com o pedido. Sem ela, mudar o status de
    // um pedido da segunda loja iria para o servidor da primeira — que
    // responderia "não encontrado", ou acertaria outro pedido por acaso. Lido
    // de ordersRef (não do state `orders`) pra esta função manter identidade
    // estável entre renders — ver o comentário em ordersRef.
    // Pedido do Histórico não está no kanban: cai no `historyRef`.
    const alvo = ordersRef.current.find(o => o.id === id) ?? historyRef.current.find(o => o.id === id)
    const noKanban = ordersRef.current.some(o => o.id === id)
    const doMarketplace = alvo ? ehMarketplace(alvo.channel) : false
    const anterior = alvo?.status
    const rotulo = alvo ? orderLabel(alvo) : id.slice(0, 8).toUpperCase()

    enviandoRef.current.add(id)
    setEnviandoIds(new Set(enviandoRef.current))

    // Confirmar pelo botão também é "ter visto": o mesmo reconhecimento de abrir o card.
    if (noKanban && alvo && !alvo.acknowledged_at) ackOrder(id)

    // Resposta visual IMEDIATA para pedido de marketplace (iFood, 99Food): move
    // o card já e verifica com o marketplace em segundo plano. Se recusar ou
    // falhar, volta.
    if (doMarketplace && noKanban) {
      optimisticRef.current.set(id, { status, ts: Date.now() })
      setOrdersSynced(previous => previous.map(order => order.id === id ? { ...order, status } : order))
    }

    const aplicarNoHistorico = (novoStatus: OrderStatus) =>
      setHistoryOrders(previous => previous.map(order => order.id === id ? { ...order, status: novoStatus } : order))

    try {
      const res = await window.api.updateOrderStatus(id, status, alvo?.connectionId)

      if (!res.ok) {
        if (doMarketplace && anterior && noKanban) {
          optimisticRef.current.delete(id)
          setOrdersSynced(previous => previous.map(order => order.id === id ? { ...order, status: anterior } : order))
        }
        notify(res.error || `Não deu para atualizar o pedido #${rotulo} · tente de novo`, 'erro')
        return
      }
      if (res.requested) {
        // O marketplace aceitou processar. O card já está na posição nova; o
        // evento real confirma no próximo polling e o merge de loadOrders segura
        // a posição até lá (ou reverte no timeout de 90s). A mensagem já vem do
        // servidor nomeando o marketplace certo (ver applyOrderStatusChange).
        notify(res.message || `Pedido #${rotulo} enviado ao ${nomeMarketplace(alvo?.channel)} · aguardando a confirmação dele`)
        return
      }
      optimisticRef.current.delete(id)
      setOrdersSynced(previous => previous.map(order => order.id === id ? { ...order, status } : order))
      aplicarNoHistorico(status)
    } catch {
      if (doMarketplace && anterior && noKanban) {
        optimisticRef.current.delete(id)
        setOrdersSynced(previous => previous.map(order => order.id === id ? { ...order, status: anterior } : order))
      }
      notify(`Não deu para atualizar o pedido #${rotulo} · sem resposta do servidor`, 'erro')
    } finally {
      enviandoRef.current.delete(id)
      setEnviandoIds(new Set(enviandoRef.current))
    }
  }, [notify, ackOrder])

  // Mudar status a partir do Histórico mexe em pedido antigo e já fechado:
  // pergunta antes, como o painel web faz.
  const updateStatusHistorico = useCallback(async (id: string, status: OrderStatus) => {
    const alvo = historyRef.current.find(o => o.id === id)
    const rotulo = alvo ? orderLabel(alvo) : id.slice(0, 8).toUpperCase()
    const ok = await confirmar({
      titulo: `Mudar o pedido ${rotulo} para "${STATUS_LABELS[status]}"?`,
      descricao: 'Este pedido já saiu do kanban. A mudança vale para a loja e para o cliente que acompanha o pedido.',
      confirmarRotulo: `Mudar para ${STATUS_LABELS[status]}`,
      cancelarRotulo: 'Manter pedido',
      perigo: status === 'cancelled',
    })
    if (ok) await updateStatus(id, status)
  }, [confirmar, updateStatus])

  const markReadyByScan = useCallback(async (id: string, connectionId?: string): Promise<ScanReadyResult> => {
    const result = await window.api.scanOrderReady(id, connectionId)
    if (!result.ok) return result

    const pedidoVisivel = ordersRef.current.find((order) => order.id === id)
    if (pedidoVisivel) {
      if (result.requested) {
        optimisticRef.current.set(id, { status: 'ready_to_pickup', ts: Date.now() })
      } else {
        optimisticRef.current.delete(id)
      }
      setOrdersSynced((previous) => previous.map((order) =>
        order.id === id ? { ...order, status: 'ready_to_pickup' } : order
      ))
    }

    return result
  }, [])

  // Leitor de código de barras/QR do balcão: escanear a comanda impressa
  // marca o pedido como pronto sem procurar o card no kanban — ver
  // useBarcodeScanner.ts para a heurística de rajada de teclado.
  useBarcodeScanner({
    ordersRef,
    markReady: markReadyByScan,
    notify,
    enabled: configured && scannerReady,
  })

  const [cancelandoIfood, setCancelandoIfood] = useState<Order | null>(null)
  const [pausePanelOpen, setPausePanelOpen] = useState(false)

  // Devolve a mensagem de erro, ou null se a comanda saiu.
  const imprimirPedido = useCallback(async (order: Order): Promise<string | null> => {
    let resultado: ResultadoImpressao
    try {
      resultado = await window.api.printOrder(order)
    } catch {
      resultado = { ok: false, error: 'a impressora não respondeu' }
    }
    if (impressaoOk(resultado)) {
      setFalhasImpressao(previous => previous.filter(f => f.orderId !== order.id))
      return null
    }
    const motivo = erroImpressao(resultado)
    notify(`A comanda do pedido ${orderLabel(order)} não saiu · ${motivo}`, 'erro')
    return motivo
  }, [notify])

  const printOrder = useCallback(async (order: Order) => {
    const erro = await imprimirPedido(order)
    if (erro === null) notify(`Comanda do pedido ${orderLabel(order)} enviada para a impressora`)
  }, [imprimirPedido, notify])

  // "Imprimir de novo" da faixa: acha o pedido na tela (kanban ou histórico).
  async function reimprimirDaFaixa(orderId: string): Promise<string | null> {
    const pedido = ordersRef.current.find(o => o.id === orderId) ?? historyRef.current.find(o => o.id === orderId)
    if (!pedido) {
      const motivo = 'o pedido não está mais na tela'
      notify(`Não deu para reimprimir · ${motivo}. Abra o pedido e imprima por ele.`, 'erro')
      return motivo
    }
    const erro = await imprimirPedido(pedido)
    if (erro === null) notify(`Comanda do pedido ${orderLabel(pedido)} impressa`)
    return erro
  }

  async function toggleAutoPrint() {
    const nextValue = !autoPrint
    await window.api.saveConfig({ autoPrint: nextValue ? 'true' : 'false' })
    setAutoPrint(nextValue)
    notify(nextValue ? 'Impressão automática ativa' : 'Impressão automática pausada')
  }

  async function handleSettingsSaved() {
    const ready = await readConfig()
    if (ready) {
      hasLoadedOrdersRef.current = false
      await loadOrders()
      setTab('kanban')
    }
  }

  useEffect(() => {
    let active = true
    void window.api.isWindowMaximized().then(maximized => {
      if (active) setWindowMaximized(maximized)
    })
    const unsubscribe = window.api.onWindowMaximizedChange(setWindowMaximized)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  function toggleMaximizeWindow() {
    void window.api.toggleMaximizeWindow().then(setWindowMaximized)
  }

  function handleTitleBarDoubleClick(event: React.MouseEvent<HTMLDivElement>) {
    // Os botões ficam dentro da barra para parecerem nativos, mas dois cliques
    // neles não podem propagar e maximizar a janela por acidente.
    if ((event.target as HTMLElement).closest('button')) return
    toggleMaximizeWindow()
  }

  return (
    <div className={`h-screen flex flex-col bg-[var(--bg)] text-[var(--text)] select-none overflow-hidden ${windowMaximized ? '' : 'border border-[var(--border)] rounded-xl'}`}>
      <div
        className="barra-topo flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 py-1 pl-4 pr-0 bg-[var(--surface)] border-b border-[var(--border)] flex-shrink-0 shadow-[var(--shadow-sm)]"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        onDoubleClick={handleTitleBarDoubleClick}
      >
        <span className="flex items-center gap-2 text-[var(--primary)] font-bold text-sm">
          <CapivaraMark size={20} />
          {/* Com duas lojas, o nome de uma delas no cabeçalho seria mentira —
              a etiqueta de cada pedido é que diz de quem ele é. */}
          {stores.length === 1
            ? stores[0].storeName ?? 'Cardapia'
            : stores.length > 1
              ? `${stores.length} lojas`
              : 'Cardapia'}
        </span>

        {/* Loja fora do ar precisa aparecer: sem isso, a cozinha acha que
            simplesmente não chegou pedido daquela loja. */}
        {stores.filter((l) => !l.online).map((l) => (
          <span
            key={l.id}
            className="text-[11px] rounded-full border border-red-500/30 bg-red-500/10 text-[var(--danger)] px-2 py-0.5"
          >
            {l.storeName ?? 'Loja'} sem conexão
          </span>
        ))}
        {/* Polling do iFood parado = a loja sai do ar no iFood em silêncio. */}
        {stores
          .filter((l) => l.online && l.ifoodConectado && l.ifoodPollingParadoSegundos != null && l.ifoodPollingParadoSegundos > 180)
          .map((l) => (
            <span
              key={`ifood-${l.id}`}
              className="text-[11px] rounded-full border border-red-500/30 bg-red-500/10 text-[var(--danger)] px-2 py-0.5"
            >
              {stores.length > 1 ? `${l.storeName ?? 'Loja'} — ` : ''}iFood sem conexão há {Math.round((l.ifoodPollingParadoSegundos ?? 0) / 60)}min
            </span>
          ))}
        <div className="flex-1" />

        <div className="flex items-center gap-1 flex-wrap" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          {configured && (
            <>
              {/* Silêncio temporário: o indicador fica sempre visível, para
                  ninguém achar que o som está ligado (ou esquecer que mutou). */}
              {silenciadoAte > 0 ? (
                <button
                  type="button"
                  onClick={() => silenciarAlertas(0)}
                  title="Voltar o som dos alertas"
                  aria-label={`Alertas mudos por mais ${formatarContagem(silenciadoAte - Date.now())}. Tocar para voltar o som`}
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-bold bg-[var(--primary-tint)] text-[var(--primary-hover)] border border-amber-500/30"
                >
                  <BellOff size={14} aria-hidden="true" />
                  Mudo · {formatarContagem(silenciadoAte - Date.now())}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => silenciarAlertas(5)}
                  title="Silenciar os alertas sonoros por 5 minutos"
                  aria-label="Silenciar alertas por 5 minutos"
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border-light)] transition-colors"
                >
                  <BellOff size={14} aria-hidden="true" />
                  Silenciar 5 min
                </button>
              )}
              <button type="button" onClick={() => void loadOrders()} title="Atualizar pedidos" aria-label="Atualizar pedidos" className="p-1.5 rounded-lg hover:bg-[var(--border-light)] text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              </button>
              <button
                type="button"
                onClick={() => void toggleAutoPrint()}
                title={semImpressora ? 'Impressão automática ativa, mas sem impressora escolhida' : autoPrint ? 'Impressão automática ativa' : 'Impressão automática pausada'}
                aria-label={semImpressora ? 'Impressão automática ativa, mas sem impressora escolhida' : autoPrint ? 'Impressão automática ativa. Tocar para pausar' : 'Impressão automática pausada. Tocar para ativar'}
                className={`p-1.5 rounded-lg transition-colors ${semImpressora ? 'text-[var(--danger)] bg-red-500/10 hover:bg-red-500/20' : autoPrint ? 'text-[var(--success)] hover:bg-green-500/10' : 'text-[var(--text-xmuted)] hover:bg-[var(--border-light)]'}`}
              >
                <Printer size={14} />
              </button>
              <button
                type="button"
                onClick={() => setPausePanelOpen(v => !v)}
                title="Pausar a loja (cardápio próprio, iFood e 99Food)"
                aria-label="Pausar a loja (cardápio próprio, iFood e 99Food)"
                className={`p-1.5 rounded-lg transition-colors ${pausePanelOpen ? 'text-[var(--primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--border-light)]'}`}
              >
                <Power size={14} />
              </button>
            </>
          )}
          <BotaoNav ativo={tab === 'kanban'} rotulo="Pedidos" onClick={() => setTab('kanban')}>
            <LayoutGrid size={14} />
            {pendentes.length > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                {pendentes.length}
              </span>
            )}
          </BotaoNav>
          {configured && (
            <BotaoNav ativo={tab === 'novo-pedido'} rotulo="Novo pedido" onClick={() => setTab('novo-pedido')}>
              <Plus size={14} />
            </BotaoNav>
          )}
          {configured && (
            <BotaoNav ativo={tab === 'esgotar'} rotulo="Esgotar" onClick={() => setTab('esgotar')}>
              <PackageX size={14} />
            </BotaoNav>
          )}
          {configured && (
            <BotaoNav ativo={tab === 'whatsapp'} rotulo="WhatsApp" onClick={() => setTab('whatsapp')}>
              {whatsappDisconnected ? <WifiOff size={14} className="text-[var(--danger)]" /> : <MessageCircle size={14} />}
              {conversationsNeedingAttention.length > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                  {conversationsNeedingAttention.length}
                </span>
              )}
            </BotaoNav>
          )}
          {configured && (
            <BotaoNav ativo={tab === 'historico'} rotulo="Histórico" onClick={() => setTab('historico')}>
              <History size={14} />
            </BotaoNav>
          )}
          <BotaoNav ativo={tab === 'settings'} rotulo="Configurações" onClick={() => setTab('settings')}>
            <SettingsIcon size={14} />
          </BotaoNav>
        </div>
        {/* Minimizar/maximizar/fechar são da janela do Windows; no tablet não há janela. */}
        <div className={`ml-1 h-12 self-stretch border-l border-[var(--border)] ${window.api.plataforma === 'android' ? 'hidden' : 'flex'}`} style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          <button onClick={() => window.api.minimizeWindow()} title="Minimizar" aria-label="Minimizar" className="w-11 flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--border-light)] hover:text-[var(--text)] transition-colors">
            <Minus size={16} />
          </button>
          <button onClick={toggleMaximizeWindow} title={windowMaximized ? 'Restaurar' : 'Maximizar'} aria-label={windowMaximized ? 'Restaurar' : 'Maximizar'} className="w-11 flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--border-light)] hover:text-[var(--text)] transition-colors">
            {windowMaximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button onClick={() => window.api.closeWindow()} title="Fechar" aria-label="Fechar" className="w-11 flex items-center justify-center text-[var(--text-muted)] hover:bg-red-600 hover:text-white transition-colors">
            <X size={17} />
          </button>
        </div>
      </div>

      {/* Faixas fixas: valem em TODAS as abas e só saem quando o problema acaba. */}
      <FaixaAlertas
        saude={saude}
        falhas={falhasImpressao}
        onReimprimir={reimprimirDaFaixa}
        onDispensarFalha={orderId => setFalhasImpressao(previous => previous.filter(f => f.orderId !== orderId))}
        onAbrirConfiguracoes={() => setTab('settings')}
        audioBloqueado={getEstadoAudio() === 'bloqueado'}
        onLiberarAudio={tentarLiberarAudio}
      />

      {tab !== 'whatsapp' && tab !== 'settings' && (
        <DisputasPanel notify={notify} temIfood={stores.some(s => s.ifoodConectado)} />
      )}

      {tab !== 'settings' && <CasosPanel casos={casos} onResolver={resolverCaso} />}

      {hasUrgentAlert && tab !== 'whatsapp' && (
        <div className="flex items-center justify-between gap-3 flex-wrap px-3 py-2 bg-red-500/10 border-b border-red-500/30 flex-shrink-0">
          <div className="flex items-center gap-3 flex-wrap text-xs">
            {pendentes.length > 0 && (
              <span className="flex items-center gap-1.5 text-[var(--primary)] font-bold">
                {pendentes.length} pedido{pendentes.length > 1 ? 's' : ''} pendente{pendentes.length > 1 ? 's' : ''}
              </span>
            )}
            {whatsappDisconnected && (
              <span className="flex items-center gap-1.5 text-[var(--danger)] font-bold">
                <WifiOff size={12} /> WhatsApp desconectado{rotuloLojasDesconectadas(conexoesWhatsappDesconectadas)}
              </span>
            )}
            {conversationsNeedingAttention.length > 0 && (
              <span className="flex items-center gap-1.5 text-[var(--primary)] font-bold">
                <MessageCircle size={12} /> {conversationsNeedingAttention.length} cliente{conversationsNeedingAttention.length > 1 ? 's' : ''} esperando resposta no WhatsApp
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {pendentes.length > 0 && tab !== 'kanban' && (
              <button type="button" onClick={() => setTab('kanban')} className="text-[11px] px-2.5 py-1 rounded-lg bg-[var(--primary)] text-[var(--primary-fg)] font-bold">
                Ver pedidos
              </button>
            )}
            {conversationsNeedingAttention.length > 0 && (
              <button type="button" onClick={() => openWhatsappConversation(conversationsNeedingAttention[0])} className="text-[11px] px-2.5 py-1 rounded-lg bg-[var(--primary)] text-[var(--primary-fg)] font-bold">
                Ver conversa
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex-1 overflow-hidden">
        {tab === 'settings' && <div className="h-full overflow-y-auto"><Settings onSaved={() => void handleSettingsSaved()} /></div>}

        {tab === 'novo-pedido' && (
          <NovoPedido
            stores={stores}
            onPedidoCriado={({ totalCents, orderId }: { totalCents: number; orderId?: string }) => {
              // Este aparelho acabou de lançar o pedido: não toca o alerta de
              // "pedido novo" nem fica pendente-não-visto (o reconhecimento sai quando o pedido aparece na lista, com a conexão certa). Se o id não vier do
              // componente, o alerta toca como antes.
              if (orderId) {
                proprioIdsRef.current.add(orderId)
              }
              notify(`Pedido criado · ${fmtMoney(totalCents)}`)
              setTab('kanban')
            }}
          />
        )}

        {tab === 'esgotar' && (
          <Esgotar stores={stores.map(s => ({ id: s.id, storeName: s.storeName }))} notify={notify} />
        )}

        {tab === 'whatsapp' && (
          <div className="h-full overflow-y-auto p-3">
            {whatsappDisconnected && (
              <div className="flex items-center gap-1.5 text-[var(--danger)] font-bold text-sm rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 mb-3">
                <WifiOff size={14} /> WhatsApp desconectado{rotuloLojasDesconectadas(conexoesWhatsappDesconectadas)}
              </div>
            )}
            {whatsappConversations.length === 0 ? (
              <p className="text-center py-12 text-xs text-[var(--text-xmuted)]">Nenhuma conversa esperando atendente ou em atendimento manual no momento</p>
            ) : (
              <div className="space-y-2">
                {whatsappConversations.map(conversation => {
                  const needsAttention = conversationNeedsAttention(conversation)
                  return (
                    <button
                      key={conversation.id}
                      onClick={() => openWhatsappConversation(conversation)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left rounded-xl bg-[var(--card)] border border-[var(--border)] hover:bg-[var(--border-light)] transition-colors shadow-[var(--shadow-sm)]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {needsAttention && <span className="w-2 h-2 rounded-full bg-[var(--primary)] flex-shrink-0" />}
                          <span className="text-sm font-medium text-[var(--text)] truncate">{conversation.phone}</span>
                          <span className={`text-[11px] px-1.5 py-0.5 rounded-full border flex-shrink-0 ${
                            conversation.status === 'awaiting_human'
                              ? 'text-[var(--primary)] border-amber-500/30 bg-[var(--primary-tint)]'
                              : 'text-[var(--success)] border-green-500/30 bg-green-500/5'
                          }`}>
                            {conversation.status === 'awaiting_human' ? 'Aguardando atendente' : 'Atendimento manual'}
                          </span>
                          {/* A etiqueta da loja só aparece com mais de uma ligada — ver o mesmo padrão no OrderCard. */}
                          {conversation.storeLabel && (
                            <span className="text-[9px] text-[var(--text-muted)] truncate">{conversation.storeLabel}</span>
                          )}
                        </div>
                        {conversation.lastMessage?.content && (
                          <p className="text-xs text-[var(--text-muted)] truncate">{conversation.lastMessage.content}</p>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {openConversation && (
          <WhatsappPanel
            conversationId={openConversation.id}
            connectionId={openConversation.connectionId}
            onClose={closeWhatsappConversation}
            onChanged={() => void loadWhatsappStatus()}
          />
        )}

        {tab === 'historico' && (
          <div className="h-full overflow-y-auto p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[var(--text-muted)]">Pedidos com mais de 24h saem do kanban e ficam aqui com o status em que pararam.</p>
              <select
                value={historyStatusFilter}
                onChange={e => setHistoryStatusFilter(e.target.value as OrderStatus | '')}
                className="bg-[var(--surface)] border border-[var(--border)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--primary)] flex-shrink-0"
              >
                <option value="">Todos</option>
                {ALL_STATUSES.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
            </div>

            {historyLoading ? (
              <p className="text-center py-12 text-xs text-[var(--text-xmuted)]">Carregando...</p>
            ) : historyOrders.length === 0 ? (
              <p className="text-center py-12 text-xs text-[var(--text-muted)]">Nenhum pedido no histórico</p>
            ) : (
              <>
                <div className="space-y-2">
                  {historyOrders.map(order => (
                    <OrderCard key={order.id} order={order} onStatus={updateStatusHistorico} onPrint={printOrder} onCancelIfood={setCancelandoIfood} agoraBucket={agoraBucket} enviando={enviandoIds.has(order.id)} />
                  ))}
                </div>
                {historyHasMore && (
                  <button
                    onClick={() => void loadHistory(false)}
                    disabled={historyLoadingMore}
                    className="w-full text-xs py-2.5 rounded-xl border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)] transition-colors disabled:opacity-50"
                  >
                    {historyLoadingMore ? 'Carregando...' : 'Carregar mais'}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'kanban' && !configured && (
          <div className="h-full flex items-center justify-center">
            <div className="text-center space-y-3">
              <p className="font-semibold text-lg">Ligue {window.api.plataforma === 'android' ? 'este tablet' : 'este computador'} à sua loja</p>
              <p className="text-[var(--text-muted)] text-sm max-w-md mx-auto">
                No painel, em Integrações › Ligar um aparelho, gere um código de 8 caracteres e digite em Configurações.
              </p>
              <button type="button" onClick={() => setTab('settings')} className="mt-2 px-5 py-2.5 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-fg)] font-semibold rounded-xl text-sm">Abrir configurações</button>
            </div>
          </div>
        )}

        {tab === 'kanban' && configured && (() => {
          const agora = agoraBucket * BUCKET_MS
          // Agendado esperando a hora fica na coluna "Agendados" (por horário,
          // o mais cedo em cima); o resto segue a fila normal. "Agendados" só
          // aparece quando tem alguém nela — mesmo comportamento do painel web.
          const agendados = orders
            .filter(order => (order.status === 'pending' || order.status === 'paid') && aguardandoHorario(order, agora))
            .sort((a, b) => Date.parse(a.scheduled_for ?? '') - Date.parse(b.scheduled_for ?? ''))
          const colunas = KANBAN_COLUMNS.filter(column => column.id !== 'agendados' || agendados.length > 0)
          // Corridas: pedidos que saem com o mesmo entregador (grupo do iFood,
          // ou o mesmo entregador da 99 antes de coletar). Aparecem JUNTOS num
          // bloco só, na coluna do pedido mais atrasado na cozinha — é ele que
          // segura o entregador. Os outros saem das suas colunas.
          const porCorrida = new Map<string, Order[]>()
          for (const order of orders) {
            const e = entregadorDoPedido(order, agora)
            if (!e?.rotaChave || e.estagio === 'coletou') continue
            const lista = porCorrida.get(e.rotaChave) ?? []
            lista.push(order)
            porCorrida.set(e.rotaChave, lista)
          }
          const prontoParaSair = (o: Order) => o.status === 'ready_to_pickup' || o.status === 'out_for_delivery'
          const corridaDe = new Map<string, string>()
          const corridaEsperandoDe = new Set<string>()
          const grupoDe = new Map<string, Order[]>() // id do pedido "dono" do bloco → pedidos do bloco
          const dentroDeGrupo = new Set<string>()
          for (const lista of porCorrida.values()) {
            if (lista.length < 2) continue
            const ordenada = [...lista].sort((a, b) => rankStatus(a.status) - rankStatus(b.status) || compararFilaCozinha(a, b, agora))
            grupoDe.set(ordenada[0].id, ordenada)
            for (const order of lista) {
              const outros = lista.filter(o => o.id !== order.id)
              corridaDe.set(order.id, outros.map(o => orderLabel(o)).join(', '))
              if (outros.some(o => !prontoParaSair(o))) corridaEsperandoDe.add(order.id)
              if (order.id !== ordenada[0].id) dentroDeGrupo.add(order.id)
            }
          }
          const cartao = (order: Order) => (
            <OrderCard
              key={order.id}
              order={order}
              onStatus={updateStatus}
              onPrint={printOrder}
              onCancelIfood={setCancelandoIfood}
              onOpen={ackOrder}
              agoraBucket={agoraBucket}
              enviando={enviandoIds.has(order.id)}
              corrida={corridaDe.get(order.id)}
              corridaEsperando={corridaEsperandoDe.has(order.id)}
              compact
            />
          )
          // Bloco da corrida: os pedidos do mesmo entregador lado a lado, com
          // o que falta para ele sair.
          const cartaoOuGrupo = (order: Order, largo: boolean) => {
            const grupo = grupoDe.get(order.id)
            if (!grupo) return cartao(order)
            const faltam = grupo.filter(o => !prontoParaSair(o))
            const nome = entregadorDoPedido(order, agora)?.nome
            return (
              <section
                key={`corrida-${order.id}`}
                aria-label={`Mesmo entregador: ${grupo.length} pedidos`}
                className="col-span-2 rounded-lg border-2 border-violet-500 bg-violet-500/10 p-2"
              >
                <div className="flex items-center justify-between gap-2 px-0.5 pb-2">
                  <span className="flex items-center gap-1.5 text-sm font-black text-violet-800">
                    <Bike size={15} className="flex-shrink-0" aria-hidden />
                    Mesmo entregador{nome ? ` (${nome})` : ''} · {grupo.length} pedidos
                  </span>
                  <span className="text-xs font-bold text-violet-800">
                    {faltam.length === 0 ? 'tudo pronto' : `falta ${faltam.map(o => `#${orderLabel(o)}`).join(', ')}`}
                  </span>
                </div>
                <div className={largo ? 'grid grid-cols-2 gap-2 auto-rows-min items-start' : 'space-y-2'}>
                  {grupo.map(cartao)}
                </div>
              </section>
            )
          }
          return (
          <div className="h-full overflow-x-auto bg-[var(--bg)] p-3">
            {/* "Novos e em preparo" com o dobro do peso das outras — a coluna
                que sumiu ("Novos") virou peso extra pra ela, não um recálculo:
                a largura das outras três não muda em relação ao layout antigo.
                "Agendados", quando aparece, entra logo depois dela, com peso simples. */}
            <div className={`grid h-full gap-3 ${agendados.length > 0
              ? 'min-w-[1180px] grid-cols-[2fr_1fr_1fr_1fr_1fr]'
              : 'min-w-[980px] grid-cols-[2fr_1fr_1fr_1fr]'}`}>
            {colunas.map(column => {
              // A coluna é uma fila: pendência no topo, depois urgência
              // (vermelho → amarelo → verde), depois o mais velho. `.filter`
              // devolve array novo, então o `.sort` não mexe em `orders`.
              const columnOrders = column.id === 'agendados'
                ? agendados
                : orders
                    .filter(order => column.statuses.includes(order.status) && !aguardandoHorario(order, agora) && !dentroDeGrupo.has(order.id))
                    .sort((a, b) => compararFilaCozinha(a, b, agora))
              const ehPrep = column.id === 'prep'
              // Na coluna de preparo, quem ainda espera o aceite fica num bloco
              // fixo no topo — um pedido que ninguém confirmou não pode parecer
              // já estar sendo feito.
              const aguardandoAceite = ehPrep ? columnOrders.filter(order => order.status === 'pending' || order.status === 'paid') : []
              const aceitos = ehPrep ? columnOrders.filter(order => order.status !== 'pending' && order.status !== 'paid') : columnOrders
              const esperaMaisAntiga = aguardandoAceite.length > 0
                ? Math.min(...aguardandoAceite.map(order => inicioDaContagem(order)))
                : null
              const esperaTexto = esperaMaisAntiga !== null ? timeAgo(new Date(esperaMaisAntiga).toISOString(), agora) : ''
              const esperaLonga = esperaMaisAntiga !== null && agora - esperaMaisAntiga >= 5 * 60000
              return (
                <div key={column.id} className="min-w-0 flex flex-col overflow-hidden rounded-xl border border-[var(--border)] border-t-4 bg-[var(--surface)]" style={{ borderTopColor: column.accent }}>
                  <div className="flex items-center justify-between px-3 py-2.5 flex-shrink-0">
                    <span className="font-bold text-sm text-[var(--text)]">{column.label}</span>
                    <span className="text-xs font-bold rounded-full border border-[var(--border)] bg-white min-w-5 h-5 px-1 flex items-center justify-center" style={{ color: column.accent }}>{columnOrders.length}</span>
                  </div>
                  {column.id === 'agendados' && (
                    <p className="px-3 pb-2 -mt-1 text-[11px] text-[var(--text-muted)]">Entram na fila {ANTECEDENCIA_DA_FILA_MIN} min antes do horário.</p>
                  )}
                  <div className={`flex-1 overflow-y-auto border-t border-[var(--border)] bg-[var(--surface-muted)] p-2 ${
                    // Só a coluna de preparo ganha a largura extra do dobro —
                    // dois cards por linha, cada um do MESMO tamanho de sempre
                    // (items-start pra não esticar um card curto até a altura
                    // do vizinho mais alto na mesma linha).
                    ehPrep ? 'grid grid-cols-2 gap-2 auto-rows-min items-start' : 'space-y-2'
                  }`}>
                    {loading && columnOrders.length === 0 && <p className="col-span-2 text-center py-8 text-xs text-[var(--text-xmuted)]">Carregando...</p>}
                    {!loading && columnOrders.length === 0 && <p className="col-span-2 text-center py-8 px-3 text-xs text-[var(--text-muted)]">{ehPrep ? 'Nenhum pedido novo nem em preparo. Os pedidos novos entram aqui sozinhos.' : 'Nenhum pedido aqui. Eles entram nesta coluna sozinhos quando avançam de etapa.'}</p>}
                    {aguardandoAceite.length > 0 && (
                      <section
                        aria-label={`Aguardando você aceitar: ${aguardandoAceite.length}`}
                        className="col-span-2 rounded-lg border-2 border-amber-500 bg-amber-500/10 p-2"
                      >
                        <div className="flex items-center justify-between gap-2 px-0.5 pb-2">
                          <span className="flex items-center gap-1.5 text-sm font-black text-amber-800">
                            <BellRing size={15} className="flex-shrink-0" aria-hidden />
                            Aguardando você aceitar
                            <span className="min-w-5 h-5 px-1.5 rounded-full bg-amber-500 text-black text-xs font-black flex items-center justify-center">{aguardandoAceite.length}</span>
                          </span>
                          <span className={`text-xs font-bold tabular-nums ${esperaLonga ? 'text-[var(--danger)]' : 'text-amber-800'}`}>
                            {esperaTexto === 'agora'
                              ? 'chegou agora'
                              : `${aguardandoAceite.length > 1 ? 'o mais antigo espera' : 'espera'} há ${esperaTexto}`}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 auto-rows-min items-start">
                          {aguardandoAceite.map(o => cartaoOuGrupo(o, true))}
                        </div>
                      </section>
                    )}
                    {aguardandoAceite.length > 0 && aceitos.length > 0 && (
                      <p className="col-span-2 px-1 pt-1 text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">Em preparo · {aceitos.length}</p>
                    )}
                    {aceitos.map(o => cartaoOuGrupo(o, ehPrep))}
                  </div>
                </div>
              )
            })}
            </div>
          </div>
          )
        })()}
      </div>

      {/* Avisos: erro em vermelho e mais tempo na tela, texto inteiro (quebra de
          linha, sem cortar), e um aviso informativo não atropela um erro. */}
      {avisos.length > 0 && (
        <div className="fixed top-14 right-3 z-50 flex flex-col gap-2 w-[min(24rem,calc(100vw-1.5rem))] pointer-events-none">
          {avisos.map(aviso => (
            <div
              key={aviso.id}
              role={aviso.tipo === 'erro' ? 'alert' : 'status'}
              title={aviso.texto}
              className={`pointer-events-auto rounded-xl border px-3 py-2 text-xs font-medium shadow-[var(--shadow-md)] break-words select-text ${
                aviso.tipo === 'erro'
                  ? 'bg-red-50 border-red-500/40 text-[var(--danger)]'
                  : 'bg-[var(--primary-tint)] border-amber-500/30 text-[var(--primary-hover)]'
              }`}
              onClick={() => setAvisos(previous => previous.filter(a => a.id !== aviso.id))}
            >
              {aviso.texto}
            </div>
          ))}
        </div>
      )}

      {pausePanelOpen && (
        <StorePausePanel
          stores={stores.map(s => ({ id: s.id, storeName: s.storeName }))}
          onClose={() => setPausePanelOpen(false)}
          notify={notify}
          onAbrirEsgotar={() => { setPausePanelOpen(false); setTab('esgotar') }}
        />
      )}

      {cancelandoIfood && (
        <CancelIfoodDialog
          orderId={cancelandoIfood.id}
          channel={cancelandoIfood.channel}
          connectionId={cancelandoIfood.connectionId}
          onClose={() => setCancelandoIfood(null)}
          onRequested={() => void loadOrders()}
          notify={notify}
        />
      )}
    </div>
  )
}
