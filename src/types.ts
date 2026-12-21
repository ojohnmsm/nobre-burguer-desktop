import { canal } from './canais'

export type OrderStatus =
  | 'pending' | 'awaiting_payment' | 'paid'
  | 'preparing' | 'ready_to_pickup' | 'out_for_delivery'
  | 'delivered' | 'cancelled'

export interface AddonSelection {
  groupName: string
  selectedOptions: { name: string; price_cents: number }[]
  /** 'sum' (padrão) | 'average' | 'highest'. Ausente em pedido antigo. */
  pricingRule?: 'sum' | 'average' | 'highest'
  /** Preço do grupo já com a regra aplicada (média/maior). */
  groupPriceCents?: number
}

export interface OrderItem {
  id: string
  product_name: string
  /** Tamanho/variação escolhida. Nulo em item sem variação. */
  variation_name: string | null
  quantity: number
  subtotal_cents: number
  notes: string | null
  addon_selections: AddonSelection[]
}

export type FulfillmentType = 'delivery' | 'pickup'
/** Mesmo conjunto de `CanalDeVenda` em canais.ts (de onde vem o nome de cada um). */
export type OrderChannel = 'web' | 'whatsapp' | 'ifood' | '99food' | 'balcao'

/**
 * Cópia do tipo de `nobre-burguer/lib/cobranca-marketplace.ts` — o cálculo
 * fica só no servidor; o app recebe pronto e desenha. Mude os dois juntos.
 */
export type SituacaoCobranca = 'pago_online' | 'cobrar_loja' | 'cobra_entregador_plataforma'

export interface PagamentoMarketplace {
  situacao: SituacaoCobranca
  /** "Dinheiro", "Cartão de crédito na maquininha · Visa", "Pix + Apple Pay · Mastercard". */
  forma: string
  aCobrarCents: number
  trocoParaCents: number | null
  trocoCents: number | null
  /** "Cobrar R$ 19,89 em dinheiro na entrega" / "Pago pelo app — não cobrar". */
  frase: string
  /** "Levar troco de R$ 30,11" — só quando a loja cobra e há troco. */
  fraseTroco: string | null
}

export interface CobrancaMarketplace {
  marketplace: string
  itensCents: number | null
  entregaCents: number | null
  taxaServicoCents: number
  descontoCents: number
  /** O que o cliente pagou (o `orderAmount` do marketplace). */
  totalClienteCents: number
  pagamento: PagamentoMarketplace | null
}

