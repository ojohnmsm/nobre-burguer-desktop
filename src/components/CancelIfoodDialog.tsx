import { useEffect, useRef, useState } from 'react'
import type { IfoodCancelReason } from '../electron-api'
import { Botao, Folha } from './pecas'

/** Nome do marketplace pra tela — só isto muda entre os dois canais. */
function nomeMarketplace(channel: string): string {
  return channel === '99food' ? '99Food' : 'iFood'
}

/**
 * Diálogo de cancelamento de pedido de marketplace (iFood, 99Food) — espelho
 * do componente do painel web. O motivo tem que sair da lista aceita para
 * AQUELE pedido (exigência da homologação): no iFood ela é buscada a cada
 * abertura, sem cache, porque muda conforme o estado do pedido; no 99Food é
 * fixa (enum da spec), mas o backend devolve as duas do mesmo jeito — o
 * componente não precisa saber a diferença.
 */
export function CancelIfoodDialog({
  orderId,
  channel,
  connectionId,
  onClose,
  onRequested,
  notify,
}: {
  orderId: string
  channel: string
  connectionId?: string
  onClose: () => void
  onRequested: () => void
  notify: (message: string, tipo?: 'info' | 'erro') => void
}) {
  const marketplace = nomeMarketplace(channel)
  const [reasons, setReasons] = useState<IfoodCancelReason[]>([])
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)

  // `onClose`/`notify` são recriadas a cada render do App (a cada ~7 s). Como
  // dependência do efeito, refaziam a busca e devolviam a seleção ao primeiro
  // motivo — o operador podia cancelar com o motivo errado.
  const onCloseRef = useRef(onClose)
  const notifyRef = useRef(notify)
  useEffect(() => { onCloseRef.current = onClose; notifyRef.current = notify })

  useEffect(() => {
    let cancelled = false
    window.api.getIfoodCancelReasons(orderId, connectionId)
      .then(res => {
        if (cancelled) return
        if (!res.ok) { notifyRef.current(res.error || `Não deu para carregar os motivos: o ${marketplace} não respondeu. Tente de novo.`, 'erro'); onCloseRef.current(); return }
        setReasons(res.reasons ?? [])
        setCode(res.reasons?.[0]?.code ?? '')
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `marketplace` deriva de `channel`, que não muda com o pedido aberto.
  }, [orderId, connectionId])

  async function submit() {
    const reason = reasons.find(r => r.code === code)
    if (!reason) return
    setSending(true)
    const res = await window.api.requestIfoodCancel(orderId, reason.code, reason.description, connectionId)
    setSending(false)
    if (!res.ok) { notify(res.error || `Não deu para cancelar: o ${marketplace} recusou.`, 'erro'); return }
    notify(`Cancelamento enviado. O pedido sai da fila quando o ${marketplace} confirmar.`)
    onRequested()
    onClose()
  }

  return (
    <Folha
      forma="centro"
      titulo={`Cancelar pedido do ${marketplace}?`}
      onFechar={onClose}
      rodape={
        <>
          <Botao onClick={onClose}>Manter pedido</Botao>
          <Botao
            variante="perigo"
            andamento={sending ? 'Enviando' : null}
            falta={loading ? 'Buscando os motivos' : code ? null : 'Sem motivo disponível'}
            onClick={() => void submit()}
          >
            Pedir cancelamento
          </Botao>
        </>
      }
    >
      {loading ? (
        <p>Buscando os motivos no {marketplace}.</p>
      ) : reasons.length === 0 ? (
        <p>O {marketplace} não ofereceu nenhum motivo de cancelamento para este pedido agora.</p>
      ) : (
        <>
          <fieldset>
            <legend className="mb-1 font-semibold">Por quê? O {marketplace} só aceita estes motivos.</legend>
            {reasons.map(reason => (
              <label key={reason.code} className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-linha py-2 hover:bg-azulejo">
                <input type="radio" name="motivo" value={reason.code} checked={code === reason.code} onChange={() => setCode(reason.code)} className="h-5 w-5 shrink-0 accent-verde" />
                <span className={code === reason.code ? 'font-semibold' : ''}>{reason.description}</span>
              </label>
            ))}
          </fieldset>
          <p className="mt-3 text-grafite-medio">O {marketplace} pode recusar ou abrir uma contestação. O pedido só sai da fila quando ele confirmar.</p>
        </>
      )}
    </Folha>
  )
}
