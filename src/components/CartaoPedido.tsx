import { memo } from 'react'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import type { Order, OrderStatus } from '../types'
import { orderLabel } from '../orderLabel'
import { proximaEtapa } from '../orderFlow'
import { entregadorDoPedido } from '../orderTiming'
import { observacaoSemAgendamento } from '../agendamento'
import { avisoDoEntregador, faltaNoIfood, fraseDoDinheiro, montagemDoItem, PRAZO_IFOOD_MIN, precisaAceite, quantosItens, tempoDoPedido, type CorDaEspera, type TempoDoPedido } from '../pedido'
import { Botao, CanalPedido } from './pecas'

/** Itens escritos no cartão antes de "mais 3 itens". */
const MAX_ITENS = 4

export interface PropsDoCartao {
  order: Order
  /**
   * "Agora" em blocos de 15 s, não `Date.now()`: com a referência estável de
   * `order` (App.tsx), o memo pula os cartões em que nada mudou.
   */
  agora: number
  /** `noAviso`: abre já no aviso sobre o entregador. */
  onAbrir: (id: string, noAviso?: boolean) => void
  onAvancar: (order: Order, status: OrderStatus) => void
  enviando: boolean
  /** O pedido já andou, mas o cartão ainda não saiu do lugar: o que houve com ele. */
  feito: string | null
  /** Frase do outro pedido que sai com o mesmo entregador, pronta (texto, para o memo comparar). */
  corrida: string | null
  corridaEspera: boolean
  /** Pronto, mas só sai com outro que ainda está no fogo: sem o botão de despachar. */
  corridaPresa: boolean
  /** Está na coluna Em preparo. Vem de quem desenha: o cartão recém-confirmado ainda não saiu de Confirmar. */
  emPreparo?: boolean
}

const CORES: Record<CorDaEspera, string> = {
  nenhuma: '',
  amarelo: 'bg-placa',
  vermelho: 'bg-perigo text-white',
}

function Relogio({ tempo, emLinha = false }: { tempo: TempoDoPedido; emLinha?: boolean }) {
  const { numero, legenda, legendaAntes, cor } = tempo
  const texto = <span className="leading-none">{legenda}</span>
  const caixa = cor === 'nenhuma' ? '' : `rounded px-2 ${CORES[cor]}`
  if (emLinha) {
    return (
      <span className={`flex shrink-0 items-baseline gap-1 py-1 ${caixa}`}>
        {legendaAntes && texto}<span className="font-bold leading-none">{numero}</span>{!legendaAntes && texto}
      </span>
    )
  }
  return (
    <span className={`flex shrink-0 flex-col items-end gap-0.5 ${caixa} ${cor === 'nenhuma' ? '' : '-mr-1.5 -mt-1.5 pb-1.5 pt-1'}`}>
      {legendaAntes && texto}
      <span className="font-display text-numero font-extrabold leading-none">{numero}</span>
      {!legendaAntes && texto}
    </span>
  )
}

/** Retirada ou entrega: muda o que se faz com a sacola pronta. */
export function Modalidade({ order }: { order: Order }) {
  if (order.fulfillment_type === 'pickup') {
    return <span className="whitespace-nowrap rounded bg-grafite px-1.5 font-semibold text-white">Retirada</span>
  }
  return <span>Entrega{order.neighborhood ? ` em ${order.neighborhood}` : ''}</span>
}

/** O que a loja cobra na porta ganha contorno: é o entregador saindo sem cobrar. */
export function DinheiroDoPedido({ order }: { order: Order }) {
  const { texto, troco, cobrar } = fraseDoDinheiro(order)
  if (!cobrar) return <span className="block">{texto}</span>
  return (
    <span className="mt-1 block w-fit rounded border-2 border-grafite px-2 py-0.5 font-bold leading-snug">
      {texto}{troco && <span className="block">{troco}</span>}
    </span>
  )
}

/** Aviso dentro do cartão. Na placa amarela, alguém está parado esperando a loja. */
function Recado({ texto, espera }: { texto: string; espera: boolean }) {
  return <span className={`mt-1 block w-fit leading-snug ${espera ? 'rounded bg-placa px-2 py-0.5 font-bold' : ''}`}>{texto}</span>
}

/** O cartão abre: imprimir, cancelar, endereço e telefone moram lá. */
function VerPedido() {
  return <span className="ml-auto inline-flex shrink-0 items-center whitespace-nowrap font-semibold text-verde">Ver pedido<ChevronRight size={20} strokeWidth={2.5} aria-hidden className="-mr-1" /></span>
}

/**
 * Só quando há aviso, o que é raro. Fora do botão do cartão porque leva a outro
 * lugar: o pedido aberto já no aviso. Pesa pela letra e pelo ícone: a placa
 * amarela é do tempo e do que o cliente pediu. A área de toque sobe por cima do
 * respiro do cartão (`-mt-5 pt-4`) para o texto ficar junto das linhas de cima.
 */
