import type { ReactNode } from 'react'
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
 * expediente (som, impressão, loja aberta). Numa linha a partir de 1180 px;
 * abaixo disso a navegação desce para a linha dela, inteira, sem menu escondido.
 */
export function Cabecalho({
  tab, onTab, configurado, contadores, silenciadoAte, carregando, atualizadoAs, onAtualizar,
  impressao, onImpressao, onPausar, pausaAberta, janela, maximizada, onMaximizar,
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
  onPausar: () => void
  pausaAberta: boolean
  /** Minimizar, maximizar e fechar são da janela do Windows; no tablet não há janela. */
  janela: boolean
  maximizada: boolean
  onMaximizar: () => void
}) {
  // "Ligar impressão" escrito ocupa mais que o ícone: a navegação desce antes.
  const [nav, lista] = impressao === 'pausada'
    ? ['min-[1340px]:order-none min-[1340px]:w-auto min-[1340px]:border-t-0', 'min-[1340px]:px-0']
    : ['min-[1180px]:order-none min-[1180px]:w-auto min-[1180px]:border-t-0', 'min-[1180px]:px-0']
  const abas = configurado ? ABAS : ABAS.filter(a => a.id === 'kanban' || a.id === 'settings')
  return (
    <header
      className="relative flex shrink-0 flex-wrap items-stretch border-b border-linha bg-azulejo"
      style={ARRASTAVEL}
      // Dois toques num botão da barra não podem maximizar a janela por acidente.
      onDoubleClick={e => { if (janela && !(e.target as HTMLElement).closest('button')) onMaximizar() }}
    >
      <span className="flex min-h-14 items-center pl-4 pr-5 font-display text-titulo font-extrabold leading-none text-verde">Cardápia</span>

      <nav aria-label="Telas" className={`order-last w-full overflow-x-auto border-t border-linha ${nav}`} style={FIXO}>
        <ul className={`flex h-full px-2 ${lista}`}>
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

      <div className="ml-auto flex items-center gap-1 pr-2" style={FIXO}>
        {configurado && (
          <>
            {impressao === 'pausada'
              ? <Botao onClick={onImpressao}>Ligar impressão</Botao>
              : (
                <BotaoIcone
                  rotulo={impressao === 'sem-impressora' ? 'Impressão automática ligada, mas sem impressora escolhida. Toque para pausar' : 'Impressão automática ligada. Toque para pausar'}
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
              ? <Botao title="Sem som até a contagem acabar" className="ml-1 !border-placa !bg-placa !text-grafite" onClick={() => silenciarAlertas(0)}>Ligar som ({contagem(silenciadoAte - Date.now())})</Botao>
              : <Botao className="ml-1" onClick={() => silenciarAlertas(5)}>Silenciar 5 min</Botao>}
            <Botao className="ml-1" aria-haspopup="dialog" aria-expanded={pausaAberta} onClick={onPausar}>Pausar loja</Botao>
          </>
        )}
      </div>

      {janela && (
        <div className="flex border-l border-linha" style={FIXO}>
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
