import { ehMarketplace, fmtMoney, situacaoPagamento, type Order, type OrderItem } from './types'
import { orderLabel } from './orderLabel'
import { textoEspera } from './quando'
import { aguardandoHorario, entregadorDoPedido, horaLocal, inicioDaContagem, preparoInfo, textoEntrega99Food, type EntregadorInfo } from './orderTiming'

/**
 * O que o cartão e o detalhe dizem sobre um pedido: há quanto tempo espera, em
 * que cor, quanto cobrar. Puro. Mesmos números e mesmas frases do painel do
 * site (components/admin/pedidos/utilidades.ts e tempoDoPedido.ts, sincronizado
 * em 23/12/2026): quem olha as duas telas não pode ver dois prazos.
 */

/**
 * Quantos minutos um pedido pode esperar a loja confirmar antes de pedir pressa.
 * Único lugar destes números: até `amarelo` sem cor, dali a `vermelho` amarelo,
 * depois vermelho. Se tudo grita, nada é urgente.
 */
export const ESPERA_MIN = { amarelo: 5, vermelho: 10 } as const

/** O iFood cancela sozinho o pedido que a loja não confirma neste prazo. */
export const PRAZO_IFOOD_MIN = 8

/** Com isto ou menos de prazo no iFood, o pedido passa na frente de qualquer outro. */
export const IFOOD_URGENTE_MIN = 3

/** No iFood o relógio é dele: o vermelho começa com 3 minutos de sobra para agir. */
export function limitesDaEspera(channel: string | null | undefined): { amarelo: number; vermelho: number } {
  return channel === 'ifood' ? { amarelo: 3, vermelho: PRAZO_IFOOD_MIN - 3 } : ESPERA_MIN
}

type ParaOPrazo = Pick<Order, 'created_at' | 'scheduled_for' | 'channel' | 'status'>

/** Pedido que ainda espera a loja confirmar. Agendado antes da hora não conta. */
export function precisaAceite(order: Pick<Order, 'status' | 'scheduled_for'>, agora: number): boolean {
  return !aguardandoHorario(order, agora)
    && (order.status === 'pending' || order.status === 'paid' || order.status === 'awaiting_payment')
}

/** Há quantos minutos o pedido espera, contando da entrada na fila (agendado) ou da criação. */
export function minutosEsperando(order: Pick<Order, 'created_at' | 'scheduled_for'>, agora: number): number {
  return Math.max(0, Math.floor((agora - inicioDaContagem(order)) / 60000))
}

export type CorDaEspera = 'nenhuma' | 'amarelo' | 'vermelho'

export function corDaEspera(order: Pick<Order, 'created_at' | 'scheduled_for' | 'channel'>, agora: number): CorDaEspera {
  const min = minutosEsperando(order, agora)
  const { amarelo, vermelho } = limitesDaEspera(order.channel)
  return min > vermelho ? 'vermelho' : min >= amarelo ? 'amarelo' : 'nenhuma'
}

/** Minutos até o iFood cancelar sozinho; zero ou menos, o prazo passou. Nulo fora do iFood ou já confirmado. */
export function faltaNoIfood(order: ParaOPrazo, agora: number): number | null {
  if (order.channel !== 'ifood' || !precisaAceite(order, agora)) return null
  return PRAZO_IFOOD_MIN - minutosEsperando(order, agora)
}

/** Está para ser cancelado? Depois do prazo não é mais questão de correr, é de conferir lá. */
export function ifoodUrgente(order: ParaOPrazo, agora: number): boolean {
  const falta = faltaNoIfood(order, agora)
  return falta !== null && falta > 0 && falta <= IFOOD_URGENTE_MIN
}

/** Minutos do prazo do iFood que o relógio do cartão mostra. Nulo enquanto sobra tempo e depois que passou. */
export function prazoNoRelogio(order: ParaOPrazo, agora: number): number | null {
  const falta = faltaNoIfood(order, agora)
  return falta !== null && falta > 0 && PRAZO_IFOOD_MIN - falta >= limitesDaEspera('ifood').amarelo ? falta : null
}