function SinalDoEntregador({ order, feito, onAbrir }: PropsDoCartao) {
  const aviso = order.entregador_historico?.aviso
  if (feito || !aviso) return null
  return (
    <button
      type="button"
      onClick={() => onAbrir(order.id, true)}
      aria-haspopup="dialog"
      className="foco-dentro relative -mt-5 flex min-h-[3rem] w-full items-start gap-2 rounded px-3 pb-3 pt-4 text-left font-bold leading-snug hover:underline"
    >
      <TriangleAlert size={20} strokeWidth={2.5} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1">Entregador: {aviso.resumo}</span>
      <ChevronRight size={20} strokeWidth={2.5} aria-hidden className="shrink-0 text-verde" />
    </button>
  )
}

const ANDAMENTO: Partial<Record<OrderStatus, string>> = {
  preparing: 'Confirmando',
  ready_to_pickup: 'Marcando como pronto',
  out_for_delivery: 'Avisando que saiu',
  delivered: 'Concluindo',
}

/** O botão da etapa. Depois do toque, o lugar dele conta o que houve, com a mesma altura. */
function Acao({ order, agora, onAvancar, enviando, feito, corridaPresa }: PropsDoCartao) {
  const proxima = proximaEtapa(order, agora)
  if (feito && !enviando) {
    return <p role="status" className="mx-3 mb-3 flex min-h-toque items-center font-semibold leading-tight">{feito}</p>
  }
  if (corridaPresa && !enviando) return null
  if (esperaA99Food(order, agora) && !enviando) return <p className="mx-3 mb-3 font-semibold leading-snug">{fraseEsperaA99Food(order, agora)}</p>
  if (!proxima && !enviando) return null
  return (
    <div className="px-3 pb-3">
      <Botao
        className="w-full"
        grande={precisaAceite(order, agora)}
        variante={precisaAceite(order, agora) ? 'primario' : 'secundario'}
        andamento={enviando ? ANDAMENTO[feito ? order.status : proxima?.status ?? order.status] ?? 'Enviando' : null}
        onClick={() => proxima && onAvancar(order, proxima.status)}
      >
        {proxima?.label}
      </Botao>
    </div>
  )
}

/** Só manda entregar a sacola quando já há a quem entregar. */
export function fraseEsperaA99Food(order: Order, agora: number): string {
  const estagio = entregadorDoPedido(order, agora)?.estagio
  const chegou = estagio === 'na_loja' || estagio === 'coletou'
  return `${chegou ? 'Entregue a sacola ao entregador' : 'Quando o entregador chegar, entregue a sacola'}. A 99Food avisa quando sair.`
}

/** Pronto e sem botão: quem despacha é o entregador da 99Food, e o aviso vem dela. */
export function esperaA99Food(order: Order, agora: number): boolean {
  return order.channel === '99food' && order.status === 'ready_to_pickup' && proximaEtapa(order, agora) === null
}

/** Já tocado, o relógio perde a cor: ninguém mais precisa correr. */
function tempoNoCartao({ order, agora, feito }: PropsDoCartao): TempoDoPedido {
  const tempo = tempoDoPedido(order, agora)
  return feito ? { ...tempo, cor: 'nenhuma' } : tempo
}

const MOLDURA = 'flex flex-col rounded border border-campo bg-white text-base'
const CORPO = 'foco-dentro flex flex-1 flex-col items-stretch rounded p-3 pb-2.5 text-left transition-colors hover:bg-azulejo'

/** O que o cliente escreveu, na placa: "sem cebola" perdido no meio dos adicionais vira prato refeito. */
const PEDIDO_DO_CLIENTE = 'block rounded bg-placa px-2 py-1 font-bold leading-snug'

/**
 * A comanda inteira, para o pedido que ainda vai ser lido e montado. Tocar abre
 * o resto. Em preparo ela é lida da chapa, a dois metros: a letra cresce e sai
 * o que não se monta (dinheiro e nome do canal voltam em Pronto).
 */
