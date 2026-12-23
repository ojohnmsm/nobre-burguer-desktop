import type { Order, OrderStatus } from '../types'
import { fmtMoney } from '../types'
import { orderLabel } from '../orderLabel'
import { ETAPA_EM_PALAVRAS, quantosItens, totalDoCliente } from '../pedido'
import { quando } from '../quando'
import { Botao, CanalPedido, Selecao, TopoDaTela } from './pecas'

const TODOS: OrderStatus[] = ['pending', 'awaiting_payment', 'paid', 'preparing', 'ready_to_pickup', 'out_for_delivery', 'delivered', 'cancelled']

/** "Esperando você confirmar" serve a dois status; no filtro eles precisam se distinguir. */
const NO_FILTRO: Partial<Record<OrderStatus, string>> = { pending: 'Sem confirmar', paid: 'Pago, sem confirmar' }

/** Pedidos de mais de 24 horas: uma linha cada, e o detalhe ao tocar. */
export function Historico({ orders, agora, carregando, carregandoMais, falhou, temMais, filtro, onFiltro, onMais, onTentarDeNovo, onAbrir }: {
  orders: Order[]
  agora: number
  carregando: boolean
  carregandoMais: boolean
  falhou: boolean
  temMais: boolean
  filtro: OrderStatus | ''
  onFiltro: (s: OrderStatus | '') => void
  onMais: () => void
  onTentarDeNovo: () => void
  onAbrir: (id: string) => void
}) {
  return (
    <div className="h-full overflow-y-auto px-4 py-4 text-base">
      <div className="mx-auto max-w-[64rem]">
        <TopoDaTela
          titulo="Histórico"
          acoes={
            <Selecao value={filtro} onChange={e => onFiltro(e.target.value as OrderStatus | '')} aria-label="Mostrar pedidos por situação" className="!w-auto font-semibold">
              <option value="">Todas as situações</option>
              {TODOS.map(s => <option key={s} value={s}>{NO_FILTRO[s] ?? ETAPA_EM_PALAVRAS[s]}</option>)}
            </Selecao>
          }
        >
          Pedidos com mais de 24 horas, na situação em que pararam.
        </TopoDaTela>

        {carregando ? (
          <p>Carregando o histórico.</p>
        ) : falhou && orders.length === 0 ? (
          <>
            <p className="mb-3 font-semibold text-perigo">Não deu para carregar o histórico: o servidor não respondeu.</p>
            <Botao variante="primario" onClick={onTentarDeNovo}>Tentar de novo</Botao>
          </>
        ) : orders.length === 0 ? (
          <p>{filtro ? 'Nenhum pedido antigo nesta situação.' : 'Nenhum pedido com mais de 24 horas ainda. Os de hoje estão em Pedidos.'}</p>
        ) : (
          <>
            <ul className="border-t-2 border-grafite">
              {orders.map(order => (
                <li key={order.id} className="border-b border-linha">
                  <button
                    type="button"
                    onClick={() => onAbrir(order.id)}
                    aria-haspopup="dialog"
                    className="foco-dentro grid min-h-16 w-full grid-cols-[5rem_1fr_auto] items-center gap-x-4 py-2 text-left hover:bg-azulejo min-[900px]:grid-cols-[5rem_1.4fr_1fr_1fr_auto]"
                  >
                    <span className="font-display text-numero font-extrabold">{orderLabel(order)}</span>
                    <span className="min-w-0">
                      <span className="block break-words font-semibold">{order.customer_name}</span>
                      <span className="block text-grafite-medio">{quando(order.created_at, agora)}, {quantosItens(order)}{order.storeLabel ? `, ${order.storeLabel}` : ''}</span>
                    </span>
                    <span className="hidden min-[900px]:flex"><CanalPedido canal={order.channel} /></span>
                    <span className={`col-start-2 row-start-2 min-[900px]:col-start-4 min-[900px]:row-start-1 ${order.status === 'cancelled' ? 'font-semibold text-perigo' : ''}`}>{ETAPA_EM_PALAVRAS[order.status]}</span>
                    <span className="col-start-3 row-start-1 text-right font-semibold min-[900px]:col-start-5">{fmtMoney(totalDoCliente(order))}</span>
                  </button>
                </li>
              ))}
            </ul>
            {temMais && (
              <Botao grande className="mt-4 w-full" andamento={carregandoMais ? 'Carregando' : null} onClick={onMais}>Carregar mais pedidos</Botao>
            )}
          </>
        )}
      </div>
    </div>
  )
}
