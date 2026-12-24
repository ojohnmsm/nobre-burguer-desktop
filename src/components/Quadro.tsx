import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import type { LojaLigada } from '../electron-api'
import type { Order, OrderStatus } from '../types'
import { fmtMoney } from '../types'
import { cardapioParado, comoEsta } from '../cardapio'
import { orderLabel } from '../orderLabel'
import { rankStatus } from '../orderFlow'
import { rotuloCurtoAgendado } from '../agendamento'
import { aguardandoHorario, ANTECEDENCIA_DA_FILA_MIN, compararFilaCozinha, entregadorDoPedido, horaLocal } from '../orderTiming'
import { compararEspera, ETAPA_EM_PALAVRAS, fraseDaCorrida, quantosItens, totalDoCliente, type Companheiro } from '../pedido'
import { CartaoCurto, CartaoPedido } from './CartaoPedido'
import { Botao, CanalPedido, Vazio } from './pecas'
import { ColunaRolavel } from './ColunaRolavel'
import { useFilaParada, type Coluna } from './useFilaParada'

/**
 * O quadro da cozinha: cada etapa mora sempre no mesmo lugar da tela, da
 * esquerda para a direita, e as três primeiras respostas (chegou? atrasou? o
 * que faço?) cabem sem rolar.
 *
 *   deitado   Confirmar | Em preparo (dois por linha) | Pronto e Saiu
 *   em pé     Confirmar em cima, Em preparo, Pronto ao lado de Saiu
 */

function colunaDaEtapa(order: Order, agora: number): Coluna {
  if (aguardandoHorario(order, agora)) return 'agendado'
  switch (order.status) {
    case 'preparing': return 'preparo'
    case 'ready_to_pickup': return 'pronto'
    case 'out_for_delivery': return 'rua'
    case 'delivered':
    case 'cancelled': return 'fim'
    default: return 'confirmar'
  }
}

/** Pedidos que saem com o mesmo entregador: quem mais vai na mochila. */
export function companheirosDeCorrida(orders: Order[], agora: number): Map<string, { chave: string; outros: Companheiro[] }> {
  const porCorrida = new Map<string, Order[]>()
  for (const order of orders) {
    const e = entregadorDoPedido(order, agora)
    if (!e?.rotaChave || e.estagio === 'coletou') continue
    porCorrida.set(e.rotaChave, [...(porCorrida.get(e.rotaChave) ?? []), order])
  }
  const resultado = new Map<string, { chave: string; outros: Companheiro[] }>()
  for (const [chave, lista] of porCorrida) {
    if (lista.length < 2) continue
    for (const order of lista) {
      const outros = lista.filter(o => o.id !== order.id).map(o => ({ numero: orderLabel(o), pronto: rankStatus(o.status) >= 2 }))
      resultado.set(order.id, { chave, outros })
    }
  }
  return resultado
}

/** Na mesma coluna, quem vai com o mesmo entregador fica lado a lado, no lugar do primeiro. */
function juntarCorridas(lista: Order[], corridas: Map<string, { chave: string }>): Order[] {
  const vistos = new Set<string>()
  return lista.flatMap(order => {
    if (vistos.has(order.id)) return []
    const chave = corridas.get(order.id)?.chave
    const grupo = chave ? lista.filter(o => corridas.get(o.id)?.chave === chave) : [order]
    grupo.forEach(o => vistos.add(o.id))
    return grupo
  })
}

/** De 1680 px em diante (`3xl`) Pronto e Saiu ficam lado a lado, e nada precisa grudar no pé. */
const TELA_LARGA = '(min-width: 1680px)'
function useTelaLarga(): boolean {
  return useSyncExternalStore(
    aoMudar => {
      const consulta = window.matchMedia(TELA_LARGA)
      consulta.addEventListener('change', aoMudar)
      return () => consulta.removeEventListener('change', aoMudar)
    },
    () => window.matchMedia(TELA_LARGA).matches,
  )
}

function Titulo({ children, quantos }: { children: ReactNode; quantos?: number }) {
  return (
    <h2 className="mb-3 flex shrink-0 items-baseline justify-between gap-3 border-b-2 border-grafite pb-1.5 text-secao font-bold">
      <span>{children}</span><span>{quantos}</span>
    </h2>
  )
}

function Nada({ children }: { children: ReactNode }) {
  return <p className="text-base text-grafite-medio">{children}</p>
}

