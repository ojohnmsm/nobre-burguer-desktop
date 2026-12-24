import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Maximize2, Minimize2, Minus, Printer, RefreshCw, X } from 'lucide-react'
import { silenciarAlertas } from '../notification-sound'
import { Botao, BotaoIcone } from './pecas'

export type Tab = 'kanban' | 'novo-pedido' | 'esgotar' | 'historico' | 'whatsapp' | 'settings'

const ABAS: { id: Tab; rotulo: string }[] = [
  { id: 'kanban', rotulo: 'Pedidos' },
  { id: 'novo-pedido', rotulo: 'Novo pedido' },
  { id: 'esgotar', rotulo: 'Esgotar' },
  { id: 'whatsapp', rotulo: 'WhatsApp' },
  { id: 'historico', rotulo: 'Histórico' },
  { id: 'settings', rotulo: 'Configurações' },
]

function contagem(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

const ARRASTAVEL = { WebkitAppRegion: 'drag' } as React.CSSProperties
const FIXO = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

/**
 * A barra de cima: a marca, para onde ir, e o que se muda no meio do
 * expediente (som, impressão, loja aberta). Tudo numa linha quando cabe;
 * quando não cabe, a navegação desce para a linha dela, inteira, sem menu escondido.
 * O que está fora do normal (som mudo, impressão desligada, cardápio parado)
 * fica escrito em amarelo enquanto durar.
 */
const AMARELO = '!border-placa !bg-placa !text-grafite'

/**
 * Cabe tudo numa linha? Medido, não por ponto de quebra: a barra muda de largura
 * com o que está escrito nela ("Cardápio pausado até amanhã, 11:00").
 */
function useCabeNumaLinha() {
  const barra = useRef<HTMLElement>(null)
  const marca = useRef<HTMLSpanElement>(null)
  const abas = useRef<HTMLUListElement>(null)
  const acoes = useRef<HTMLDivElement>(null)
  const janela = useRef<HTMLDivElement>(null)
  const [cabe, setCabe] = useState(true)
  const medir = useCallback(() => {
    if (!barra.current) return
    const folga = 56 // vãos entre as ações, mais um respiro
    const soma = (marca.current?.offsetWidth ?? 0) + (abas.current?.offsetWidth ?? 0) + (janela.current?.offsetWidth ?? 0) + folga
      + [...(acoes.current?.children ?? [])].reduce((total, x) => total + (x as HTMLElement).offsetWidth + 4, 0)
    setCabe(soma <= barra.current.clientWidth)
  }, [])
  useLayoutEffect(medir)
  useEffect(() => {
    const observador = new ResizeObserver(medir)
    if (barra.current) observador.observe(barra.current)
    void document.fonts?.ready.then(medir)
    return () => observador.disconnect()
  }, [medir])
  return { cabe, barra, marca, abas, acoes, janela }
}

export function Cabecalho({
  tab, onTab, configurado, contadores, silenciadoAte, carregando, atualizadoAs, onAtualizar,
  impressao, onImpressao, cardapio, onPausar, pausaAberta, janela, maximizada, onMaximizar,
}: {
  tab: Tab
  onTab: (t: Tab) => void
  configurado: boolean
  contadores: Partial<Record<Tab, number>>
  silenciadoAte: number
  carregando: boolean
  atualizadoAs: string | null
  onAtualizar: () => void
  impressao: 'ligada' | 'pausada' | 'sem-impressora'
  onImpressao: () => void
  /** O cardápio próprio parado à mão, e de qual loja quando há mais de uma. */
  cardapio: { texto: string; loja: string | null } | null
  onPausar: () => void
  pausaAberta: boolean
  /** Minimizar, maximizar e fechar são da janela do Windows; no tablet não há janela. */
  janela: boolean
  maximizada: boolean
  onMaximizar: () => void
}) {
  const { cabe, ...medidas } = useCabeNumaLinha()
  const abas = configurado ? ABAS : ABAS.filter(a => a.id === 'kanban' || a.id === 'settings')
  return (
    <header
      ref={medidas.barra}
      className={`relative shrink-0 items-stretch border-b border-linha bg-azulejo ${cabe ? 'flex' : 'grid grid-cols-[auto_1fr_auto]'}`}
      style={ARRASTAVEL}
      // Dois toques num botão da barra não podem maximizar a janela por acidente.
      onDoubleClick={e => { if (janela && !(e.target as HTMLElement).closest('button')) onMaximizar() }}
    >
      <span ref={medidas.marca} className="flex min-h-14 items-center pl-4 pr-5 font-display text-titulo font-extrabold leading-none text-verde">Cardápia</span>

      <nav aria-label="Telas" className={cabe ? '' : 'order-last col-span-3 overflow-x-auto border-t border-linha px-2'} style={FIXO}>
        <ul ref={medidas.abas} className="flex h-full w-max">
          {abas.map(a => {
            const ativa = tab === a.id
            const n = contadores[a.id] ?? 0
            return (
              <li key={a.id} className="flex">
                <button
                  type="button"
                  onClick={() => onTab(a.id)}
                  aria-current={ativa ? 'page' : undefined}
                  className={`foco-dentro flex min-h-14 items-center gap-1.5 whitespace-nowrap border-b-4 border-t-4 border-t-transparent px-2.5 text-base transition-colors ${ativa ? 'border-b-verde font-bold text-verde' : 'border-b-transparent hover:bg-linha-tabela'}`}
                >
                  {a.rotulo}
                  {n > 0 && <span className="rounded-full bg-placa px-2 font-bold leading-6 text-grafite">{n}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      </nav>

      <div ref={medidas.acoes} className="ml-auto flex flex-wrap items-center justify-end gap-1 py-1 pr-2 [&>*]:shrink-0 [&>*]:whitespace-nowrap" style={FIXO}>
        {configurado && (
          <>
            {impressao === 'pausada'
              ? <Botao className={AMARELO} onClick={onImpressao}>Impressão desligada. Ligar</Botao>
              : (
                <BotaoIcone
                  rotulo={impressao === 'sem-impressora' ? 'Impressão automática ligada, mas sem impressora escolhida. Toque para desligar' : 'Impressão automática ligada. Toque para desligar'}
                  onClick={onImpressao}
                >
                  <Printer size={22} aria-hidden />
                </BotaoIcone>
              )}
            <BotaoIcone rotulo={atualizadoAs ? `Atualizar pedidos. Atualizado às ${atualizadoAs}` : 'Atualizar pedidos'} onClick={onAtualizar}>
              <RefreshCw size={21} aria-hidden className={carregando ? 'animate-spin' : ''} />
            </BotaoIcone>
            {/* O silêncio fica escrito enquanto durar: ninguém pode achar que o som está ligado. */}
            {silenciadoAte > 0
              ? <Botao title="Sem som até a contagem acabar" className={`ml-1 ${AMARELO}`} onClick={() => silenciarAlertas(0)}>Ligar som ({contagem(silenciadoAte - Date.now())})</Botao>
              : <Botao className="ml-1" onClick={() => silenciarAlertas(5)}>Silenciar 5 min</Botao>}
            {/* Longe do silêncio: um para o som por 5 min, o outro para de vender. */}
            <span aria-hidden className="mx-3 h-8 border-l border-campo" />
            <Botao className={cardapio ? AMARELO : ''} aria-haspopup="dialog" aria-expanded={pausaAberta} onClick={onPausar}>
              {cardapio ? <span>{cardapio.texto}{cardapio.loja && <span className="block max-w-[14rem] truncate font-normal">{cardapio.loja}</span>}</span> : 'Pausar loja'}
            </Botao>
          </>
        )}
      </div>

      {janela && (
        <div ref={medidas.janela} className="flex border-l border-linha" style={FIXO}>
          <Janela rotulo="Minimizar" onClick={() => void window.api.minimizeWindow()}><Minus size={18} aria-hidden /></Janela>
          <Janela rotulo={maximizada ? 'Restaurar' : 'Maximizar'} onClick={onMaximizar}>{maximizada ? <Minimize2 size={17} aria-hidden /> : <Maximize2 size={17} aria-hidden />}</Janela>
          <Janela rotulo="Fechar" onClick={() => void window.api.closeWindow()} fechar><X size={20} aria-hidden /></Janela>
        </div>
      )}
    </header>
  )
}

function Janela({ rotulo, onClick, fechar = false, children }: { rotulo: string; onClick: () => void; fechar?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={rotulo}
      aria-label={rotulo}
      onClick={onClick}
      className={`foco-dentro flex min-h-14 w-11 items-center justify-center transition-colors ${fechar ? 'hover:bg-perigo hover:text-white' : 'hover:bg-linha-tabela'}`}
    >
      {children}
    </button>
  )
}