export interface Order {
  id: string
  /**
   * De qual loja este pedido veio, quando o computador atende mais de uma.
   * Vem do aplicativo, não do servidor — é o identificador da conexão local,
   * e é ele que faz "em preparo" voltar para o servidor certo.
   */
  connectionId?: string
  storeLabel?: string
  customer_name: string
  customer_phone: string
  fulfillment_type: FulfillmentType
  pickup_address: string | null
  address: string | null
  address_number: string | null
  address_complement: string | null
  neighborhood: string | null
  city: string | null
  state: string | null
  subtotal_cents: number
  delivery_fee_cents: number
  total_cents: number
  payment_method: string
  /** Cartao sera passado na maquininha, na entrega. */
  card_on_delivery?: boolean
  change_for_cents: number | null
  status: OrderStatus
  notes: string | null
  channel: OrderChannel
  /** Sequencial da loja ("01012" com o store_number). Nulo em pedido do iFood. */
  order_number: number | null
  /** Número curto do iFood, o que o cliente informa. Nulo fora do canal iFood. */
  ifood_display_id: string | null
  ifood_order_id: string | null
  /** Código que o entregador informa ao retirar o pedido na loja. */
  ifood_pickup_code: string | null
  /** Número curto do 99Food (Open Delivery), o que o cliente informa. Nulo fora desse canal. */
  opendelivery_display_id: string | null
  opendelivery_order_id: string | null
  /** Vem no join da listagem — o número curto da loja, para montar "01012". */
  stores?: { store_number: number } | null
  /** Payload bruto do iFood — usado para o horário prometido (delivery.deliveryDateTime). */
  external_payload?: Record<string, unknown> | null
  /**
   * Fatura do cliente num pedido de marketplace, calculada no servidor
   * (nobre-burguer/lib/cobranca-marketplace.ts). Nulo no canal próprio e em
   * payload sem total; ausente em servidor antigo. Só exibição: `total_cents`
   * continua sendo o valor da loja.
   */
  cobranca_marketplace?: CobrancaMarketplace | null
  /** Estágio do entregador do iFood, anexado na listagem. */
  ifood_driver?: {
    estagio: 'a_caminho' | 'na_loja' | 'coletou'
    nome: string | null
    veiculo: string | null
    pickupEtaMin?: number | null
    deliveryEtaMin?: number | null
    /** Instante (ISO) previsto de chegada na loja — conta para baixo na tela. Ausente em servidor antigo. */
    pickupEtaEm?: string | null
    /** Instante (ISO) em que chegou na loja (ARRIVED_AT_ORIGIN). */
    chegouEm?: string | null
    /** Corrida: pedidos com a mesma chave saem com o mesmo entregador. */
    rotaId?: string | null
    /** Ids dos OUTROS pedidos da mesma corrida. */
    rotaPedidos?: string[]
  }
  /** Limites por etapa do pedido próprio (min), carimbados na listagem — cor de urgência do cartão. */
  confirm_target_minutes?: number
  prep_target_minutes?: number
  ready_target_minutes?: number
  /** Nome da loja, carimbado na listagem — para a comanda impressa. */
  store_name?: string | null
  /**
   * Pedido agendado do canal próprio: quando o cliente quer RECEBER (entrega)
   * ou RETIRAR. Nulo = o quanto antes. Ausente em servidor sem a migration do
   * agendamento. A fila e a contagem de atraso usam a entrada na fila
   * (orderTiming.ts#inicioDaContagem), não a criação.
   */
  scheduled_for?: string | null
  acknowledged_at: string | null
  created_at: string
  updated_at: string
  order_items: OrderItem[]
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending:          'Pendente',
  awaiting_payment: 'Aguardando pagamento',
  paid:             'Pago',
  preparing:        'Preparando',
  ready_to_pickup:  'Pronto',
  out_for_delivery: 'Saiu para entrega',
  delivered:        'Entregue',
  cancelled:        'Cancelado',
}

export const PAYMENT_LABELS: Record<string, string> = {
  pix:              'Pix',
  cash:             'Dinheiro',
  credit_card:      'Crédito',
  debit_card:       'Débito',
  meal_voucher:     'Vale Ref.',
  food_voucher:     'Vale Alim.',
  ifood_online:     'Pago no iFood',
  card_on_delivery: 'Cartão na entrega',
}

/**
 * Dinheiro, vale e cartão na maquininha são cobrados na porta; o resto só chega
 * ao PDV depois de pago. O card precisa dizer isso — a forma sozinha ("Pix",
 * "Dinheiro") não responde "esse pedido já foi pago?".
 */
export function situacaoPagamento(order: Pick<Order, 'payment_method' | 'card_on_delivery' | 'status'> & { fulfillment_type?: FulfillmentType | null }): { texto: string; cobrar: boolean } {
  if (order.status === 'awaiting_payment') return { texto: 'Aguardando pagamento', cobrar: false }
  const naPorta = ['cash', 'meal_voucher', 'food_voucher'].includes(order.payment_method) || order.card_on_delivery === true
  if (!naPorta) return { texto: 'Pago', cobrar: false }
  return { texto: order.fulfillment_type === 'pickup' ? 'Cobrar na retirada' : 'Cobrar na entrega', cobrar: true }
}