/**
 * Rola por dentro só quando o quadro está deitado; em pé, a página inteira rola.
 * A barra (10 px, index.css) mora no vão entre as colunas, com ou sem rolagem:
 * assim o cartão tem sempre a largura do título.
 */
const ROLAVEL = 'lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:-mr-2.5 lg:[scrollbar-gutter:stable]'

/** Folga no fim do que rola: o último cartão passa por cima do rodapé "Mais 3 abaixo". */
const FIM = 'lg:pb-4'

export function Quadro({ orders, agora, atualizadoAs, carregando, falhou, onTentarDeNovo, onAbrir, onStatus, enviandoIds, lojas, onReabrirCardapio, reabrindoId }: {
  orders: Order[]
  agora: number
  /** Hora da última carga que deu certo: é o que diz que a fila vazia é verdade. */
  atualizadoAs: string | null
  carregando: boolean
  /** Nunca conseguiu carregar: não é "nenhum pedido", é não saber. */
  falhou: boolean
  onTentarDeNovo: () => void
  onAbrir: (id: string, noAviso?: boolean) => void
  onStatus: (id: string, status: OrderStatus) => void
  enviandoIds: Set<string>
  lojas: LojaLigada[]
  /** Só o cardápio próprio, com pergunta antes. */
  onReabrirCardapio: (loja: LojaLigada) => void
  /** Loja cujo cardápio está sendo reaberto agora. */
  reabrindoId: string | null
}) {
  const colunaDe = useCallback((order: Order) => colunaDaEtapa(order, agora), [agora])
  const fila = useFilaParada({ orders, colunaDe, enviandoIds, onStatus })
  const corridas = companheirosDeCorrida(orders, agora)
  const larga = useTelaLarga()

  const de = (coluna: Coluna) => orders.filter(o => fila.onde(o) === coluna)
  const naFila = (a: Order, b: Order) => compararFilaCozinha(a, b, agora)
  const confirmar = fila.ordenar(de('confirmar'), (a, b) => compararEspera(a, b, agora))
  const preparo = juntarCorridas(fila.ordenar(de('preparo'), naFila), corridas)
  const pronto = juntarCorridas(fila.ordenar(de('pronto'), naFila), corridas)
  const rua = fila.ordenar(de('rua'), naFila)
  const agendados = de('agendado').sort((a, b) => Date.parse(a.scheduled_for ?? '') - Date.parse(b.scheduled_for ?? ''))
  const concluidos = de('fim').sort(naFila)

  useEffect(() => { fila.guardar([confirmar, preparo, pronto, rua]) })

  if (carregando && orders.length === 0) return <Vazio titulo="Carregando os pedidos" />
  if (falhou && orders.length === 0) {
    return (
      <Vazio titulo="Não deu para carregar os pedidos" acao={<Botao variante="primario" grande onClick={onTentarDeNovo}>Tentar de novo</Botao>}>
        O aparelho não conseguiu falar com o servidor. Confira a internet; enquanto isso, veja os pedidos no painel pelo celular.
      </Vazio>
    )
  }

  const cartao = (Cartao: typeof CartaoPedido, order: Order, emPreparo = false) => {
    const corrida = corridas.get(order.id)
    const frase = corrida ? fraseDaCorrida(rankStatus(order.status) >= 2, corrida.outros) : null
    return (
      <Cartao
        key={order.id}
        order={order}
        agora={agora}
        onAbrir={onAbrir}
        onAvancar={fila.avancar}
        enviando={enviandoIds.has(order.id)}
        feito={fila.feitoDe(order.id)}
        corrida={frase?.texto ?? null}
        corridaEspera={frase?.espera ?? false}
        corridaPresa={frase?.presa ?? false}
        emPreparo={emPreparo}
      />
    )
  }

  const emAndamento = confirmar.length + preparo.length + pronto.length + rua.length + agendados.length
  if (emAndamento === 0) {
    const paradas = lojas.flatMap(loja => {
      const parado = cardapioParado(loja, agora)
      return parado ? [{ loja, parado }] : []
    })
    return (
      <div className="flex h-full flex-col overflow-y-auto">
        <div className="min-h-[20rem] flex-1">
          {paradas.length > 0 ? <CardapioParado paradas={paradas} varias={lojas.length > 1} agora={agora} onReabrir={onReabrirCardapio} reabrindoId={reabrindoId} /> : <Vazio titulo="Nenhum pedido agora">Quando chegar um, o som toca e ele aparece aqui sozinho.{atualizadoAs ? ` Última conferida às ${atualizadoAs}.` : ''}</Vazio>}
        </div>
        {concluidos.length > 0 && <div className="mx-auto w-full max-w-[60rem] px-4 pb-4"><Concluidos lista={concluidos} onAbrir={onAbrir} /></div>}
      </div>
    )
  }

  const peFixoPx = larga ? 0 : 56

  // Quem ainda espera de verdade; o que acabou de ser confirmado só não saiu do lugar.
  const esperando = confirmar.filter(o => colunaDe(o) === 'confirmar')

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-4 pt-4 lg:grid lg:grid-cols-[1fr_2fr_1fr] lg:gap-5 lg:overflow-hidden 3xl:grid-cols-[1fr_2fr_2fr]">
      <section aria-label="Esperando você confirmar" className="flex min-w-0 flex-col lg:min-h-0">
        {esperando.length > 0 ? (
          <h2 className="mb-3 shrink-0 whitespace-nowrap rounded bg-placa px-3 pb-1.5 pt-1 font-display text-titulo font-extrabold">{esperando.length} para confirmar</h2>
        ) : <Titulo>Nada para confirmar</Titulo>}
        <ColunaRolavel className={ROLAVEL} depois={n => `${n} ${n === 1 ? 'agendado' : 'agendados'}`}>
          <div className={FIM}>
            {confirmar.length === 0 && <Nada>Pedido novo toca o som e aparece aqui.</Nada>}
            <div className="grid grid-cols-1 items-start gap-3 min-[620px]:grid-cols-2 lg:grid-cols-1">
              {confirmar.map(o => cartao(CartaoPedido, o))}
            </div>
            {agendados.length > 0 && <Agendados lista={agendados} agora={agora} onAbrir={onAbrir} comTopo={confirmar.length > 0} />}
          </div>
        </ColunaRolavel>
      </section>

      <section aria-label="Em preparo" className="flex min-w-0 flex-col lg:min-h-0">
        <Titulo quantos={preparo.length}>Em preparo</Titulo>
        <ColunaRolavel className={ROLAVEL}>
          <div className={FIM}>
            {preparo.length === 0 && <Nada>Nada no fogo. Ao confirmar, o pedido vem para cá.</Nada>}
            <div className="grid grid-cols-1 items-start gap-3 min-[620px]:grid-cols-2">
              {preparo.map(o => cartao(CartaoPedido, o, true))}
            </div>
          </div>
        </ColunaRolavel>
      </section>

      {/* Numa coluna só, o título "Saiu para entrega" gruda no pé enquanto o lugar
          dele está fora da tela; por isso ele e os cartões são filhos diretos do que rola. */}
      <ColunaRolavel className={ROLAVEL} contar={larga ? 'article' : '[aria-label=Pronto] article'} peFixoPx={peFixoPx}>
      <div className={`grid content-start gap-x-4 gap-y-6 min-[620px]:grid-cols-2 lg:flex lg:flex-col lg:gap-0 3xl:grid 3xl:grid-cols-2 3xl:gap-x-4 3xl:gap-y-6 ${FIM}`}>
        <section aria-label="Pronto" className="min-w-0">
          <Titulo quantos={pronto.length}>Pronto</Titulo>
          {pronto.length === 0 && <Nada>Nada esperando no balcão.</Nada>}
          <div className="grid gap-3">{pronto.map(o => cartao(CartaoCurto, o))}</div>
        </section>
        <section aria-label="Saiu para entrega" className="min-w-0 lg:contents 3xl:block">
          <div className="lg:sticky lg:bottom-0 lg:z-10 lg:bg-white lg:pt-3 3xl:static 3xl:pt-0">
            <Titulo quantos={rua.length}>Saiu para entrega</Titulo>
          </div>
          {rua.length === 0 && <Nada>Ninguém na rua agora.</Nada>}
          <div className="grid gap-3">{rua.map(o => cartao(CartaoCurto, o))}</div>
        </section>
        {concluidos.length > 0 && (
          <div className="min-w-0 min-[620px]:col-span-2 lg:mt-6 3xl:col-span-2 3xl:mt-0">
            <Concluidos lista={concluidos} onAbrir={onAbrir} />
          </div>
        )}
      </div>
      </ColunaRolavel>
    </div>
  )
}

