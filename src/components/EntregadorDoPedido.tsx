import { useEffect, useRef, useState } from 'react'
import type { Order } from '../types'
import { Campo, Selecao } from './pecas'

/** Lista fechada, a mesma do servidor (`lib/entregadores/regras.ts`): nada de texto livre sobre a pessoa. */
const MOTIVOS: [string, string][] = [
  ['nao_apareceu', 'Não apareceu'],
  ['desistiu', 'Desistiu da entrega'],
  ['problema_no_veiculo', 'Problema no veículo'],
  ['cliente_nao_recebeu', 'O cliente não recebeu'],
  ['cliente_ausente', 'Não achou o cliente'],
  ['endereco_errado', 'Endereço errado ou incompleto'],
  ['pedido_nao_estava_pronto', 'O pedido não estava pronto'],
  ['plataforma_trocou', 'A plataforma trocou'],
]

function nomeLegivel(nome: string | null): string {
  if (!nome?.trim()) return 'o entregador'
  const primeiro = nome.trim().split(/\s+/)[0]
  return primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase()
}

/**
 * Dentro do pedido aberto: o aviso, quando o histórico tem o que contar, e a
 * linha para marcar o que aconteceu. Não toca som e não trava botão nenhum.
 */
export function EntregadorDoPedido({ order, irAoAviso }: { order: Order; irAoAviso: boolean }) {
  // A lista chega de novo a cada 10 s; até lá vale o que acabou de ser marcado.
  const [marcados, setMarcados] = useState<Record<string, string | null>>({})
  const [enviando, setEnviando] = useState<string | null>(null)
  const [erro, setErro] = useState<{ id: string; texto: string } | null>(null)
  const aviso = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!irAoAviso) return
    const quadro = requestAnimationFrame(() => aviso.current?.scrollIntoView({ block: 'center' }))
    return () => cancelAnimationFrame(quadro)
  }, [irAoAviso])
  const historico = order.entregador_historico
  if (!historico || historico.chamados.length === 0) return null

  const motivoDe = (c: { id: string; motivoLoja: string | null }) => (c.id in marcados ? marcados[c.id] : c.motivoLoja) ?? ''

  async function marcar(id: string, escolhido: string) {
    const motivo = escolhido || null
    setEnviando(id)
    setErro(null)
    const r = await window.api.marcarEntregador(order.id, id, motivo, order.connectionId)
    setEnviando(null)
    if (r.ok) setMarcados(antes => ({ ...antes, [id]: motivo }))
    else setErro({ id, texto: r.error || 'Não deu para marcar. Tente de novo.' })
  }

  return (
    <div className="mt-3 space-y-3">
      {historico.aviso && (
        <div ref={aviso} className="rounded bg-placa px-3 py-2">
          <p className="font-bold">{historico.aviso.texto}</p>
          <p>{historico.aviso.oQueFazer}</p>
        </div>
      )}
      <details>
        <summary className="flex min-h-[3rem] cursor-pointer items-center font-semibold underline">Marcar o que aconteceu com o entregador</summary>
        <div className="space-y-4 pb-2 pt-1">
          {historico.chamados.map(c => (
            <Campo key={c.id} rotulo={`O que aconteceu com ${nomeLegivel(c.nome)}?`} ajuda={c.faltaMotivo && !motivoDe(c) ? `${c.oQueHouve}, motivo não informado` : c.oQueHouve} erro={erro?.id === c.id ? erro.texto : null}>
              {ligacao => (
                <Selecao {...ligacao} value={motivoDe(c)} disabled={enviando === c.id} onChange={e => void marcar(c.id, e.target.value)}>
                  <option value="">Nada marcado</option>
                  {MOTIVOS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                </Selecao>
              )}
            </Campo>
          ))}
        </div>
      </details>
    </div>
  )
}
