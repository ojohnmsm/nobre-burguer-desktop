import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

/** Altura do rodapé "Mais 3 abaixo". Descontada sempre, à vista ou não: ele não pode esconder o cartão que o faz aparecer. */
const RODAPE_PX = 48

/**
 * Coluna que rola por dentro e diz o que ficou abaixo da dobra. Sem a frase,
 * três pedidos atrasados fora da tela são três pedidos que ninguém viu. Cartão
 * com menos da metade à vista conta como abaixo: ninguém monta pelo cabeçalho.
 *
 * Conta os `article` de `contar`, ou de tudo o que rola; `depois` conta outra
 * lista que vem no fim (os agendados), marcada com `data-depois`.
 */
export function ColunaRolavel({ children, className, peFixoPx = 0, depois, contar = 'article' }: {
  children: ReactNode
  /** Do contêiner que rola. */
  className: string
  /** Altura do que já está grudado no pé da coluna; o rodapé fica logo acima. */
  peFixoPx?: number
  /** "2 agendados": o nome do que vem marcado com `data-depois`. */
  depois?: (n: number) => string
  contar?: string
}) {
  const caixa = useRef<HTMLDivElement>(null)
  const [abaixo, setAbaixo] = useState({ cartoes: 0, depois: 0 })

  const escondidos = useCallback((seletor: string) => {
    const el = caixa.current
    if (!el || el.scrollHeight <= el.clientHeight + 4) return []
    const fundo = el.getBoundingClientRect().bottom - peFixoPx - RODAPE_PX
    return [...el.querySelectorAll<HTMLElement>(seletor)].filter(x => {
      const { top, height } = x.getBoundingClientRect()
      return top + height / 2 > fundo
    })
  }, [peFixoPx])

  const medir = useCallback(() => {
    const novo = { cartoes: escondidos(contar).length, depois: escondidos('[data-depois]').length }
    setAbaixo(atual => (atual.cartoes === novo.cartoes && atual.depois === novo.depois ? atual : novo))
  }, [escondidos, contar])

  useEffect(() => {
    const el = caixa.current
    if (!el) return
    const observador = new ResizeObserver(medir)
    observador.observe(el)
    if (el.firstElementChild) observador.observe(el.firstElementChild)
    return () => observador.disconnect()
  }, [medir])

  function irAteLa() {
    const el = caixa.current
    const alvo = escondidos(abaixo.cartoes > 0 ? contar : '[data-depois]')[0]
    if (!el || !alvo) return
    el.scrollBy({ top: alvo.getBoundingClientRect().top - el.getBoundingClientRect().top - 8, behavior: 'smooth' })
  }

  const partes = [
    abaixo.cartoes > 0 ? `Mais ${abaixo.cartoes}` : null,
    abaixo.depois > 0 && depois ? depois(abaixo.depois) : null,
  ].filter(Boolean)

  return (
    <div className="relative flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
      <div ref={caixa} onScroll={medir} className={className}>
        <div>{children}</div>
      </div>
      {partes.length > 0 && (
        <button
          type="button"
          onClick={irAteLa}
          style={{ bottom: peFixoPx }}
          className="foco-dentro absolute inset-x-0 z-20 flex h-12 items-center justify-between gap-1.5 border-t-2 border-grafite bg-white text-secao font-bold hover:bg-azulejo"
        >
          {partes.join(' e ')} abaixo<ChevronDown size={26} aria-hidden />
        </button>
      )}
    </div>
  )
}
