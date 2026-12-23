import { useCallback, useEffect, useRef, useState } from 'react'
import type { Order, OrderStatus } from '../types'

/** Com a mão em movimento a fila não anda. */
const SOSSEGO_MS = 1500
/** Cartão que acabou de mudar de lugar não aceita toque: o dedo ia para o outro. */
const TOQUE_ATRASADO_MS = 350

export type Coluna = 'confirmar' | 'agendado' | 'preparo' | 'pronto' | 'rua' | 'fim'

const FEITO: Partial<Record<OrderStatus, string>> = {
  preparing: 'Confirmado, foi para o preparo',
  ready_to_pickup: 'Pronto',
  out_for_delivery: 'Saiu para entrega',
  delivered: 'Entregue',
  cancelled: 'Pedido cancelado',
}

/**
 * Nada entra no lugar do botão que a pessoa acabou de tocar. O pedido muda de
 * etapa na hora (é o App que envia), mas o cartão fica onde estava até a mão
 * parar; e a ordem da coluna não muda com o dedo na tela. Confirmar cinco em
 * sequência não faz a fila correr debaixo do dedo.
 *
 * Só desenho: não segura, não adia nem repete nenhum envio.
 */
export function useFilaParada({ orders, colunaDe, enviandoIds, onStatus }: {
  orders: Order[]
  colunaDe: (order: Order) => Coluna
  enviandoIds: Set<string>
  onStatus: (id: string, status: OrderStatus) => void
}) {
  const [saindo, setSaindo] = useState<ReadonlyMap<string, { de: Coluna; texto: string; desde: number }>>(() => new Map())
  const [mexendo, setMexendo] = useState(false)
  const ultimoToque = useRef(0)
  const ultimaMudanca = useRef(0)
  const anterior = useRef(new Map<string, number>())
  const vivo = useRef({ orders, colunaDe, enviandoIds, onStatus })
  useEffect(() => { vivo.current = { orders, colunaDe, enviandoIds, onStatus } })

  useEffect(() => {
    let timer = 0
    const aoTocar = () => {
      ultimoToque.current = Date.now()
      setMexendo(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setMexendo(false), SOSSEGO_MS)
    }
    window.addEventListener('pointerdown', aoTocar, true)
    return () => { window.removeEventListener('pointerdown', aoTocar, true); window.clearTimeout(timer) }
  }, [])

  const temSaindo = saindo.size > 0
  useEffect(() => {
    if (!temSaindo) return
    const id = window.setInterval(() => {
      const { orders: lista, colunaDe: onde, enviandoIds: indo } = vivo.current
      const agora = Date.now()
      const parou = agora - ultimoToque.current >= SOSSEGO_MS
      setSaindo(atual => {
        const fica = new Map(atual)
        for (const [idPedido, s] of atual) {
          if (indo.has(idPedido) || agora - s.desde < 700) continue
          const order = lista.find(o => o.id === idPedido)
          // Continua na etapa de antes: a mudança não foi aceita, o botão volta já.
          if (!order || onde(order) === s.de) fica.delete(idPedido)
          else if (parou && indo.size === 0) fica.delete(idPedido)
        }
        return fica.size === atual.size ? atual : fica
      })
    }, 250)
    return () => window.clearInterval(id)
  }, [temSaindo])

  const avancar = useCallback((order: Order, status: OrderStatus) => {
    if (Date.now() - ultimaMudanca.current < TOQUE_ATRASADO_MS || vivo.current.enviandoIds.has(order.id)) return
    setSaindo(atual => new Map(atual).set(order.id, { de: vivo.current.colunaDe(order), texto: FEITO[status] ?? 'Mudou de etapa', desde: Date.now() }))
    vivo.current.onStatus(order.id, status)
  }, [])

  const onde = (order: Order): Coluna => saindo.get(order.id)?.de ?? colunaDe(order)

  /** Ordena a coluna; com a mão na tela, quem já estava fica onde estava e os novos vão para o fim. */
  function ordenar(lista: Order[], comparar: (a: Order, b: Order) => number): Order[] {
    const parada = mexendo || temSaindo
    return [...lista].sort((a, b) => {
      if (parada) {
        const [pa, pb] = [anterior.current.get(a.id), anterior.current.get(b.id)]
        if (pa !== undefined && pb !== undefined) return pa - pb
        if (pa !== undefined || pb !== undefined) return pa !== undefined ? -1 : 1
      }
      return comparar(a, b)
    })
  }

  /** Chamado com a tela já montada: guarda quem está onde e a hora em que mudou. */
  const assinatura = useRef('')
  function guardar(colunas: Order[][]) {
    const nova = colunas.map(c => c.map(o => o.id).join()).join('|')
    if (nova === assinatura.current) return
    assinatura.current = nova
    ultimaMudanca.current = Date.now()
    anterior.current = new Map(colunas.flatMap(c => c.map((o, i) => [o.id, i] as const)))
  }

  return { onde, avancar, ordenar, guardar, feitoDe: (id: string) => saindo.get(id)?.texto ?? null }
}