export const KANBAN_COLUMNS: { id: string; label: string; statuses: OrderStatus[]; accent: string }[] = [
  // Sem coluna própria pra "novo": separar fazia o pedido "sumir" da fila
  // principal até alguém clicar nele. Mas também não pode parecer que já está
  // sendo preparado — então a coluna diz os dois ("Novos e em preparo") e os
  // que esperam aceite ficam num bloco fixo no topo, "Aguardando você
  // aceitar" (App.tsx). "Pronto" (ready_to_pickup) tem coluna própria porque
  // é a etapa entre confirmar e despachar — e o ciclo do iFood depende dela.
  // Online pendente não chega ao PDV: o servidor só o libera após o Mercado
  // Pago aprovar. Mantemos o tipo para que pedidos antigos sigam legíveis no histórico.
  { id: 'prep',     label: 'Novos e em preparo', statuses: ['pending','paid','preparing'], accent: '#3b82f6' },
  // "Agendados" só aparece quando há pedido agendado esperando a hora: ele
  // fica ali, fora da fila e sem cor de atraso, até ANTECEDENCIA_DA_FILA_MIN
  // antes do horário (orderTiming.ts) — aí passa sozinho para a fila. Mesma
  // coluna do painel web. Fica DEPOIS de "Novos e em preparo": no tablet o
  // bloco de aceite tem de ser a primeira coisa visível (decisão do PO).
  { id: 'agendados', label: 'Agendados', statuses: ['pending','paid'], accent: '#0ea5e9' },
  { id: 'ready',    label: 'Pronto',     statuses: ['ready_to_pickup'],            accent: '#14b8a6' },
  { id: 'delivery', label: 'Saiu para entrega', statuses: ['out_for_delivery'],           accent: '#a855f7' },
  { id: 'done',     label: 'Concluído',  statuses: ['delivered','cancelled'],      accent: '#6b7280' },
]

export function fmtMoney(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function timeAgo(iso: string, ate?: number) {
  const diff = Math.floor(((ate ?? Date.now()) - new Date(iso).getTime()) / 60000)
  if (diff < 1)  return 'agora'
  if (diff < 60) return `${diff}min`
  return `${Math.floor(diff / 60)}h${diff % 60 > 0 ? String(diff % 60).padStart(2, '0') : ''}`
}

/**
 * Canais em que a LOJA não manda no status sozinha — quem decide é o
 * marketplace. Espelha lib/order-flow.ts do app web; sem isto o balcão
 * ofereceria botão de etapa que o marketplace vai ignorar.
 */
export function ehMarketplace(channel: string | null | undefined): boolean {
  return canal(channel).marketplace
}

// ── Pedido manual pelo balcão ────────────────────────────────────────────
// Catálogo pra montar o carrinho na tela — o preço final de verdade sempre
// vem recalculado do servidor ao fechar (mesma trava do checkout web), então
// aqui não tem preço de complemento por variação nem limite por variação.

export interface CatalogoOpcao {
  id: string
  nome: string
  precoCents: number
}

export interface CatalogoGrupoComplemento {
  id: string
  nome: string
  minSelections: number
  maxSelections: number
  pricingRule: 'sum' | 'average' | 'highest'
  options: CatalogoOpcao[]
}

export interface CatalogoVariacao {
  id: string
  nome: string
  precoCents: number
}

export interface CatalogoProduto {
  id: string
  nome: string
  precoCents: number
  variacoes: CatalogoVariacao[]
  gruposComplemento: CatalogoGrupoComplemento[]
}

export interface CatalogoCategoria {
  id: string
  nome: string
  produtos: CatalogoProduto[]
}

/** Um grupo de complemento já escolhido, dentro de um item do carrinho. */
export interface CarrinhoComplemento {
  groupId: string
  groupNome: string
  optionIds: string[]
  /** Só pra exibir na tela — o total de verdade vem do servidor ao fechar. */
  opcoesNomes: string[]
}

export interface CarrinhoItem {
  /** Só pra distinguir linhas na tela (produto igual, escolhas diferentes) — não vai pro servidor. */
  chave: string
  productId: string
  productNome: string
  variationId: string | null
  variationNome: string | null
  quantity: number
  addonSelections: CarrinhoComplemento[]
  /** Preço unitário estimado (produto + variação + complementos, regra "sum") — só exibição. */
  precoUnitarioEstimadoCents: number
}

/**
 * Formas de pagamento do pedido manual. Pix aqui é o que já caiu na chave da
 * loja — o servidor grava o pedido de balcão como pendente, não como
 * aguardando pagamento, e a comanda sai "PAGO". Link de cartão segue fora.
 */
export const PAYMENT_METHODS_BALCAO: { value: string; label: string; cardOnDelivery?: boolean }[] = [
  { value: 'pix', label: 'Pix (já recebido)' },
  { value: 'cash', label: 'Dinheiro' },
  { value: 'credit_card', label: 'Crédito', cardOnDelivery: true },
  { value: 'debit_card', label: 'Débito', cardOnDelivery: true },
  { value: 'meal_voucher', label: 'Vale Refeição' },
  { value: 'food_voucher', label: 'Vale Alimentação' },
]
