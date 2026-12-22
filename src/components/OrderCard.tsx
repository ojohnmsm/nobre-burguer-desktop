import { memo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Printer, Clock, Phone, MapPin, MessageSquare, Store, Bike, Loader2, CalendarClock, Banknote, CircleCheck } from 'lucide-react'
import { Order, OrderStatus, STATUS_LABELS, PAYMENT_LABELS, fmtMoney, timeAgo , ehMarketplace, situacaoPagamento, type CobrancaMarketplace } from '../types'
import { numeroCompleto, orderLabel } from '../orderLabel'
import { useConfirmar } from './Confirmar'
import { origemDoPedido, proximaEtapa } from '../orderFlow'
import { aguardandoHorario, entregadorDoPedido, fraseEntregador, horaLocal, inicioDaContagem, nivelUrgencia, preparoInfo, textoEntrega99Food, type EntregadorInfo } from '../orderTiming'
import { observacaoSemAgendamento, rotuloCurtoAgendado } from '../agendamento'
import canalIfood from '../assets/canais/canal-ifood.png'
import canal99Food from '../assets/canais/canal-99food.png'
import canalSite from '../assets/canais/canal-site.png'
import canalWhatsapp from '../assets/canais/canal-whatsapp.png'

const STATUS_COLORS: Record<OrderStatus, string> = {
  pending:          'text-[var(--text-muted)] border-[var(--border)]',
  awaiting_payment: 'text-[var(--primary)] border-amber-300',
  paid:             'text-[var(--success)] border-green-300',
  preparing:        'text-blue-700 border-blue-300',
  ready_to_pickup:  'text-teal-700 border-teal-300',
  out_for_delivery: 'text-purple-700 border-purple-300',
  delivered:        'text-[var(--text-xmuted)] border-[var(--border)]',
  cancelled:        'text-[var(--danger)] border-red-300',
}

function SeloPagamento({ order }: { order: Order }) {
  const { texto, cobrar } = situacaoPagamento(order)
  const valor = cobrar ? ` · ${fmtMoney(order.total_cents)}` : ''
  return (
    <span className={`inline-block mt-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${
      cobrar ? 'text-[var(--danger)] border-red-300 bg-red-50' : 'text-[var(--success)] border-green-300 bg-green-50'
    }`}>
      {texto}{valor}
    </span>
  )
}

/**
 * Quem cobra o quê na porta, num pedido de marketplace — no cartão fechado
 * também. O valor é o que o cliente pagou no app (vem do servidor em
 * `cobranca_marketplace`), não o `total_cents` da loja, que não tem a taxa de
 * serviço nem o desconto: com ele o entregador cobrava o valor errado.
 */
function AvisoCobranca({ resumo, compacto = false }: { resumo: CobrancaMarketplace; compacto?: boolean }) {
  const p = resumo.pagamento
  if (!p) return null
  if (p.situacao === 'cobrar_loja') {
    return (
      <div className={`mt-1.5 rounded-md border-2 border-[var(--danger)] bg-red-50 text-[var(--danger)] ${compacto ? 'px-2 py-1' : 'px-2.5 py-1.5'}`}>
        <p className="flex items-start gap-1.5 text-sm font-bold leading-snug">
          <Banknote size={15} className="mt-0.5 flex-shrink-0" aria-hidden />
          <span>{p.frase}</span>
        </p>
        {p.fraseTroco && <p className="pl-5 text-xs font-bold">{p.fraseTroco}</p>}
        <p className="pl-5 text-[11px] text-[var(--text-muted)]">{p.forma}</p>
      </div>
    )
  }
  if (p.situacao === 'cobra_entregador_plataforma') {
    return (
      <div className="mt-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-800">
        <p className="font-bold leading-snug">{p.frase}</p>
        <p className="text-[11px] text-[var(--text-muted)]">{p.forma}</p>
      </div>
    )
  }
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs">
      <span className="flex items-center gap-1 font-bold text-[var(--success)]">
        <CircleCheck size={12} aria-hidden />{p.frase}
      </span>
      <span className="text-[var(--text-muted)]">· {p.forma}</span>
    </p>
  )
}