/** Quem espera a loja confirmar: primeiro o iFood com o prazo correndo no cartão, depois o mais velho. */
export function compararEspera(a: ParaOPrazo, b: ParaOPrazo, agora: number): number {
  const [urgeA, urgeB] = [prazoNoRelogio(a, agora) !== null, prazoNoRelogio(b, agora) !== null]
  if (urgeA !== urgeB) return urgeA ? -1 : 1
  return inicioDaContagem(a) - inicioDaContagem(b)
}

// ── O relógio do cartão ────────────────────────────────────────────────────

export interface TempoDoPedido {
  numero: string
  legenda: string
  /** "pronto há 6 min": a legenda vem antes do número. */
  legendaAntes: boolean
  cor: CorDaEspera
}

/**
 * Responde uma pergunta por etapa:
 *
 *   esperando confirmar   há quanto tempo o cliente espera   "7 min esperando"
 *     no iFood            quanto falta para ele cancelar     "5 min para confirmar"
 *   em preparo            quanto falta                       "12 min para sair"
 *   pronto, na rua        há quanto tempo está assim         "pronto há 6 min"
 *   concluído             quanto levou                       "42 min no total"
 *
 * Só as duas primeiras ganham cor: são as que a loja resolve correndo.
 */
export function tempoDoPedido(order: Order, agora: number): TempoDoPedido {
  const ha = (iso: string, etapa: string): TempoDoPedido => {
    const min = Math.max(0, Math.floor((agora - Date.parse(iso)) / 60000))
    return { numero: textoEspera(min), legenda: min < 1 ? etapa : `${etapa} há`, legendaAntes: true, cor: 'nenhuma' }
  }

  if (order.status === 'delivered' || order.status === 'cancelled') {
    const total = Math.max(0, Math.round((Date.parse(order.updated_at) - Date.parse(order.created_at)) / 60000))
    return { numero: textoEspera(total), legenda: 'no total', legendaAntes: false, cor: 'nenhuma' }
  }
  if (order.status === 'ready_to_pickup') return ha(order.updated_at, 'pronto')
  if (order.status === 'out_for_delivery') return ha(order.updated_at, 'saiu')
  if (aguardandoHorario(order, agora)) {
    return { numero: horaLocal(order.scheduled_for!), legenda: 'agendado', legendaAntes: false, cor: 'nenhuma' }
  }

  const espera = minutosEsperando(order, agora)
  if (precisaAceite(order, agora)) {
    const prazo = prazoNoRelogio(order, agora)
    if (prazo !== null) return { numero: textoEspera(prazo), legenda: 'para confirmar', legendaAntes: false, cor: corDaEspera(order, agora) }
    return { numero: textoEspera(espera), legenda: espera < 1 ? 'chegou' : 'esperando', legendaAntes: espera < 1, cor: corDaEspera(order, agora) }
  }

  const { restanteMin, atrasado } = preparoInfo(order, agora)
  if (restanteMin === null) {
    // Sem prazo prometido: só dá para dizer há quanto tempo o cliente espera.
    return { numero: textoEspera(espera), legenda: 'de espera', legendaAntes: false, cor: 'nenhuma' }
  }
  if (atrasado) {
    return {
      numero: textoEspera(-restanteMin),
      legenda: 'atrasado',
      legendaAntes: false,
      cor: -restanteMin > ESPERA_MIN.vermelho ? 'vermelho' : 'amarelo',
    }
  }
  return { numero: restanteMin < 1 ? 'agora' : textoEspera(restanteMin), legenda: 'para sair', legendaAntes: false, cor: 'nenhuma' }
}

// ── O dinheiro ─────────────────────────────────────────────────────────────

