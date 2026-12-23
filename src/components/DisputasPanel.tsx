import { useCallback, useEffect, useState } from 'react'
import type { IfoodDispute } from '../electron-api'
import { fmtMoney } from '../types'
import { textoEspera } from '../quando'
import { Faixa } from './Avisos'
import { useConfirmar, usePedirTexto } from './Confirmar'
import { Botao, Folha } from './pecas'

/**
 * Disputas do iFood (Plataforma de Negociação) esperando resposta da loja.
 *
 * Sem resposta até `expiresAt`, o iFood decide sozinho — normalmente reembolsa
 * o cliente, e o dinheiro sai da conta da loja. Por isso a linha na fila já diz
 * o prazo; a contestação inteira abre na folha.
 */
function tempoRestante(expiresAt: string | null, agora: number): { texto: string; urgente: boolean } {
  if (!expiresAt) return { texto: 'O iFood não informou o prazo', urgente: false }
  const minutos = Math.floor((new Date(expiresAt).getTime() - agora) / 60000)
  if (minutos <= 0) return { texto: 'O prazo acabou', urgente: true }
  return { texto: `Responda em até ${textoEspera(minutos)}`, urgente: minutos < 30 }
}

function rotuloAcao(action: string | null): string {
  const a = (action ?? '').toUpperCase()
  if (a === 'CANCELLATION') return 'Cliente pediu cancelamento'
  if (a === 'REFUND') return 'Cliente pediu reembolso'
  if (a.includes('ITEM')) return 'Cliente reclamou de item'
  return 'Contestação do cliente'
}

function rotuloMomento(handshakeType: string | null): string | null {
  const t = (handshakeType ?? '').toUpperCase()
  if (t.includes('AFTER')) return 'após a entrega'
  if (t.includes('BEFORE') || t.includes('PRE')) return 'antes da entrega'
  return null
}

function rotuloTimeout(timeoutAction: string | null): string {
  const t = (timeoutAction ?? '').toUpperCase()
  if (t.includes('REJECT')) return 'o iFood recusa sozinho e o pedido é mantido'
  if (t.includes('ACCEPT') || t.includes('REFUND')) return 'o iFood aceita sozinho e o cliente é reembolsado'
  return 'o iFood decide sozinho'
}