/** A fatura do cliente como o app do marketplace mostra — só as linhas que existem. */
function LinhasCobranca({ resumo }: { resumo: CobrancaMarketplace }) {
  const linhas: { rotulo: string; valor: string; desconto?: boolean }[] = []
  if (resumo.itensCents !== null) linhas.push({ rotulo: 'Itens', valor: fmtMoney(resumo.itensCents) })
  if (resumo.entregaCents !== null) linhas.push({ rotulo: 'Entrega', valor: resumo.entregaCents > 0 ? fmtMoney(resumo.entregaCents) : 'grátis' })
  if (resumo.taxaServicoCents > 0) linhas.push({ rotulo: `Taxa de serviço ${resumo.marketplace}`, valor: fmtMoney(resumo.taxaServicoCents) })
  if (resumo.descontoCents > 0) linhas.push({ rotulo: 'Desconto', valor: `− ${fmtMoney(resumo.descontoCents)}`, desconto: true })
  return (
    <div className="pt-1 border-t border-[var(--border)]">
      {linhas.map((l) => (
        <div key={l.rotulo} className={`flex justify-between text-xs ${l.desconto ? 'text-teal-700' : 'text-[var(--text-muted)]'}`}>
          <span>{l.rotulo}</span><span className="tabular-nums">{l.valor}</span>
        </div>
      ))}
      <div className="flex justify-between font-bold mt-0.5">
        <span>Total pago pelo cliente</span>
        <span className="text-[var(--primary)] tabular-nums">{fmtMoney(resumo.totalClienteCents)}</span>
      </div>
    </div>
  )
}

/**
 * Código de 4 dígitos que a 99Food usa para confirmar a entrega: ao
 * entregador da própria 99Food (`handover_code`, delivery_type=1) ou ao
 * cliente na retirada (`takeaway_code`, delivery_type=0). Não é o
 * `pickup_code` legado — a doc oficial marca esse como "não será exibido ao
 * entregador". Cópia do helper equivalente em app/admin/pedidos/page.tsx.
 */
function codigoEntrega99Food(order: Order): { tipo: 'entrega' | 'retirada'; codigo: string } | null {
  if (order.channel !== '99food' || !order.external_payload) return null
  const p = order.external_payload as { delivery_type?: unknown; handover_code?: unknown; takeaway_code?: unknown }
  if ((p.delivery_type === 1 || p.delivery_type === '1') && typeof p.handover_code === 'string' && p.handover_code.trim()) {
    return { tipo: 'entrega', codigo: p.handover_code.trim() }
  }
  if ((p.delivery_type === 0 || p.delivery_type === '0') && typeof p.takeaway_code === 'string' && p.takeaway_code.trim()) {
    return { tipo: 'retirada', codigo: p.takeaway_code.trim() }
  }
  return null
}

interface Props {
  order: Order
  onStatus: (id: string, status: OrderStatus) => void
  onPrint: (order: Order) => void
  onCancelIfood?: (order: Order) => void
  onOpen?: (id: string) => void
  /**
   * "Agora", em blocos de 15s — não `Date.now()` cru. O card precisa
   * redesenhar quando o tempo passa (a cor de urgência e o "há Xmin" têm que
   * avançar mesmo sem nenhum dado mudar), mas só isto: se cada render lesse
   * `Date.now()` direto, o React.memo abaixo nunca bateria uma comparação
   * igual, porque o valor seria sempre diferente — o memo não serviria pra
   * nada. Vindo como prop (calculado uma vez por leva de pedidos, no
   * App.tsx), os cartões que não mudaram em nada pulam o redesenho entre uma
   * leva e outra dentro do mesmo bloco de 15s.
   */
  agoraBucket: number
  compact?: boolean
  /** Mudança de etapa deste pedido em andamento: o botão fica desabilitado com andamento. */
  enviando?: boolean
  /**
   * Números dos OUTROS pedidos que saem com o mesmo entregador ("01013, 01014"),
   * calculado no App sobre a lista inteira. Texto (não array) para o memo
   * comparar por valor.
   */
  corrida?: string
  /**
   * Outro pedido da mesma corrida ainda está na cozinha. Com isso, entregador
   * na loja com ESTE pedido pronto não é atraso: ele espera o outro.
   */
  corridaEsperando?: boolean
}

