import { forwardRef, useEffect, useId, useRef } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { X } from 'lucide-react'
import { nomeDoCanal } from '../canais'
import iconeIfood from '../assets/canais/icone-ifood.png'
import icone99Food from '../assets/canais/icone-99food.png'
import iconeSite from '../assets/canais/icone-site.png'
import iconeWhatsapp from '../assets/canais/icone-whatsapp.png'

/** As peças da tela. Mesma linguagem do painel do site (components/painel), escritas para o Tailwind v3 daqui. */

type Variante = 'primario' | 'secundario' | 'perigo' | 'fantasma'

const VARIANTES: Record<Variante, string> = {
  primario: 'border-verde bg-verde text-white hover:border-verde-escuro hover:bg-verde-escuro',
  secundario: 'border-campo bg-white text-grafite hover:bg-azulejo',
  perigo: 'border-perigo bg-perigo text-white hover:border-perigo-escuro hover:bg-perigo-escuro',
  fantasma: 'border-transparent bg-transparent text-grafite underline underline-offset-4 hover:bg-azulejo',
}

interface PropsDoBotao extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante
  /** O que falta para este botão funcionar. Aparece no lugar do rótulo. */
  falta?: string | null
  /** O que está acontecendo ("Confirmando"). Trava o botão e fica no lugar do rótulo. */
  andamento?: string | null
  /** O botão de quem está em pé, com a mão ocupada: 56 px. */
  grande?: boolean
}

/** Travado continua legível: cor cheia e o motivo escrito, nunca um rótulo apagado. */
export const Botao = forwardRef<HTMLButtonElement, PropsDoBotao>(function Botao(
  { variante = 'secundario', falta, andamento, grande = false, className = '', children, disabled, onClick, ...resto }, ref,
) {
  const travado = Boolean(falta || andamento || disabled)
  return (
    <button
      ref={ref}
      type="button"
      aria-disabled={travado || undefined}
      onClick={travado ? undefined : onClick}
      className={`inline-flex items-center justify-center gap-2 rounded border px-4 text-center text-base font-semibold leading-tight transition-colors ${grande ? 'min-h-[3.25rem]' : 'min-h-toque'} ${
        travado ? 'cursor-default border-linha bg-linha-tabela text-grafite-medio' : VARIANTES[variante]
      } ${className}`}
      {...resto}
    >
      {andamento || falta || children}
    </button>
  )
})

/** Ação sem texto: só onde o desenho já é conhecido (fechar, atualizar). */
export function BotaoIcone({ rotulo, children, className = '', ...resto }: { rotulo: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      title={rotulo}
      aria-label={rotulo}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded text-grafite transition-colors hover:bg-linha-tabela ${className}`}
      {...resto}
    >
      {children}
    </button>
  )
}

const CLASSE_CAMPO = 'block w-full rounded border border-campo bg-white px-3 text-base text-grafite placeholder:text-grafite-medio focus:border-verde focus:outline focus:outline-2 focus:outline-offset-0 focus:outline-verde'

/** Rótulo em cima, ajuda embaixo, erro no lugar da ajuda. */
export function Campo({ rotulo, ajuda, erro, className = '', children }: {
  rotulo: string
  ajuda?: ReactNode
  erro?: string | null
  className?: string
  children: (ligacao: { id: string; 'aria-describedby': string | undefined; 'aria-invalid': true | undefined }) => ReactNode
}) {
  const id = useId()
  const temApoio = Boolean(erro || ajuda)
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-base font-semibold">{rotulo}</label>
      {children({ id, 'aria-describedby': temApoio ? `${id}-apoio` : undefined, 'aria-invalid': erro ? true : undefined })}
      {temApoio && (
        <p id={`${id}-apoio`} role={erro ? 'alert' : undefined} className={`mt-1 text-base ${erro ? 'font-semibold text-perigo' : 'text-grafite-medio'}`}>{erro || ajuda}</p>
      )}
    </div>
  )
}

export const Entrada = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Entrada({ className = '', ...p }, ref) {
  return <input ref={ref} className={`${CLASSE_CAMPO} h-12 ${className}`} {...p} />
})

export const AreaDeTexto = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function AreaDeTexto({ className = '', ...p }, ref) {
  return <textarea ref={ref} className={`${CLASSE_CAMPO} resize-none py-2.5 leading-snug ${className}`} {...p} />
})

export function Selecao({ className = '', children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${CLASSE_CAMPO} h-12 ${className}`} {...p}>{children}</select>
}