export function DisputasPanel({ notify, temIfood }: { notify: (message: string, tipo?: 'info' | 'erro') => void; temIfood: boolean }) {
  const confirmar = useConfirmar()
  const pedirTexto = usePedirTexto()
  const [disputas, setDisputas] = useState<IfoodDispute[]>([])
  const [carregando, setCarregando] = useState(true)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [agora, setAgora] = useState(() => Date.now())
  const [aberto, setAberto] = useState(false)

  const carregar = useCallback(async () => {
    try {
      const data = await window.api.getIfoodDisputes()
      setDisputas(data?.disputas ?? [])
    } catch {
      // silencioso — não deve travar o resto do app
    } finally {
      setCarregando(false)
    }
  }, [])

  // Nenhuma loja ligada tem iFood conectado: a rota sempre voltaria vazia, e
  // não há por que gastar uma requisição por minuto perguntando isso de novo.
  useEffect(() => {
    if (!temIfood) return
    void carregar()
    const busca = setInterval(() => void carregar(), 60_000)
    const relogio = setInterval(() => setAgora(Date.now()), 30_000)
    return () => { clearInterval(busca); clearInterval(relogio) }
  }, [carregar, temIfood])

  async function responder(disputa: IfoodDispute, resposta: 'accept' | 'reject') {
    let motivo: string | null = null
    if (resposta === 'reject') {
      motivo = await pedirTexto({
        titulo: `Recusar a contestação${disputa.displayId ? ` do pedido ${disputa.displayId}` : ''}?`,
        descricao: 'O pedido é mantido e o iFood recebe o motivo. Ele exige uma explicação.',
        rotuloCampo: 'Motivo da recusa',
        obrigatorio: true,
        confirmarRotulo: 'Recusar contestação',
        perigo: true,
      })
      if (!motivo) return
    } else {
      const valor = disputa.refundMaxCents != null ? ` de até ${fmtMoney(disputa.refundMaxCents)}` : ''
      const ok = await confirmar({
        titulo: `Reembolsar o cliente${disputa.displayId ? ` do pedido ${disputa.displayId}` : ''}?`,
        descricao: `O reembolso${valor} sai do repasse da loja e não dá para desfazer.`,
        confirmarRotulo: 'Reembolsar cliente',
        cancelarRotulo: 'Voltar',
        perigo: true,
      })
      if (!ok) return
    }
    setOcupado(disputa.disputeId)
    try {
      const res = await window.api.respondIfoodDispute(disputa.disputeId, resposta, motivo, disputa.connectionId)
      if (!res.ok) { notify(res.error || 'Não deu para responder: o iFood não aceitou a resposta. Tente de novo.', 'erro'); return }
      notify(resposta === 'accept' ? 'Reembolso aceito' : 'Contestação recusada. O pedido foi mantido.')
      await carregar()
    } finally {
      setOcupado(null)
    }
  }

  if (!temIfood || carregando || disputas.length === 0) return null

  const maisUrgente = [...disputas].sort((a, b) => Date.parse(a.expiresAt ?? '9999-01-01') - Date.parse(b.expiresAt ?? '9999-01-01'))[0]
  const prazoDaLinha = tempoRestante(maisUrgente.expiresAt, agora)

  return (
    <>
      <Faixa tom={prazoDaLinha.urgente ? 'vermelha' : 'branca'} acoes={<Botao aria-haspopup="dialog" onClick={() => setAberto(true)}>Responder ao iFood</Botao>}>
        {disputas.length === 1
          ? `${rotuloAcao(maisUrgente.action)}${maisUrgente.displayId ? `, pedido ${maisUrgente.displayId} do iFood` : ' no iFood'}`
          : `${disputas.length} contestações de clientes no iFood`}. {prazoDaLinha.texto}.
      </Faixa>
      {aberto && (
        <Folha titulo={disputas.length === 1 ? 'Contestação no iFood' : 'Contestações no iFood'} onFechar={() => setAberto(false)}>
          {disputas.map(disputa => {
            const prazo = tempoRestante(disputa.expiresAt, agora)
            const momento = rotuloMomento(disputa.handshakeType)
            const travado = ocupado === disputa.disputeId
            return (
              <article key={disputa.id} className="border-b border-linha py-5 first:pt-0 last:border-b-0">
                <h3 className="text-secao font-bold">{rotuloAcao(disputa.action)}{momento ? `, ${momento}` : ''}</h3>
                {disputa.displayId && <p>Pedido {disputa.displayId}{disputa.storeLabel ? `, ${disputa.storeLabel}` : ''}</p>}
                <p className={`font-semibold ${prazo.urgente ? 'text-perigo' : ''}`}>{prazo.texto}. Sem resposta, {rotuloTimeout(disputa.timeoutAction)}.</p>
                {disputa.message && <p className="mt-2 rounded bg-azulejo px-3 py-2">O cliente escreveu: “{disputa.message}”</p>}
                {disputa.refundMaxCents != null && <p className="mt-2">Reembolso pedido: até {fmtMoney(disputa.refundMaxCents)}</p>}
                <p className="mt-2">Reembolsar tira o dinheiro do repasse da loja. Recusar mantém o pedido, e o iFood pede o motivo.</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Botao grande className="flex-1" andamento={travado ? 'Respondendo ao iFood' : null} onClick={() => void responder(disputa, 'accept')}>Reembolsar cliente</Botao>
                  <Botao grande className="flex-1" disabled={travado} onClick={() => void responder(disputa, 'reject')}>Recusar contestação</Botao>
                </div>
              </article>
            )
          })}
        </Folha>
      )}
    </>
  )
}