export const CartaoPedido = memo(function CartaoPedido(props: PropsDoCartao) {
  const { order, agora, onAbrir, feito, corrida, corridaEspera, emPreparo: preparo = false } = props
  const numero = orderLabel(order)
  const entregador = avisoDoEntregador(order, agora)
  const passouDoPrazo = !feito && (faltaNoIfood(order, agora) ?? 1) <= 0
  const [doItem, daMontagem] = preparo ? ['text-[1.5rem] leading-[1.2]', 'text-[1.25rem] leading-snug'] : ['text-[1.125rem]', '']
  const observacao = observacaoSemAgendamento(order.notes, order.scheduled_for)
  // "mais 1 item" ocuparia a linha do próprio item.
  const cabem = order.order_items.length > MAX_ITENS + 1 ? MAX_ITENS : MAX_ITENS + 1
  const escondidos = order.order_items.length - cabem

  return (
    <article aria-label={`Pedido ${numero}, ${order.customer_name}`} className={MOLDURA}>
      <button type="button" onClick={() => onAbrir(order.id)} aria-haspopup="dialog" className={CORPO}>
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0 break-all font-display text-pedido font-extrabold">{numero}</span>
          <Relogio tempo={tempoNoCartao(props)} />
        </span>
        <span className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3">
          <span className="min-w-0 flex-1 break-words font-semibold">{order.customer_name}</span>
          <CanalPedido canal={order.channel} soIcone={preparo} />
        </span>
        <span className="mt-0.5 flex items-center gap-x-3">
          <span className="min-w-0 truncate"><Modalidade order={order} /></span>
          <VerPedido />
        </span>
        {order.storeLabel && <span className="block font-semibold">{order.storeLabel}</span>}

        <span className="mt-2 block border-t border-linha pt-2">
          {order.order_items.slice(0, cabem).map(item => {
            const montagem = montagemDoItem(item)
            const pedido = item.notes?.trim()
            return (
              <span key={item.id} className={`flex gap-2 leading-snug ${preparo ? 'mb-2' : 'mb-1'}`}>
                <strong className={`shrink-0 ${doItem}`}>{item.quantity}×</strong>
                <span className="min-w-0 flex-1">
                  <span className={`font-semibold ${doItem} ${preparo ? 'block' : ''}`}>{item.product_name}{item.variation_name ? `, ${item.variation_name}` : ''}</span>
                  {montagem && <span className={`${daMontagem} ${preparo ? 'block' : ''}`}> {montagem}</span>}
                  {pedido && <span className={`mt-1 ${PEDIDO_DO_CLIENTE} ${daMontagem}`}>{pedido}</span>}
                </span>
              </span>
            )
          })}
          {escondidos > 0 && <span className={`block font-semibold ${daMontagem}`}>mais {escondidos} itens</span>}
        </span>
        {/* Inteira, nunca com reticências: a alergia costuma vir no fim da frase. */}
        {observacao && <span className={`mt-1 ${PEDIDO_DO_CLIENTE} ${daMontagem}`}>Cliente pediu: {observacao}</span>}

        <span className="mt-auto block pt-1">
          {!preparo && <DinheiroDoPedido order={order} />}
          {entregador && <Recado {...entregador} />}
          {corrida && <Recado texto={corrida} espera={corridaEspera} />}
          {passouDoPrazo && <span className="mt-1 block font-bold text-perigo">Passou dos {PRAZO_IFOOD_MIN} min. Confira no iFood.</span>}
        </span>
      </button>
      <SinalDoEntregador {...props} />
      <Acao {...props} />
    </article>
  )
})

/** O pedido que a cozinha já montou: número, há quanto tempo, de quem é e o próximo passo. */
export const CartaoCurto = memo(function CartaoCurto(props: PropsDoCartao) {
  const { order, agora, onAbrir, corrida, corridaEspera } = props
  const numero = orderLabel(order)
  const entregador = avisoDoEntregador(order, agora)
  const tempo = tempoNoCartao(props)
  return (
    <article aria-label={`Pedido ${numero}, ${order.customer_name}`} className={MOLDURA}>
      <button type="button" onClick={() => onAbrir(order.id)} aria-haspopup="dialog" className={CORPO}>
        <span className="flex items-center justify-between gap-3">
          <span className="font-display text-titulo font-extrabold leading-none">{numero}</span>
          {/* "há 6 min": o título da coluna já diz se está pronto ou na rua. */}
          <span className="flex items-center gap-1">
            <Relogio emLinha tempo={{ ...tempo, legenda: tempo.legenda.endsWith('há') ? 'há' : tempo.legenda }} />
            <ChevronRight size={24} strokeWidth={2.5} aria-hidden className="-mr-1.5 text-verde" />
          </span>
        </span>
        <span className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
          <span className="min-w-0 break-words font-semibold">{order.customer_name}</span>
          <CanalPedido canal={order.channel} />
        </span>
        <span className="flex flex-wrap items-center gap-x-3">
          <Modalidade order={order} />
          <span>{quantosItens(order)}</span>
          {order.storeLabel && <span className="font-semibold">{order.storeLabel}</span>}
        </span>
        {/* Quem despacha confere o dinheiro na porta; o que já está pago não ajuda aqui. */}
        {fraseDoDinheiro(order).cobrar && <DinheiroDoPedido order={order} />}
        {entregador && <Recado {...entregador} />}
        {corrida && <Recado texto={corrida} espera={corridaEspera} />}
      </button>
      <SinalDoEntregador {...props} />
      <Acao {...props} />
    </article>
  )
})