/** Liga e desliga. A linha inteira é o alvo; o estado também vai escrito. */
export function Interruptor({ ligado, onMudar, titulo, ajuda }: { ligado: boolean; onMudar: (v: boolean) => void; titulo: string; ajuda?: ReactNode }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      onClick={() => onMudar(!ligado)}
      className="foco-dentro flex min-h-14 w-full items-center justify-between gap-4 border-b border-linha py-2.5 text-left hover:bg-azulejo"
    >
      <span className="min-w-0">
        <span className="block text-base font-semibold">{titulo}</span>
        {ajuda && <span className="block text-base text-grafite-medio">{ajuda}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-2 text-base">
        {ligado ? 'Ligado' : 'Desligado'}
        <span aria-hidden className={`flex h-7 w-12 items-center rounded border p-0.5 transition-colors ${ligado ? 'justify-end border-verde bg-verde' : 'justify-start border-campo bg-white'}`}>
          <span className={`h-full w-5 rounded-[2px] ${ligado ? 'bg-white' : 'bg-campo'}`} />
        </span>
      </span>
    </button>
  )
}

/** Duas a quatro opções à vista, uma escolhida. */
export function Escolha<T extends string>({ rotulo, valor, opcoes, onMudar, className = '' }: {
  rotulo: string
  valor: T
  opcoes: { valor: T; rotulo: string }[]
  onMudar: (v: T) => void
  className?: string
}) {
  return (
    <div role="radiogroup" aria-label={rotulo} className={`flex rounded border border-campo ${className}`}>
      {opcoes.map((o, i) => (
        <button
          key={o.valor}
          type="button"
          role="radio"
          aria-checked={valor === o.valor}
          onClick={() => onMudar(o.valor)}
          className={`foco-dentro min-h-toque flex-auto whitespace-nowrap px-4 text-base leading-tight transition-colors ${i > 0 ? 'border-l border-campo' : ''} ${
            valor === o.valor ? 'bg-verde font-semibold text-white' : 'bg-white hover:bg-azulejo'
          }`}
        >
          {o.rotulo}
        </button>
      ))}
    </div>
  )
}

const ICONES: Record<string, string> = { web: iconeSite, whatsapp: iconeWhatsapp, ifood: iconeIfood, '99food': icone99Food }

/** De onde veio o pedido: ícone do aplicativo e nome, uma vez. O balcão não tem ícone e vai sempre por escrito. */
export function CanalPedido({ canal, soIcone = false }: { canal: string | null | undefined; soIcone?: boolean }) {
  const icone = canal === 'balcao' ? null : ICONES[canal ?? 'web'] ?? ICONES.web
  if (soIcone && icone) {
    return <img src={icone} alt={nomeDoCanal(canal)} title={nomeDoCanal(canal)} width={26} height={26} className="h-[1.625rem] w-[1.625rem] shrink-0 object-contain" />
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-base">
      {icone && <img src={icone} alt="" width={22} height={22} className="h-[1.375rem] w-[1.375rem] shrink-0 object-contain" />}
      {nomeDoCanal(canal)}
    </span>
  )
}

