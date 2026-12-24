import { useCallback, useEffect, useRef, useState } from 'react'
import { NovoPedido } from './components/NovoPedido'
import { Esgotar } from './components/Esgotar'
import { Settings } from './components/Settings'
import { WhatsappPanel } from './components/WhatsappPanel'
import { Conversas } from './components/Conversas'
import { CancelIfoodDialog } from './components/CancelIfoodDialog'
import { StorePausePanel } from './components/StorePausePanel'
import { DisputasPanel } from './components/DisputasPanel'
import { CasosPanel } from './components/CasosPanel'
import { Avisos, Faixa, type WhatsappDaLoja } from './components/Avisos'
import { Cabecalho, type Tab } from './components/Cabecalho'
import { DetalhePedido } from './components/DetalhePedido'
import { Historico } from './components/Historico'
import { companheirosDeCorrida, Quadro } from './components/Quadro'
import { Botao, Vazio } from './components/pecas'
import { ConfirmarProvider, useConfirmar } from './components/Confirmar'
import { ehMarketplace, fmtMoney, STATUS_LABELS, type Order, type OrderStatus } from './types'
import { rankStatus } from './orderFlow'
import { useBarcodeScanner } from './useBarcodeScanner'
import { orderLabel } from './orderLabel'
import { avisoDoCardapio } from './cardapio'
import { marketplaceComArtigo } from './canais'
import { COMO_PEGAR_O_CODIGO } from './pareamento'
import { horaDe } from './quando'
import { agoraServidor, aguardandoHorario, definirDiferencaRelogio, entregadorDoPedido } from './orderTiming'
import type { CasoAtendente, FalhaImpressao, LojaLigada, ResultadoImpressao, SaudeApp, ScanReadyResult, WhatsappStatusConversation } from './electron-api'
import { getEstadoAudio, loadNotificationSounds, onEstadoAudio, playCasoAlert, playDriverArrivedAlert, playMessageAlert, playOrderAlert, silenciadoAteMs, tentarLiberarAudio } from './notification-sound'

const HISTORY_PAGE_SIZE = 30