/** Fila vazia com o cardápio parado não é noite fraca: é a loja sem vender. Diz isso e dá o botão. */
function CardapioParado({ paradas, varias, agora, onReabrir, reabrindoId }: {
  paradas: { loja: LojaLigada; parado: { ate: string | null } }[]
  varias: boolean
  agora: number
  onReabrir: (loja: LojaLigada) => void
  reabrindoId: string | null
}) {
  const [primeira] = paradas
  const da = (loja: LojaLigada) => (varias && loja.storeName ? ` da ${loja.storeName}` : '')
  return (
    <Vazio
      titulo={paradas.length > 1 ? 'O cardápio próprio está parado nas suas lojas' : `O cardápio próprio${da(primeira.loja)} está ${comoEsta(primeira.parado, agora)}`}
      acao={
        <div className="flex flex-wrap justify-center gap-3">
          {paradas.map(({ loja }) => (
            <Botao
              key={loja.id}
              variante="primario"
              grande
              andamento={reabrindoId === loja.id ? 'Reabrindo' : null}
              onClick={() => onReabrir(loja)}
            >
              Reabrir cardápio{da(loja)}
            </Botao>
          ))}
        </div>
      }
    >
      Pedidos do site e do WhatsApp não entram{paradas.length === 1 && primeira.parado.ate ? ' até lá. Depois vale o horário da loja' : ''}. O iFood e a 99Food são à parte.
    </Vazio>
  )
}