/** Esc fecha a janela de cima, e só ela. O foco entra ao abrir e volta ao fechar. */
const janelas: symbol[] = []
function useJanela(onFechar: () => void) {
  const caixa = useRef<HTMLDivElement>(null)
  const fechar = useRef(onFechar)
  useEffect(() => { fechar.current = onFechar })
  useEffect(() => {
    const eu = Symbol('janela')
    janelas.push(eu)
    const anterior = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!caixa.current?.contains(document.activeElement)) caixa.current?.focus({ preventScroll: true })
    function aoTecla(e: KeyboardEvent) {
      if (janelas[janelas.length - 1] !== eu) return
      if (e.key === 'Escape') { e.stopPropagation(); fechar.current(); return }
      if (e.key !== 'Tab' || !caixa.current) return
      const focaveis = [...caixa.current.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]')].filter(x => x.offsetParent !== null)
      if (focaveis.length === 0) return
      const [primeiro, ultimo] = [focaveis[0], focaveis[focaveis.length - 1]]
      if (e.shiftKey && (document.activeElement === primeiro || document.activeElement === caixa.current)) { e.preventDefault(); ultimo.focus() }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus() }
    }
    window.addEventListener('keydown', aoTecla, true)
    return () => {
      window.removeEventListener('keydown', aoTecla, true)
      janelas.splice(janelas.indexOf(eu), 1)
      anterior?.focus({ preventScroll: true })
    }
  }, [])
  return caixa
}

/**
 * O que abre por cima. `lado` é a folha da direita, da altura da tela, para ler
 * e agir sem perder a fila de vista; `centro` é a pergunta curta.
 * As ações ficam no rodapé fixo, sempre no mesmo lugar.
 */
export function Folha({ titulo, onFechar, rodape, forma = 'lado', children }: {
  titulo: ReactNode
  onFechar: () => void
  rodape?: ReactNode
  forma?: 'lado' | 'centro'
  children?: ReactNode
}) {
  const caixa = useJanela(onFechar)
  const idTitulo = useId()
  const centro = forma === 'centro'
  return (
    <div
      className={`fixed inset-0 z-50 flex bg-grafite/50 ${centro ? 'items-center justify-center p-4' : 'justify-end'}`}
      onPointerDown={e => { if (e.target === e.currentTarget) onFechar() }}
    >
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        tabIndex={-1}
        className={`flex flex-col bg-white shadow-flutua outline-none ${centro ? 'max-h-full w-full max-w-[32rem] rounded' : 'h-full w-full max-w-[34rem]'}`}
      >
        <header className={`flex shrink-0 items-start justify-between gap-3 px-5 ${centro ? 'pt-4' : 'border-b border-linha py-3'}`}>
          <h2 id={idTitulo} className="min-w-0 self-center font-display text-numero font-extrabold">{titulo}</h2>
          <BotaoIcone rotulo="Fechar" onClick={onFechar} className="-mr-2"><X size={24} aria-hidden /></BotaoIcone>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-base">{children}</div>
        {rodape && <footer className={`flex shrink-0 flex-wrap gap-2 px-5 ${centro ? 'justify-end pb-5' : 'border-t border-linha py-4'}`}>{rodape}</footer>}
      </div>
    </div>
  )
}

/** Tela sem nada para mostrar: o que está acontecendo e, se houver, o primeiro gesto. */
export function Vazio({ titulo, children, acao }: { titulo: string; children?: ReactNode; acao?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-12 text-center">
      <p className="font-display text-titulo font-extrabold">{titulo}</p>
      {children && <p className="mt-2 max-w-[42rem] text-[1.25rem] leading-snug text-grafite [text-wrap:balance]">{children}</p>}
      {acao && <div className="mt-5">{acao}</div>}
    </div>
  )
}

/** Título de tela com o que muda a lista à direita. */
export function TopoDaTela({ titulo, children, acoes }: { titulo: string; children?: ReactNode; acoes?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="font-display text-titulo font-extrabold">{titulo}</h1>
        {children && <p className="mt-1 max-w-[46rem] text-base text-grafite">{children}</p>}
      </div>
      {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
    </div>
  )
}