function OrderCardImpl({ order, onStatus, onPrint, onCancelIfood, onOpen, agoraBucket, compact = false, enviando = false, corrida, corridaEsperando = false }: Props) {
  const [open, setOpen] = useState(false)
  const confirmar = useConfirmar()
  // Trava local: entre o clique e a prop `enviando` chegar do App pode passar um
  // ciclo de render, e dois toques seguidos avançariam duas etapas.
  const cliqueEmCurso = useRef(false)
  const agora = agoraBucket * 15000
  const isIfood = order.channel === 'ifood'
  // Vale para qualquer marketplace; `isIfood` fica só para o que é do iFood.
  const doMarketplace = ehMarketplace(order.channel)
  // Nulo no canal próprio, em payload sem total e em servidor antigo — aí o
  // cartão fica como era.
  const resumo = doMarketplace ? order.cobranca_marketplace ?? null : null
  const isTerminal = order.status === 'delivered' || order.status === 'cancelled'
  // A COZINHA já terminou com este pedido? Terminal, ou pedido do iFood que
  // saiu do preparo — daí em diante o motoboy é problema do iFood, não da
  // cozinha. A contagem CONGELA no instante em que saiu do preparo
  // (updated_at), em vez de correr para sempre.
  const cozinhaConcluiu = isTerminal
    || (doMarketplace && (order.status === 'ready_to_pickup' || order.status === 'out_for_delivery'))
  const fim = cozinhaConcluiu ? new Date(order.updated_at).getTime() : agora
  // Agendado: a idade conta da entrada na fila (horário menos a antecedência),
  // não da criação — feito à tarde para a noite, não chega "há 4h".
  const inicio = cozinhaConcluiu ? new Date(order.created_at).getTime() : inicioDaContagem(order)
  const ago = timeAgo(new Date(inicio).toISOString(), fim)
  const isOld = !cozinhaConcluiu && (fim - inicio) > 30 * 60000
  const preparo = preparoInfo(order, order.prep_target_minutes ?? 0, agora)
  const urgencia = nivelUrgencia(order, agora)
  const entregador = entregadorDoPedido(order, agora)
  const proxima = proximaEtapa(order, agora)
  // Agendado esperando a hora (coluna "Agendados"): ainda não é hora de a
  // cozinha agir, então não pisca como pendente.
  const agendadoEsperando = aguardandoHorario(order, agora)
  const seloAgendado = order.scheduled_for ? rotuloCurtoAgendado(order.scheduled_for, agora) : ''
  const observacao = observacaoSemAgendamento(order.notes, order.scheduled_for)
  // Pendente de aceite — web/whatsapp sempre, e marketplace só até o aceite
  // automático ecoar de volta (99Food agora é otimista, ver
  // lib/opendelivery/transport.ts; iFood pode levar um ciclo de polling).
  // No kanban ele fica no bloco "Aguardando você aceitar" (App.tsx).
  const precisaAceite = !agendadoEsperando && (order.status === 'pending' || order.status === 'paid' || order.status === 'awaiting_payment')
  const isPickup = order.fulfillment_type === 'pickup'
  const pickupAddress = order.pickup_address?.trim()
  const origem = origemDoPedido(order.channel)

  // A cor do cartão inteiro segue o TEMPO, não o canal: faixa lateral sempre
  // (verde → amarelo → vermelho) e um leve fundo vermelho quando já atrasou.
  const urgenciaCard =
    urgencia === 'atrasada'   ? 'border-red-400 border-l-4 border-l-red-500 bg-red-500/10'
    : urgencia === 'aquecendo' ? 'border-[var(--border)] border-l-4 border-l-amber-500 bg-[var(--card)]'
    : urgencia === 'fresca'    ? 'border-[var(--border)] border-l-4 border-l-green-500 bg-[var(--card)]'
    : 'border-[var(--border)] bg-[var(--card)]'
  const urgenciaTexto =
    urgencia === 'atrasada'   ? 'text-[var(--danger)] font-bold'
    : urgencia === 'aquecendo' ? 'text-amber-600'
    : urgencia === 'fresca'    ? 'text-green-600'
    : isOld ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'

  // Chip de tempo do cabeçalho compacto: MESMA cor da urgência do cartão (só
  // reembalada em pílula) — mas o número prioriza "quanto falta pra preparar"
  // sobre a idade, porque é isso que decide o próximo passo da cozinha.
  const tempoDisponivel = !isTerminal && !cozinhaConcluiu && preparo.alvoISO != null
  const chipTempoTexto = tempoDisponivel
    ? (preparo.atrasado ? `atrasado ${Math.abs(preparo.restanteMin ?? 0)}min` : `${preparo.restanteMin}min`)
    : (cozinhaConcluiu ? `total ${ago}` : ago)
  const chipTempoClasse =
    urgencia === 'atrasada'    ? 'bg-red-500/15 border border-red-400 text-[var(--danger)]'
    : urgencia === 'aquecendo' ? 'bg-amber-500/15 border border-amber-400 text-amber-600'
    : urgencia === 'fresca'    ? 'bg-green-500/10 border border-green-400 text-green-600'
    : 'text-[var(--text-muted)]'
  // 99Food sem entregador ao vivo ainda: "quem entrega" (retirada, entrega
  // pela loja, ou a previsão inicial da 99). Com entregador, quem fala é a
  // faixa do entregador.
  const entrega99Food = entregador ? null : textoEntrega99Food(order, agora)
  const codigo99Food = codigoEntrega99Food(order)
  // A cozinha ainda não terminou? Entregador na loja com pedido em preparo é
  // gente esperando no balcão — a faixa fica vermelha.
  const cozinhaPronta = order.status === 'ready_to_pickup' || order.status === 'out_for_delivery'

  function avancar(status: OrderStatus) {
    if (enviando || cliqueEmCurso.current) return
    cliqueEmCurso.current = true
    onStatus(order.id, status)
    window.setTimeout(() => { cliqueEmCurso.current = false }, 1500)
  }

  async function handleCancel() {
    // Todo marketplace (iFood, 99Food) cancela com motivo, pela mesma tela —
    // não é escolha nossa, é o que o servidor aceita (ver applyOrderStatusChange).
    if (doMarketplace) { onCancelIfood?.(order); return }
    const proprio = order.channel !== 'balcao'
    const ok = await confirmar({
      titulo: `Cancelar o pedido ${orderLabel(order)} de ${order.customer_name}?`,
      descricao: proprio
        ? 'O pedido sai da fila da cozinha. O cliente não é avisado automaticamente.'
        : 'O pedido sai da fila da cozinha.',
      confirmarRotulo: 'Cancelar pedido',
      cancelarRotulo: 'Manter pedido',
      perigo: true,
    })
    if (ok) onStatus(order.id, 'cancelled')
  }

  return (
    <div className={`border ${compact ? 'rounded-lg' : 'rounded-xl'} overflow-hidden select-none shadow-[var(--shadow-sm)] ${urgenciaCard} ${
      // Cartão aberto (clicado) ganha um contorno de outra cor — só assim dá
      // pra achar de relance qual pedido está com o detalhe na tela.
      open ? 'ring-2 ring-[var(--primary)]' : ''
    }`}>
      {/* Card header */}
      <button
        className={`w-full ${compact ? 'p-2.5' : 'p-3'} flex items-start gap-2 text-left hover:bg-[var(--border-light)] transition-colors`}
        onClick={() => setOpen(v => {
          const next = !v
          if (next) onOpen?.(order.id)
          return next
        })}
      >
        <div className="flex-1 min-w-0">
          {/* Linha 1: o NÚMERO, grande e sozinho — a âncora de toda conversa
              (cliente, entregador, app do iFood). A idade fica ao lado, na cor
              da urgência; o valor saiu daqui e vive no cartão expandido. */}
          <div className="flex items-baseline justify-between gap-2">
            <span className={`font-mono font-bold leading-tight tracking-tight text-[var(--text)] truncate ${compact ? 'text-base' : 'text-xl'}`}>
              {orderLabel(order)}
            </span>
            {compact ? (
              agendadoEsperando ? null : (
                <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-md flex items-center gap-1 flex-shrink-0 tabular-nums ${chipTempoClasse}`}>
                  <Clock size={11} />{chipTempoTexto}
                </span>
              )
            ) : agendadoEsperando ? null : (
              <span className={`text-xs flex items-center gap-0.5 flex-shrink-0 tabular-nums ${urgenciaTexto}`}>
                <Clock size={11} />{cozinhaConcluiu ? `total ${ago}` : ago}
              </span>
            )}
          </div>
          {/* Agendado: faixa própria logo abaixo do número, forte o bastante
              para não passar batido — a cozinha precisa saber que o pedido é
              para um horário, não "o quanto antes". */}
          {seloAgendado && !isTerminal && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 rounded-md bg-sky-600 px-2 py-1 text-white">
              <span className="flex items-center gap-1.5">
                <CalendarClock size={14} className="flex-shrink-0" aria-hidden />
                <span className="text-[11px] font-black tracking-wide">AGENDADO</span>
              </span>
              {/* Quebra para a linha de baixo no cartão estreito em vez de
                  cortar a hora — a hora é o que importa aqui. */}
              <span className="text-sm font-black tabular-nums whitespace-nowrap">{seloAgendado}</span>
            </div>
          )}
          {seloAgendado && isTerminal && (
            <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-[var(--text-muted)]">
              <CalendarClock size={11} aria-hidden /> Agendado para {seloAgendado}
            </p>
          )}
          {/* Linha 2: modalidade (fixa e forte — muda o que a cozinha faz),
              canal em tom discreto, etiqueta da loja quando há mais de uma, e o
              status só na visão lista (no kanban a coluna já diz a etapa). */}
          <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
            <span className={`text-[10px] px-2 py-0.5 rounded-sm font-black tracking-wide ${
              isPickup
                ? 'bg-amber-400 text-black shadow-[0_0_0_1px_rgba(251,191,36,.45)]'
                : 'border border-[var(--text-muted)] text-[var(--text-muted)]'
            }`}>
              {isPickup ? 'RETIRADA' : 'ENTREGA'}
            </span>
            {precisaAceite && (
              <span className="text-[10px] px-2 py-0.5 rounded-sm font-black tracking-wide bg-amber-500 text-black animate-pulse">
                PENDENTE
              </span>
            )}
            {compact ? <CanalCompacto canal={order.channel} /> : (
              <span className={`text-[10px] px-1.5 py-0.5 rounded-sm font-bold tracking-wide border ${
                origem.tom === 'ifood' ? 'border-red-500/50 text-red-600'
                : origem.tom === '99food' ? 'border-amber-500/50 text-amber-700'
                : origem.tom === 'whatsapp' ? 'border-green-500/50 text-green-700'
                : 'border-[var(--border)] text-[var(--text-muted)]'
              }`}>
                {origem.label.toUpperCase()}
              </span>
            )}
            {/* A etiqueta da loja só aparece quando o computador atende mais de
                uma — com uma só, ela repetiria em todo cartão sem informar
                nada. A cor vem do nome, então cada loja recebe sempre a mesma
                e a cozinha aprende a reconhecer sem ler. */}
            {order.storeLabel && (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded font-semibold"
                style={corDaLoja(order.storeLabel)}
              >
                {order.storeLabel}
              </span>
            )}
            {!compact && (
              <span className={`text-[10px] px-1.5 py-0.5 rounded border ${STATUS_COLORS[order.status]}`}>
                {STATUS_LABELS[order.status]}
              </span>
            )}
          </div>
          <p className="font-semibold text-sm text-[var(--text)] truncate mt-1">{order.customer_name}</p>
          {entregador && entregador.estagio !== 'coletou' && (
            <FaixaEntregador entregador={entregador} cozinhaPronta={cozinhaPronta} esperaOutro={corridaEsperando ? corrida ?? null : null} compacto={compact} />
          )}
          {/* Fechado também: "cobrar na entrega" atrás de um clique é o
              entregador saindo sem cobrar. */}
          {compact && resumo?.pagamento && <AvisoCobranca resumo={resumo} compacto />}
          {!compact && (
            <>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {order.order_items.length} {order.order_items.length === 1 ? 'item' : 'itens'}
                {!doMarketplace && <> · {PAYMENT_LABELS[order.payment_method] || order.payment_method}{order.card_on_delivery && ' (na entrega)'}</>}
              </p>
              {!doMarketplace && <SeloPagamento order={order} />}
              {/* Marketplace nem sempre é "pago no app": dinheiro e maquininha
                  na entrega própria são cobrados pela loja. */}
              {resumo && <AvisoCobranca resumo={resumo} />}
              {!isTerminal && preparo.alvoISO && (
                <p className={`text-xs mt-0.5 flex items-center gap-1 ${
                  preparo.atrasado ? 'text-[var(--danger)] font-bold'
                  : (preparo.restanteMin ?? 99) <= 10 ? 'text-[var(--primary)]'
                  : 'text-[var(--text-muted)]'
                }`}>
                  <Clock size={10} className="flex-shrink-0" />
                  Preparar até {horaLocal(preparo.alvoISO)} · {preparo.atrasado
                    ? `atrasado ${Math.abs(preparo.restanteMin ?? 0)}min`
                    : `faltam ${preparo.restanteMin}min`}
                </p>
              )}
              {entrega99Food && (
                <p className="text-xs mt-0.5 flex items-center gap-1 text-[var(--text-muted)] truncate">
                  <Bike size={12} className="flex-shrink-0" aria-hidden />
                  <span className="truncate">{entrega99Food}</span>
                </p>
              )}
              {observacao && (
                <p className="text-xs text-[var(--primary)] mt-0.5 flex items-center gap-1 truncate">
                  <MessageSquare size={10} className="flex-shrink-0" />
                  {observacao.slice(0, 45)}{observacao.length > 45 ? '…' : ''}
                </p>
              )}
            </>
          )}
        </div>
        <div className="flex flex-col items-end flex-shrink-0 pt-1">
          {open ? <ChevronUp size={12} className="text-[var(--text-xmuted)]" /> : <ChevronDown size={12} className="text-[var(--text-xmuted)]" />}
        </div>
      </button>

      {compact && !open && !isTerminal && proxima && (
        <div className="flex gap-1 px-2.5 pb-2.5">
          <button
            onClick={() => avancar(proxima.status)}
            disabled={enviando}
            aria-label={proxima.label}
            className="min-w-0 flex-1 truncate rounded-md bg-[var(--primary)] px-2 py-2 text-xs font-bold text-[var(--primary-fg)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-60"
          >
            {enviando ? <span className="flex items-center justify-center gap-1"><Loader2 size={12} className="animate-spin" /> Enviando…</span> : proxima.label}
          </button>
          <button
            onClick={() => { setOpen(true); onOpen?.(order.id) }}
            aria-label="Ver detalhes do pedido"
            className="min-w-9 flex items-center justify-center rounded-md border border-[var(--border)] px-2 text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <ChevronDown size={14} />
          </button>
        </div>
      )}

      {/* Expanded */}
      {open && (
        <div className="border-t border-[var(--border)] p-3 space-y-3 text-sm">
          {/* Recap do compacto: pagamento, preparo detalhado e entregador não
              aparecem no card fechado em modo compacto — não sumiram, só
              ficaram a um clique. */}
          {compact && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-2 border-b border-[var(--border)] text-xs">
              {!doMarketplace && (
                <>
                  <span className="text-[var(--text-muted)]">{PAYMENT_LABELS[order.payment_method] || order.payment_method}{order.card_on_delivery && ' (na entrega)'}</span>
                  <SeloPagamento order={order} />
                </>
              )}
              {!isTerminal && preparo.alvoISO && (
                <span className={`flex items-center gap-1 ${
                  preparo.atrasado ? 'text-[var(--danger)] font-bold'
                  : (preparo.restanteMin ?? 99) <= 10 ? 'text-[var(--primary)]'
                  : 'text-[var(--text-muted)]'
                }`}>
                  <Clock size={10} className="flex-shrink-0" />
                  Preparar até {horaLocal(preparo.alvoISO)} · {preparo.atrasado
                    ? `atrasado ${Math.abs(preparo.restanteMin ?? 0)}min`
                    : `faltam ${preparo.restanteMin}min`}
                </span>
              )}
              {entregador && (
                <span className="flex items-center gap-1 text-[var(--text-muted)]">
                  <Bike size={12} className="flex-shrink-0" aria-hidden />
                  <span>{entregador.nome ? `${entregador.nome} · ` : ''}{entregador.fonte === 'ifood' ? 'iFood' : '99Food'}{entregador.chegaAs && entregador.estagio !== 'na_loja' ? ` · previsto ${horaLocal(entregador.chegaAs)}` : ''}</span>
                </span>
              )}
              {entrega99Food && (
                <span className="flex items-center gap-1 text-[var(--text-muted)]">
                  <Bike size={12} className="flex-shrink-0" aria-hidden />
                  <span>{entrega99Food}</span>
                </span>
              )}
            </div>
          )}
          {/* Items */}
          <div className="space-y-1">
            {order.order_items.map(item => (
              <div key={item.id}>
                <div className="flex justify-between">
                  <span className="text-[var(--text)]">{item.quantity}× {item.product_name}{item.variation_name ? ` · ${item.variation_name}` : ''}</span>
                  <span className="text-[var(--text-muted)]">{fmtMoney(item.subtotal_cents)}</span>
                </div>
                {item.addon_selections?.map((a, i) => (
                  <p key={i} className="text-[11px] text-[var(--text-muted)] pl-3">
                    + {a.selectedOptions.map(o => o.name).join(', ')}
                  </p>
                ))}
                {item.notes && (
                  <p className="pl-3 text-sm font-semibold text-[var(--text)]">Obs.: {item.notes}</p>
                )}
              </div>
            ))}
            {resumo ? <LinhasCobranca resumo={resumo} /> : (
              <div className="flex justify-between font-bold pt-1 border-t border-[var(--border)]">
                <span>Total</span>
                <span className="text-[var(--primary)]">{fmtMoney(order.total_cents)}</span>
              </div>
            )}
          </div>

          {/* Address */}
          <div className="text-xs text-[var(--text-muted)] space-y-0.5">
            {isPickup ? (
              <p className="flex items-start gap-1 text-[var(--primary-hover)]">
                <MapPin size={10} className="mt-0.5 flex-shrink-0" />
                <span><span className="font-bold">Retirar em:</span> {pickupAddress || 'Endereço a confirmar com a loja'}</span>
              </p>
            ) : (
              <p className="flex items-center gap-1">
                <MapPin size={10} className="flex-shrink-0" />
                {order.address}, {order.address_number}
                {order.address_complement ? `, ${order.address_complement}` : ''}
                {order.neighborhood ? ` — ${order.neighborhood}` : ''}
              </p>
            )}
            <p className="flex items-center gap-1"><Phone size={10} /> {order.customer_phone}</p>
            {numeroCompleto(order) && <p>Número que o cliente vê: {numeroCompleto(order)}</p>}
            {isIfood && order.ifood_pickup_code && (
              <p className="text-[var(--text)]">
                <span className="font-bold">Código de coleta:</span>{' '}
                <span className="font-mono text-[var(--primary)]">{order.ifood_pickup_code}</span>
              </p>
            )}
            {codigo99Food && (
              <p className="text-[var(--text)]">
                <span className="font-bold">{codigo99Food.tipo === 'retirada' ? 'Código de retirada:' : 'Código de entrega:'}</span>{' '}
                <span className="font-mono text-[var(--primary)]">{codigo99Food.codigo}</span>
              </p>
            )}
          </div>

          {/* Notes */}
          {observacao && (
            <p className="text-xs bg-[var(--primary-tint)] border border-amber-500/20 rounded-lg px-2 py-1.5 text-[var(--primary-hover)]">
              <span className="font-semibold">Obs:</span> {observacao}
            </p>
          )}

          {/* Ações — fluxo só pra frente: um botão grande avança a etapa. */}
          <div className="space-y-2">
            {proxima && (
              <button
                onClick={() => avancar(proxima.status)}
                disabled={enviando}
                aria-label={proxima.label}
                className="w-full text-sm font-bold py-3 px-3 rounded-lg bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-fg)] transition-colors disabled:opacity-60"
              >
                {enviando ? <span className="flex items-center justify-center gap-1.5"><Loader2 size={14} className="animate-spin" /> Enviando…</span> : proxima.label}
              </button>
            )}
            {doMarketplace && order.status === 'out_for_delivery' && (
              <p className="text-[11px] text-[var(--text-muted)] text-center">O {origem.label} conclui quando o entregador finalizar.</p>
            )}
            <div className="flex items-center gap-2">
              {!isTerminal && (
                <button
                  onClick={() => void handleCancel()}
                  aria-label="Cancelar pedido"
                  className="min-h-10 text-xs px-3 py-2 rounded-lg border border-[var(--border)] text-[var(--text-muted)] hover:border-red-500 hover:text-[var(--danger)] transition-colors"
                >
                  Cancelar pedido
                </button>
              )}
              <button
                onClick={() => onPrint(order)}
                aria-label="Imprimir comanda"
                className="flex items-center gap-1 min-h-10 text-xs px-3 py-2 rounded-lg border border-[var(--border)] hover:border-[var(--primary)] hover:text-[var(--primary)] text-[var(--text-muted)] transition-colors ml-auto"
              >
                <Printer size={11} /> Imprimir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Quando o entregador chega e o que a cozinha tem de fazer com isso.
 *
 *   na loja, pedido pronto, nada mais da corrida na cozinha → vermelho cheio
 *     pulsando: o pedido está parado no balcão com o entregador esperando.
 *   na loja, pedido pronto, outro da corrida ainda na cozinha → contorno âmbar
 *     ("aguarda o #X"): ele espera o outro, não este.
 *   na loja, pedido ainda na cozinha → contorno neutro: o preparo tem o próprio
 *     prazo e a própria cor no cartão; o entregador chegar cedo não é atraso.
 *   chegando (≤ 1 min) → âmbar cheio
 *   a caminho, ≤ 5 min → contorno âmbar
 *   a caminho, mais longe → contorno neutro
 */
function FaixaEntregador({ entregador, cozinhaPronta, esperaOutro, compacto }: { entregador: EntregadorInfo; cozinhaPronta: boolean; esperaOutro: string | null; compacto: boolean }) {
  const { estagio, chegaEmMin, chegaAs } = entregador
  const perto = estagio === 'a_caminho' && chegaEmMin != null && chegaEmMin <= 5
  const naLoja = estagio === 'na_loja'
  const parado = naLoja && cozinhaPronta && !esperaOutro
  const classe =
    parado ? 'bg-red-600 text-white animate-pulse'
    : naLoja && cozinhaPronta ? 'border-2 border-amber-500 bg-amber-500/10 text-amber-900'
    : naLoja ? 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'
    : estagio === 'chegando' ? 'bg-amber-500 text-black'
    : perto ? 'border-2 border-amber-500 bg-amber-500/10 text-amber-900'
    : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'
  const ha = entregador.naLojaHaMin != null && entregador.naLojaHaMin >= 1 ? ` há ${entregador.naLojaHaMin} min` : ''
  const frase =
    parado ? (compacto ? `Esperando${ha}` : `Pronto: entregador esperando${ha}`)
    : naLoja && cozinhaPronta ? `Na loja · aguarda o #${esperaOutro}`
    : naLoja ? (compacto ? `Na loja${ha}` : `Entregador na loja${ha}`)
    : compacto
      ? (estagio === 'chegando' ? 'Chegando agora' : chegaEmMin != null ? `Chega em ${chegaEmMin} min` : 'A caminho')
      : fraseEntregador(entregador)
  return (
    <div className={`mt-1.5 flex w-full items-center justify-between gap-2 rounded-md px-2 ${compacto ? 'py-1' : 'py-1.5'} ${classe}`}>
      <span className={`flex min-w-0 items-center gap-1.5 font-black ${compacto ? 'text-xs' : 'text-sm'}`}>
        <Bike size={compacto ? 14 : 16} className="flex-shrink-0" aria-hidden />
        <span className="truncate">{frase}</span>
      </span>
      {estagio === 'a_caminho' && chegaAs && (
        <span className="flex-shrink-0 text-[11px] font-bold tabular-nums opacity-80">{horaLocal(chegaAs)}</span>
      )}
    </div>
  )
}

// Comparação padrão (rasa, todas as props) — funciona porque `order` chega
// com referência ESTÁVEL do App.tsx quando o conteúdo não muda entre levas
// (ver a estabilização em aplicarPedidosRecebidos); sem aquilo, o clone
// estruturado do IPC criaria um objeto novo a cada leva e este memo nunca
// bateria nada.
export const OrderCard = memo(OrderCardImpl)

// Parcial de propósito: "balcao" não tem logo (pedido criado por quem já está
// na tela, não veio de canal nenhum) — CanalCompacto cai no ícone genérico.
const CANAIS: Partial<Record<Order['channel'], { src: string; alt: string; largura: number }>> = {
  ifood: { src: canalIfood, alt: 'iFood', largura: 28 },
  '99food': { src: canal99Food, alt: '99Food', largura: 34 },
  whatsapp: { src: canalWhatsapp, alt: 'WhatsApp', largura: 15 },
  web: { src: canalSite, alt: 'Cardápio próprio', largura: 15 },
}

function CanalCompacto({ canal }: { canal: Order['channel'] }) {
  const item = CANAIS[canal]
  if (!item) {
    return <span className="flex h-5 items-center rounded-sm border border-[var(--border)] bg-white px-1.5" role="img" aria-label="Balcão">
      <Store size={12} className="text-[var(--text-muted)]" />
      <span className="sr-only">Balcão</span>
    </span>
  }
  return <span className="flex h-5 items-center rounded-sm border border-[var(--border)] bg-white px-1.5">
    <img src={item.src} alt={item.alt} width={item.largura} className="max-h-3.5 object-contain" />
  </span>
}

/**
 * Cor estável a partir do nome da loja.
 *
 * Derivada do texto e não sorteada: a mesma loja precisa ter a mesma cor toda
 * vez que o aplicativo abre, senão a etiqueta vira decoração em vez de pista.
 */
function corDaLoja(nome: string): React.CSSProperties {
  let soma = 0
  for (const ch of nome) soma = (soma * 31 + ch.charCodeAt(0)) % 360
  return {
    backgroundColor: `hsl(${soma} 72% 94%)`,
    color: `hsl(${soma} 52% 28%)`,
    boxShadow: `0 0 0 1px hsl(${soma} 48% 72%)`,
  }
}