const FORMA_PAGA: Record<string, string> = {
  pix: 'pago no Pix',
  credit_card: 'pago no cartão',
  debit_card: 'pago no cartão',
  ifood_online: 'pago no iFood',
}
const FORMA_NA_PORTA: Record<string, string> = {
  cash: 'em dinheiro',
  credit_card: 'no cartão de crédito',
  debit_card: 'no cartão de débito',
  meal_voucher: 'no vale-refeição',
  food_voucher: 'no vale-alimentação',
  card_on_delivery: 'no cartão',
}

/** O que o cliente pagou ou vai pagar: no marketplace, o total do app; no resto, o do pedido. */
export function totalDoCliente(order: Order): number {
  return (ehMarketplace(order.channel) ? order.cobranca_marketplace?.totalClienteCents : undefined) ?? order.total_cents
}

/** Uma frase só: "R$ 54,80, pago no Pix" ou "Cobrar R$ 54,80 em dinheiro na entrega". */
export function fraseDoDinheiro(order: Order): { texto: string; troco: string | null; cobrar: boolean } {
  const total = fmtMoney(totalDoCliente(order))
  if (ehMarketplace(order.channel)) {
    const pagamento = order.cobranca_marketplace?.pagamento
    if (pagamento && pagamento.situacao !== 'pago_online') {
      return { texto: pagamento.frase.replace(' — ', ', '), troco: pagamento.fraseTroco, cobrar: pagamento.situacao === 'cobrar_loja' }
    }
    // Servidor antigo não manda a cobrança: melhor calar do que dizer "pago" sem saber.
    if (!order.cobranca_marketplace) return { texto: total, troco: null, cobrar: false }
    return { texto: `${total}, ${order.channel === '99food' ? 'pago na 99Food' : 'pago no iFood'}`, troco: null, cobrar: false }
  }
  const { cobrar, texto } = situacaoPagamento(order)
  if (cobrar) {
    const retirada = order.fulfillment_type === 'pickup'
    const troco = order.change_for_cents ? order.change_for_cents - order.total_cents : 0
    return {
      texto: `Cobrar ${total} ${FORMA_NA_PORTA[order.payment_method] ?? ''} ${retirada ? 'na retirada' : 'na entrega'}`.replace('  ', ' '),
      troco: troco > 0 ? `${retirada ? 'Separar' : 'Levar'} troco de ${fmtMoney(troco)}` : null,
      cobrar: true,
    }
  }
  if (texto !== 'Pago') return { texto: `${total}, ${texto.toLowerCase()}`, troco: null, cobrar: false }
  return { texto: `${total}, ${FORMA_PAGA[order.payment_method] ?? 'pago'}`, troco: null, cobrar: false }
}

// ── O que montar ───────────────────────────────────────────────────────────

/** As escolhas do item numa linha: "ao ponto, cheddar". Minúscula só em palavra comum ("BBQ" fica). */
export function montagemDoItem(item: OrderItem): string {
  return (item.addon_selections ?? [])
    .flatMap(a => a.selectedOptions.map(o => o.name.trim()))
    .filter(Boolean)
    // "Bacon" vira "bacon"; sigla e marca ("BBQ", "Coca-Cola") ficam como estão.
    .map(nome => (/^\p{Lu}[^\p{Lu}]*$/u.test(nome) ? nome.charAt(0).toLowerCase() + nome.slice(1) : nome))
    .join(', ')
}

export function quantosItens(order: Order): string {
  const n = order.order_items.reduce((soma, item) => soma + item.quantity, 0)
  return `${n} ${n === 1 ? 'item' : 'itens'}`
}

/**
 * Código de 4 dígitos que a 99Food usa para confirmar a entrega: ao entregador
 * dela (`handover_code`, delivery_type 1) ou ao cliente na retirada
 * (`takeaway_code`, delivery_type 0). Não é o `pickup_code` legado, que a doc
 * oficial diz não aparecer para o entregador.
 */
