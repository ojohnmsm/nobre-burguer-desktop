import type { OrderStatus } from './types'
import { canal, type TomCanal } from './canais'
import { aguardandoHorario } from './orderTiming'

/**
 * O fluxo do pedido na cozinha, num lugar só — cópia de `lib/order-flow.ts` do
 * app web (a fonte da verdade), sincronizada em 18/12/2026. Ao mudar o fluxo
 * lá, copie aqui: o projeto mantém utilitários puros duplicados entre os dois.
 *
 * Quando cada tela tinha a própria lista de "próximos status", elas divergiram:
 * um pedido "pronto" no app aparecia "em preparo" no web.
 */

export interface FlowOrder {
  status: OrderStatus
  channel?: string | null
  fulfillment_type?: 'delivery' | 'pickup' | null
  /** `delivery_type` do protocolo nativo da 99Food: 0 retirada, 1 plataforma, 2 loja. */
  delivery_type?: unknown
  /** O web lê `delivery_type` daqui; o card passa o pedido inteiro, então aceitamos os dois. */
  external_payload?: Record<string, unknown> | null
  /** Pedido agendado do canal próprio (agendamento.ts / orderTiming.ts). */
  scheduled_for?: string | null
}

/**
 * Status para os quais existe uma ação da LOJA no iFood (confirm, readyToPickup,
 * dispatch). `delivered` e `cancelled` num pedido do iFood chegam por evento
 * (CON / CAN), nunca por botão — então o fluxo pra frente para em
 * `out_for_delivery` quando o pedido é do iFood.
 */
const IFOOD_ACIONAVEL: ReadonlySet<OrderStatus> = new Set<OrderStatus>([
  'preparing',
  'ready_to_pickup',
  'out_for_delivery',
])

export interface ProximaEtapa {
  status: OrderStatus
  /** Texto do botão grande. É uma AÇÃO ("Confirmar pedido"), não o nome do estado. */
  label: string
}

/**
 * A próxima etapa do pedido, ou `null` quando não há botão a mostrar (estado
 * terminal, ou pedido do marketplace esperando um evento dele).
 *
 * Ciente da modalidade: retirada pula "saiu para entrega" — o cliente busca no
 * balcão, então de "pronto" vai direto para "entregue".
 */
export function proximaEtapa(order: FlowOrder, agora?: number): ProximaEtapa | null {
  const isIfood = order.channel === 'ifood'
  const is99Food = order.channel === '99food'
  const isRetirada = order.fulfillment_type === 'pickup'
  const deliveryType = order.delivery_type ?? order.external_payload?.delivery_type
  const entrega99Food = deliveryType === 1 || deliveryType === '1'
  const entregaPropria99Food = deliveryType === 2 || deliveryType === '2'

  let proxima: ProximaEtapa | null
  switch (order.status) {
    case 'pending':
    case 'awaiting_payment':
    case 'paid':
      // Agendado antes da hora: o botão diz que vai começar ANTES do
      // combinado — a cozinha pode, mas sabendo. Mesmo status seguinte.
      proxima = aguardandoHorario(order, agora)
        ? { status: 'preparing', label: 'Começar agora (agendado)' }
        : { status: 'preparing', label: 'Confirmar pedido' }
      break
    case 'preparing':
      proxima = { status: 'ready_to_pickup', label: 'Marcar como pronto' }
      break
    case 'ready_to_pickup':
      proxima = isRetirada || entregaPropria99Food
        ? { status: 'delivered', label: 'Entregue ao cliente' }
        // A API nativa não permite à loja despachar ou concluir uma entrega
        // feita pela 99Food. Esperamos o evento do entregador. Se a modalidade
        // ainda não veio no callback, também falhamos fechados.
        : is99Food && entrega99Food
          ? null
          : is99Food
            ? null
            : { status: 'out_for_delivery', label: 'Saiu para entrega' }
      break
    case 'out_for_delivery':
      // Entrega feita pela 99Food: quem conclui é o entregador dela (evento
      // `deliveryStatus` 160 / `orderFinish`); o servidor recusa a ação.
      proxima = is99Food && !entregaPropria99Food
        ? null
        : { status: 'delivered', label: 'Concluir pedido' }
      break
    default:
      proxima = null
  }

  if (!proxima) return null

  // Pedido do iFood: só oferece a etapa se o iFood tem uma ação para ela. O
  // resto (concluir) é o iFood que dispara, quando o entregador finaliza.
  if (isIfood && !IFOOD_ACIONAVEL.has(proxima.status)) return null

  return proxima
}

/** Posição do status no fluxo (recebido = 0 … final = 4). Para barrar/comparar avanço. */
export function rankStatus(status: OrderStatus): number {
  switch (status) {
    case 'pending':
    case 'awaiting_payment':
    case 'paid':
      return 0
    case 'preparing':
      return 1
    case 'ready_to_pickup':
      return 2
    case 'out_for_delivery':
      return 3
    case 'delivered':
    case 'cancelled':
      return 4
  }
}

export type OrigemTom = TomCanal

export interface Origem {
  label: string
  tom: OrigemTom
}

/**
 * De onde o pedido veio, para o selo no card. O nome vem de `canais.ts` — a
 * fonte única do rótulo de canal no app (cópia da do web).
 */
export function origemDoPedido(channel: string | null | undefined): Origem {
  const info = canal(channel)
  return { label: info.nome, tom: info.tom }
}
