import { useEffect, useState } from 'react'
import { Loader2, MessageCircleQuestion } from 'lucide-react'
import type { CasoAtendente } from '../electron-api'
import { usePedirTexto } from './Confirmar'

/**
 * Cartões de um toque do atendente de WhatsApp (degrau 3).
 *
 * O que o atendente não resolveu sozinho chega aqui, para quem está no turno:
 * resumo, pedido e 2–3 respostas prontas, calculadas no servidor a partir das
 * políticas da loja. Um toque responde o cliente pelo WhatsApp da loja e
 * devolve a conversa ao atendente — ninguém precisa abrir a conversa.
 *
 * Fica numa faixa de rolagem horizontal, de altura limitada, acima da fila: em
 * destaque, mas sem empurrar os pedidos para fora da tela.
 */

function reais(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function esperando(criadoEm: string, agora: number): { texto: string; urgente: boolean } {
  const min = Math.max(0, Math.floor((agora - Date.parse(criadoEm)) / 60_000))
  if (min < 1) return { texto: 'agora', urgente: false }
  if (min < 60) return { texto: `há ${min} min`, urgente: min >= 10 }
  const h = Math.floor(min / 60)
  return { texto: `há ${h} h${min % 60 ? ` ${min % 60} min` : ''}`, urgente: true }
}

export function CasosPanel({
  casos,
  onResolver,
}: {
  casos: CasoAtendente[]
  onResolver: (caso: CasoAtendente, escolha: string, texto: string | null) => Promise<void>
}) {
  const pedirTexto = usePedirTexto()
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [agora, setAgora] = useState(() => Date.now())

  useEffect(() => {
    const relogio = setInterval(() => setAgora(Date.now()), 30_000)
    return () => clearInterval(relogio)
  }, [])

  async function resolver(caso: CasoAtendente, escolha: string, texto: string | null = null) {
    setOcupado(caso.id)
    try {
      await onResolver(caso, escolha, texto)
    } finally {
      setOcupado(null)
    }
  }

  async function comMinhasPalavras(caso: CasoAtendente) {
    const texto = await pedirTexto({
      titulo: `Responder ${caso.nome ?? caso.telefone}`,
      descricao: 'Sai pelo WhatsApp da loja como está escrito. Depois o atendente volta a atender essa conversa.',
      rotuloCampo: 'Sua resposta ao cliente',
      obrigatorio: true,
      confirmarRotulo: 'Mandar resposta',
    })
    if (texto) await resolver(caso, 'livre', texto)
  }

  if (casos.length === 0) return null

  return (
    <div className="px-3 py-2 bg-[var(--primary)]/10 border-b border-[var(--primary)]/30 flex-shrink-0">
      <p className="text-xs font-bold text-[var(--primary)] flex items-center gap-1.5 mb-1.5">
        <MessageCircleQuestion size={13} />
        {casos.length === 1 ? 'O atendente precisa de uma decisão' : `O atendente precisa de ${casos.length} decisões`}
        <span className="font-normal text-[var(--text-muted)]">· um toque responde o cliente</span>
      </p>
      <div className="flex gap-2 overflow-x-auto pb-1 max-h-[40vh]">
        {casos.map(caso => {
          const tempo = esperando(caso.criadoEm, agora)
          const travado = ocupado === caso.id
          return (
            <div key={`${caso.connectionId ?? ''}:${caso.id}`} className="w-80 flex-shrink-0 rounded-lg border border-[var(--primary)]/40 bg-[var(--card)] px-2.5 py-2 space-y-1.5 overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold truncate">
                  {caso.storeLabel && <span className="font-normal text-[var(--text-muted)]">{caso.storeLabel} · </span>}
                  {caso.titulo}
                </span>
                <span className={`text-[11px] font-bold flex-shrink-0 ${tempo.urgente ? 'text-[var(--danger)]' : 'text-[var(--primary)]'}`}>
                  {tempo.texto}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                {caso.nome ? `${caso.nome} · ` : ''}{caso.telefone}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">{caso.motivoTexto}</p>
              {caso.resumo && <p className="text-xs">{caso.resumo}</p>}
              {caso.ultimaDoCliente && (
                <p className="text-xs bg-[var(--surface)] border border-[var(--border)] rounded px-2 py-1">
                  <span className="text-[var(--text-muted)]">Cliente: </span>“{caso.ultimaDoCliente}”
                </p>
              )}
              {caso.pedido && (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Pedido <span className="font-bold text-[var(--text)]">#{caso.pedido.numero}</span> · {caso.pedido.canal} · {caso.pedido.statusTexto} · {reais(caso.pedido.totalCents)}
                </p>
              )}

              <div className="space-y-1.5 pt-0.5">
                {caso.respostas.map(r => (
                  <button
                    key={r.id}
                    onClick={() => void resolver(caso, r.id)}
                    disabled={travado}
                    title={`O cliente recebe: "${r.previa}"`}
                    className="w-full text-left rounded-lg border border-[var(--primary)]/50 px-2.5 py-1.5 hover:bg-[var(--primary)]/10 active:bg-[var(--primary)]/20 disabled:opacity-40"
                  >
                    <span className="block text-xs font-bold text-[var(--primary)]">{r.rotulo}</span>
                    {r.efeito && <span className="block text-[10px] text-[var(--text-muted)]">{r.efeito}</span>}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3 text-[11px]">
                <button onClick={() => void comMinhasPalavras(caso)} disabled={travado} className="font-medium text-[var(--primary)] underline disabled:opacity-40">
                  Responder com minhas palavras
                </button>
                <button onClick={() => void resolver(caso, 'encerrar')} disabled={travado} className="text-[var(--text-muted)] underline disabled:opacity-40">
                  Encerrar sem responder
                </button>
                {travado && <Loader2 size={12} className="animate-spin text-[var(--primary)]" />}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