/** Fora da fila até a hora chegar: só o horário e de quem é. Tocar abre, e dá para começar antes. */
function Agendados({ lista, agora, onAbrir, comTopo }: { lista: Order[]; agora: number; onAbrir: (id: string) => void; comTopo: boolean }) {
  return (
    <section aria-label="Agendados para mais tarde" className={comTopo ? 'mt-6' : 'mt-5'}>
      <h2 className="flex items-baseline justify-between gap-3 border-b-2 border-grafite pb-1.5 text-secao font-bold">
        <span>Agendados</span><span>{lista.length}</span>
      </h2>
      <ul>
        {lista.map(o => (
          <li key={o.id} data-depois className="border-b border-linha">
            <button type="button" onClick={() => onAbrir(o.id)} aria-haspopup="dialog" className="foco-dentro block min-h-14 w-full py-2 text-left hover:bg-azulejo">
              <span className="block font-display text-numero font-extrabold">{rotuloCurtoAgendado(o.scheduled_for!, agora)}</span>
              <span className="mt-0.5 block font-semibold">{orderLabel(o)} {o.customer_name}</span>
              <span className="block">
                {o.fulfillment_type === 'pickup' ? 'Retirada' : 'Entrega'}, {quantosItens(o)}{o.storeLabel ? `, ${o.storeLabel}` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-grafite-medio">Entram na fila {ANTECEDENCIA_DA_FILA_MIN} min antes do horário.</p>
    </section>
  )
}

function Concluidos({ lista, onAbrir }: { lista: Order[]; onAbrir: (id: string) => void }) {
  const [aberto, setAberto] = useState(false)
  return (
    <section>
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => setAberto(v => !v)}
        className="foco-dentro flex min-h-toque w-full items-center justify-between gap-3 border-y border-linha text-left text-base font-semibold hover:bg-azulejo"
      >
        <span>Entregues e cancelados</span>
        <span className="flex items-center gap-2">{lista.length}<ChevronDown size={22} aria-hidden className={aberto ? 'rotate-180' : ''} /></span>
      </button>
      {aberto && (
        <>
          <ul>{lista.map(o => <li key={o.id} className="border-b border-linha"><LinhaDoPedido order={o} onAbrir={onAbrir} /></li>)}</ul>
          <p className="py-2 text-grafite-medio">Das últimas 24 horas. Os mais antigos estão em Histórico.</p>
        </>
      )}
    </section>
  )
}

/** Um pedido já resolvido, numa linha que abre o detalhe. */
function LinhaDoPedido({ order, onAbrir }: { order: Order; onAbrir: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onAbrir(order.id)} aria-haspopup="dialog" className="foco-dentro flex min-h-14 w-full items-start justify-between gap-3 py-2 text-left text-base hover:bg-azulejo">
      <span className="min-w-0">
        <span className="block break-words"><strong>{orderLabel(order)}</strong> {order.customer_name}</span>
        <span className={`block ${order.status === 'cancelled' ? 'font-semibold text-perigo' : 'text-grafite-medio'}`}>
          {ETAPA_EM_PALAVRAS[order.status]} às {horaLocal(order.updated_at)}{order.storeLabel ? `, ${order.storeLabel}` : ''}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span>{fmtMoney(totalDoCliente(order))}</span>
        <CanalPedido canal={order.channel} />
      </span>
    </button>
  )
}