// O desktop repete a proteção da API: uma resposta antiga não pode colocar um
// Pix ou cartão online ainda pendente na tela, no som ou na impressão.
function isOperationalOrder(order: Order): boolean {
  return order.status !== 'awaiting_payment'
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
  const [stores, setStores] = useState<LojaLigada[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  // Última carga pedida por esta tela falhou: sem lista, a tela não pode dizer "nenhum pedido".
  const [falhouCarga, setFalhouCarga] = useState(false)
  const [atualizadoEm, setAtualizadoEm] = useState<number | null>(null)
  const [abertoId, setAbertoId] = useState<string | null>(null)
  // Aberto pelo sinal do cartão: a folha já desce até o aviso do entregador.
  const [noAvisoId, setNoAvisoId] = useState<string | null>(null)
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
  // o que os recriaria a cada leva nova e anularia o React.memo dos cartões.
  const ordersRef = useRef<Order[]>([])
  function setOrdersSynced(updater: (previous: Order[]) => Order[]) {
    setOrders(previous => {
      const next = updater(previous)
      ordersRef.current = next
      return next
    })
  }

  // "Agora" para os cartões, em blocos de 15s — ver o comentário na prop
  // `agoraBucket` do quadro sobre por que não é só `Date.now()` no render.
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
    // estruturado, sempre), então sem isto o React.memo dos cartões nunca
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
    setFalhouCarga(false)
    setAtualizadoEm(Date.now())

    for (const recusado of marketplaceSemConfirmacao) {
      notify(`${marketplaceComArtigo(recusado.channel).O} não confirmou o pedido ${orderLabel(recusado)}. Ele voltou para a etapa anterior.`, 'erro')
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
        ? `Entregador chegou para o pedido ${orderLabel(chegaram[0])}`
        : `Entregador chegou para os pedidos ${chegaram.map(o => orderLabel(o)).join(', ')}`)
    }
  }, [notify, ackOrder])

  const loadOrders = useCallback(async () => {
    if (!hasLoadedOrdersRef.current) setLoading(true)

    try {
      const data = await window.api.fetchOrders()
      aplicarPedidosRecebidos(data)
    } catch {
      // Sem nenhuma carga ainda, a tela inteira já diz que falhou; o recado seria a mesma frase duas vezes.
      if (!hasLoadedOrdersRef.current) { ordersRef.current = []; setOrders([]); setFalhouCarga(true) }
      else notify('Não deu para atualizar os pedidos: o servidor não respondeu. Confira a internet.', 'erro')
    } finally {
      setLoading(false)
    }
  }, [notify, aplicarPedidosRecebidos])

  // Loja que não respondeu agora mantém o que se sabia do cardápio dela: a
  // internet cair não reabre a loja.
  const receberLojas = useCallback((lista: LojaLigada[]) => {
    setStores(anteriores => lista.map(loja => {
      const antes = loja.online ? undefined : anteriores.find(a => a.id === loja.id)
      return antes ? { ...loja, cardapioLigado: antes.cardapioLigado, pausadaAte: antes.pausadaAte } : loja
    }))
  }, [])

  const loadStores = useCallback(
    () => window.api.getStores().then(receberLojas).catch(() => {}),
    [receberLojas],
  )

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
      receberLojas(await window.api.getStores().catch(() => []))
    } else {
      setStores([])
    }

    return ready
  }, [receberLojas])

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
      : window.api.onPrintError(error => notify(`A comanda não saiu: ${error}`, 'erro'))

    // Pedido novo detectado pelo PROCESSO PRINCIPAL — que roda mesmo com a
    // janela minimizada / na bandeja, quando os timers do renderer congelam.
    // Ele já imprimiu a comanda e disparou a notificação nativa do SO; aqui
    // só complementamos com o som configurável e o aviso dentro do app.
    const unsubscribeNovoPedido = window.api.onNewOrder(info => {
      // Pedido que esta própria tela acabou de lançar no balcão: sem alerta
      // nem aviso por cima do total que a pessoa está olhando.
      if (proprioIdsRef.current.has(info.id)) return
      playOrderAlert()
      const origem = info.canal === 'ifood' ? ' do iFood'
        : info.canal === '99food' ? ' da 99Food'
        : info.canal === 'whatsapp' ? ' do WhatsApp'
        : ''
      const retirada = info.isPickup ? ', para retirada' : ''
      notify(`Pedido novo${origem}: ${info.label}, ${info.customerName}${retirada}`)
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
    const interval = window.setInterval(() => { void loadStores() }, 60000)
    return () => window.clearInterval(interval)
  }, [configured, loadStores])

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
  const [historyFalhou, setHistoryFalhou] = useState(false)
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
      setHistoryFalhou(false)
    } catch {
      setHistoryFalhou(true)
      notify('Não deu para carregar o histórico: o servidor não respondeu. Tente de novo.', 'erro')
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
  const [connectionStates, setConnectionStates] = useState<WhatsappDaLoja[]>([])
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
      notify(`O caso não foi resolvido: ${resultado.error}`, 'erro')
      void loadCasos()
      return
    }
    setCasos(previous => previous.filter(c => c.id !== caso.id))
    if (resultado.aviso) notify(resultado.aviso, 'erro')
    else notify(escolha === 'encerrar' ? 'Caso encerrado. O atendente voltou à conversa.' : 'Cliente respondido. O atendente voltou à conversa.')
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
  // Queda certa é só 'close', e só ela toca o som. 'connecting' costuma se
  // resolver sozinho e 'erro' quer dizer que o servidor não soube dizer: os dois
  // só viram faixa quando demoram (Avisos.tsx). Loja que nunca ligou o WhatsApp
  // responde 404 e nem entra nesta lista.
  const whatsappDisconnected = connectionStates.some(cs => cs.state === 'close')
  const semImpressora = saude?.autoPrintSemImpressora === true && saude.conexoes.length > 0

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
      // Desde quando cada loja está neste estado: "reconectando" há dez segundos
      // é normal, há cinco minutos é a loja sem responder ninguém.
      setConnectionStates(anteriores => (data.connectionStates ?? []).map(nova => {
        const antes = anteriores.find(a => a.connectionId === nova.connectionId)
        return {
          ...nova,
          desde: antes?.state === nova.state ? antes.desde : agoraServidor(),
          emUso: antes?.emUso || nova.state !== 'erro' || (data.conversations ?? []).some(c => c.connectionId === nova.connectionId),
        }
      }))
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
        notify(res.error || `Não deu para atualizar o pedido ${rotulo}. Tente de novo.`, 'erro')
        return
      }
      if (res.requested) {
        // O marketplace aceitou processar. O card já está na posição nova; o
        // evento real confirma no próximo polling e o merge de loadOrders segura
        // a posição até lá (ou reverte no timeout de 90s). A mensagem já vem do
        // servidor nomeando o marketplace certo (ver applyOrderStatusChange).
        notify(res.message || `Pedido ${rotulo} enviado. Falta ${marketplaceComArtigo(alvo?.channel).o} confirmar.`)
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
      notify(`Não deu para atualizar o pedido ${rotulo}: o servidor não respondeu.`, 'erro')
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
      descricao: 'Este pedido já saiu da fila. A mudança vale para a loja e para o cliente que acompanha o pedido.',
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
    notify(`A comanda do pedido ${orderLabel(order)} não saiu: ${motivo}`, 'erro')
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
      notify(`Não deu para reimprimir: ${motivo}. Ache o pedido no Histórico e imprima por ele.`, 'erro')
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
    notify(nextValue ? 'Impressão automática ligada' : 'Impressão automática desligada. As comandas não saem sozinhas.')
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

  const agora = agoraBucket * BUCKET_MS
  // O pedido aberto é procurado de novo a cada leva: o detalhe anda com a fila.
  // Do Histórico, mudar a etapa pergunta antes.
  const aberto = abertoId ? orders.find(o => o.id === abertoId) ?? historyOrders.find(o => o.id === abertoId) ?? null : null
  const abertoNaFila = aberto !== null && orders.some(o => o.id === aberto.id)

  // Abrir o pedido é "ter visto": o alerta para em todos os aparelhos.
  const abrirPedido = useCallback((id: string, noAviso = false) => {
    if (ordersRef.current.some(o => o.id === id)) ackOrder(id)
    setNoAvisoId(noAviso ? id : null)
    setAbertoId(id)
  }, [ackOrder])

  const conversasEsperando = conversationsNeedingAttention.length

  const [reabrindoId, setReabrindoId] = useState<string | null>(null)
  // Só o cardápio próprio: iFood e 99Food têm chave própria em Pausar loja.
  async function reabrirCardapio(loja: LojaLigada) {
    const ok = await confirmar({
      titulo: `Reabrir o cardápio próprio${stores.length > 1 && loja.storeName ? ` da ${loja.storeName}` : ''}?`,
      descricao: 'Volta a receber pedidos do site e do WhatsApp, dentro do horário da loja. O iFood e a 99Food não mudam.',
      confirmarRotulo: 'Reabrir cardápio',
      cancelarRotulo: 'Manter fechado',
    })
    if (!ok) return
    setReabrindoId(loja.id)
    const res = await window.api.setStorePause({ alvo: 'loja', acao: 'retomar' }, loja.id).catch(() => ({ ok: false, error: undefined }))
    if (res.ok) notify('Cardápio próprio reaberto. Volta a seguir o horário.')
    else notify(res.error || 'O cardápio continua fechado: o servidor não respondeu. Tente de novo.', 'erro')
    await loadStores()
    setReabrindoId(null)
  }

  return (
    <div className={`flex h-screen select-none flex-col overflow-hidden bg-white text-base text-grafite ${windowMaximized || window.api.plataforma === 'android' ? '' : 'border border-campo'}`}>
      <Cabecalho
        tab={tab}
        onTab={setTab}
        configurado={configured}
        contadores={{ kanban: pendentes.length, whatsapp: conversasEsperando }}
        silenciadoAte={silenciadoAte}
        carregando={loading}
        atualizadoAs={atualizadoEm ? horaDe(atualizadoEm) : null}
        onAtualizar={() => void loadOrders()}
        impressao={semImpressora ? 'sem-impressora' : autoPrint ? 'ligada' : 'pausada'}
        onImpressao={() => void toggleAutoPrint()}
        cardapio={avisoDoCardapio(stores, agora)}
        onPausar={() => setPausePanelOpen(v => !v)}
        pausaAberta={pausePanelOpen}
        janela={window.api.plataforma !== 'android'}
        maximizada={windowMaximized}
        onMaximizar={toggleMaximizeWindow}
      />

      {/* Valem em todas as telas e só saem quando o problema acaba. */}
      <div className="shrink-0">
        <Avisos
          agora={agora}
          lojas={stores}
          saude={saude}
          whatsapp={connectionStates}
          pedidos={pendentes}
          onVerPedido={id => { setTab('kanban'); abrirPedido(id) }}
          falhas={falhasImpressao}
          onReimprimir={reimprimirDaFaixa}
          onDispensarFalha={orderId => setFalhasImpressao(previous => previous.filter(f => f.orderId !== orderId))}
          onAbrirConfiguracoes={secao => {
            setTab('settings')
            // Depois de a tela montar: a seção pode estar abaixo da dobra.
            window.setTimeout(() => document.getElementById(`config-${secao}`)?.scrollIntoView({ block: 'start' }), 50)
          }}
          audioBloqueado={getEstadoAudio() === 'bloqueado'}
          onLiberarAudio={tentarLiberarAudio}
        />
        {tab !== 'kanban' && pendentes.length > 0 && (
          <Faixa tom="amarela" acoes={<Botao onClick={() => setTab('kanban')}>Ver pedidos</Botao>}>
            {pendentes.length === 1 ? '1 pedido esperando você confirmar' : `${pendentes.length} pedidos esperando você confirmar`}
          </Faixa>
        )}
        {tab !== 'whatsapp' && tab !== 'settings' && (
          <DisputasPanel notify={notify} temIfood={stores.some(s => s.ifoodConectado)} />
        )}
        {/* Lado a lado quando há largura: dois recados não podem custar duas linhas da fila. */}
        <div className="flex flex-wrap [&>*]:grow [&>*]:basis-[34rem]">
        {tab !== 'settings' && <CasosPanel casos={casos} agora={agora} onResolver={resolverCaso} />}
        {tab !== 'whatsapp' && conversasEsperando > 0 && (
          <Faixa tom="branca" acoes={<Botao onClick={() => openWhatsappConversation(conversationsNeedingAttention[0])}>Ver conversa</Botao>}>
            {conversasEsperando === 1 ? '1 cliente espera resposta no WhatsApp' : `${conversasEsperando} clientes esperam resposta no WhatsApp`}
          </Faixa>
        )}
        </div>
      </div>

      <main className="min-h-0 flex-1 overflow-hidden">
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
              notify(`Pedido criado: ${fmtMoney(totalCents)}`)
              setTab('kanban')
            }}
          />
        )}

        {tab === 'esgotar' && (
          <Esgotar stores={stores.map(s => ({ id: s.id, storeName: s.storeName }))} notify={notify} />
        )}

        {tab === 'whatsapp' && (
          <Conversas conversas={whatsappConversations} precisaDeResposta={conversationNeedsAttention} agora={agora} onAbrir={openWhatsappConversation} />
        )}

        {tab === 'historico' && (
          <Historico
            orders={historyOrders}
            agora={agora}
            carregando={historyLoading}
            carregandoMais={historyLoadingMore}
            falhou={historyFalhou}
            temMais={historyHasMore}
            filtro={historyStatusFilter}
            onFiltro={setHistoryStatusFilter}
            onMais={() => void loadHistory(false)}
            onTentarDeNovo={() => void loadHistory(true)}
            onAbrir={abrirPedido}
          />
        )}

        {tab === 'kanban' && !configured && !loading && (
          <Vazio
            titulo={`Ligue ${window.api.plataforma === 'android' ? 'este tablet' : 'este computador'} à sua loja`}
            acao={<Botao variante="primario" grande onClick={() => setTab('settings')}>Digitar o código</Botao>}
          >
            {COMO_PEGAR_O_CODIGO}
          </Vazio>
        )}

        {tab === 'kanban' && configured && (
          <Quadro
            orders={orders}
            agora={agora}
            atualizadoAs={atualizadoEm ? horaDe(atualizadoEm) : null}
            carregando={loading}
            falhou={falhouCarga}
            onTentarDeNovo={() => void loadOrders()}
            onAbrir={abrirPedido}
            onStatus={updateStatus}
            enviandoIds={enviandoIds}
            lojas={stores}
            onReabrirCardapio={loja => void reabrirCardapio(loja)}
            reabrindoId={reabrindoId}
          />
        )}
      </main>

      {aberto && (
        <DetalhePedido
          key={aberto.id}
          order={aberto}
          agora={agora}
          outros={companheirosDeCorrida(orders, agora).get(aberto.id)?.outros ?? []}
          enviando={enviandoIds.has(aberto.id)}
          irAoAviso={noAvisoId === aberto.id}
          onFechar={() => setAbertoId(null)}
          onStatus={abertoNaFila ? updateStatus : updateStatusHistorico}
          onPrint={printOrder}
          onCancelMarketplace={setCancelandoIfood}
        />
      )}

      {openConversation && (
        <WhatsappPanel
          conversationId={openConversation.id}
          connectionId={openConversation.connectionId}
          onClose={closeWhatsappConversation}
          onChanged={() => void loadWhatsappStatus()}
        />
      )}

      {pausePanelOpen && (
        <StorePausePanel
          stores={stores.map(s => ({ id: s.id, storeName: s.storeName }))}
          onClose={() => setPausePanelOpen(false)}
          notify={notify}
          aoMudarCardapio={loadStores}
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

      {/* Recados do que acabou de acontecer: erro fica mais tempo, texto inteiro,
          e um informativo não atropela um erro. No canto de baixo, para não
          cobrir o topo da fila nem o botão recém-tocado. */}
      {avisos.length > 0 && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 flex-col-reverse gap-2">
          {avisos.map(aviso => (
            <button
              key={aviso.id}
              type="button"
              title="Tocar para dispensar"
              onClick={() => setAvisos(previous => previous.filter(a => a.id !== aviso.id))}
              className={`pointer-events-auto min-h-toque break-words rounded px-4 py-3 text-left font-semibold leading-snug text-white shadow-flutua ${aviso.tipo === 'erro' ? 'bg-perigo' : 'bg-grafite'}`}
            >
              <span role={aviso.tipo === 'erro' ? 'alert' : 'status'}>{aviso.texto}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