export function codigoEntrega99Food(order: Order): { tipo: 'entrega' | 'retirada'; codigo: string } | null {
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

// ── Quem leva ──────────────────────────────────────────────────────────────

/** Outro pedido que sai com o mesmo entregador. */
export interface Companheiro { numero: string; pronto: boolean }

export interface AvisoDoEntregador { texto: string; /** Alguém está parado esperando a loja: ganha a placa amarela. */ espera: boolean }

function frase(e: EntregadorInfo): string {
  if (e.estagio === 'na_loja') return e.naLojaHaMin != null && e.naLojaHaMin >= 1 ? `Entregador na loja há ${textoEspera(e.naLojaHaMin)}` : 'Entregador na loja'
  if (e.estagio === 'chegando') return 'Entregador chegando'
  if (e.estagio === 'coletou') return 'Entregador saiu com o pedido'
  if (e.chegaEmMin != null) return `Entregador chega em ${textoEspera(e.chegaEmMin)}`
  return 'Entregador a caminho'
}

/** O entregador do iFood ou da 99Food no cartão. Na loja ou chegando, a cozinha tem de agir. */
export function avisoDoEntregador(order: Order, agora: number): AvisoDoEntregador | null {
  const e = entregadorDoPedido(order, agora)
  if (!e || e.estagio === 'coletou') return null
  return { texto: frase(e), espera: e.estagio === 'na_loja' }
}

/** A frase inteira, com nome e hora prevista, para o pedido aberto. */
export function entregadorPorExtenso(order: Order, agora: number): string | null {
  const e = entregadorDoPedido(order, agora)
  if (!e) return textoEntrega99Food(order, agora)?.replace(' · ', ', ') ?? null
  const quem = e.nome ? frase(e).replace('Entregador', `${e.nome}, entregador ${e.fonte === 'ifood' ? 'do iFood' : 'da 99Food'},`) : frase(e)
  return e.chegaAs && e.estagio !== 'na_loja' ? `${quem}, previsto para ${horaLocal(e.chegaAs)}` : quem
}

export interface AvisoDaCorrida extends AvisoDoEntregador { /** Pronto, mas o outro ainda está no fogo: não sai sozinho. */ presa: boolean }

/** Dois pedidos na mesma mochila: quem segura quem. */
export function fraseDaCorrida(pronto: boolean, outros: Companheiro[]): AvisoDaCorrida | null {
  if (outros.length === 0) return null
  const lista = (l: Companheiro[]) => l.map(o => o.numero).join(' e ')
  const faltam = outros.filter(o => !o.pronto)
  if (pronto && faltam.length > 0) return { texto: `Só sai junto com o ${lista(faltam)}, ainda no fogo`, espera: false, presa: true }
  if (!pronto && faltam.length === 0) return { texto: `O ${lista(outros)} está pronto e espera este para sair`, espera: true, presa: false }
  return { texto: `Sai junto com o ${lista(outros)}, mesmo entregador`, espera: false, presa: false }
}

/** O pedido em palavras, numa linha: usado em lista e no detalhe. */
export const ETAPA_EM_PALAVRAS: Record<Order['status'], string> = {
  pending: 'Esperando você confirmar',
  awaiting_payment: 'Esperando o pagamento',
  paid: 'Esperando você confirmar',
  preparing: 'Em preparo',
  ready_to_pickup: 'Pronto',
  out_for_delivery: 'Saiu para entrega',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
}

export function nomeDoPedido(order: Order): string {
  return `Pedido ${orderLabel(order)}`
}

/** Telefone para ler em voz alta. No iFood é uma central com ramal, e vai como veio. */
export function telefoneLegivel(cru: string | null | undefined, canal?: string | null): string {
  const texto = cru?.trim() ?? ''
  if (canal === 'ifood') return texto
  let d = texto.replace(/\D/g, '')
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2)
  return d.length === 10 || d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : texto
}
