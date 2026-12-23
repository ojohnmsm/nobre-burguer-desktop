import { useEffect, useRef, useState } from 'react'
import type { WhatsappConversationDetail, WhatsappMessage } from '../electron-api'
import { telefoneLegivel } from '../pedido'
import { horaDe } from '../quando'
import { useConfirmar } from './Confirmar'
import { AreaDeTexto, Botao, Folha } from './pecas'

interface Props {
  conversationId: string
  connectionId?: string
  onClose: () => void
  onChanged: () => void
}

function rotuloStatus(status: WhatsappConversationDetail['status'] | string): string {
  switch (status) {
    case 'awaiting_human': return 'Espera uma pessoa responder'
    case 'human_active': return 'Você está atendendo'
    case 'bot_active': return 'Atendente automático respondendo'
    case 'closed': return 'Conversa encerrada'
    case 'muted_automated': return 'Mensagem automática, sem resposta'
    default: return 'Situação desconhecida'
  }
}

const LADO: Record<string, string> = {
  customer: 'self-start bg-azulejo',
  human_agent: 'self-end border border-verde bg-white',
  assistant: 'self-end border border-linha bg-white',
}
const QUEM: Record<string, string> = { customer: 'Cliente', human_agent: 'Você', assistant: 'Atendente automático' }

export function WhatsappPanel({ conversationId, connectionId, onClose, onChanged }: Props) {
  const [conversation, setConversation] = useState<WhatsappConversationDetail | null>(null)
  const [messages, setMessages] = useState<WhatsappMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [reply, setReply] = useState('')
  const [sending, setSending] = useState(false)
  const [resuming, setResuming] = useState(false)
  const [error, setError] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const confirmar = useConfirmar()

  const load = async () => {
    try {
      const data = await window.api.getWhatsappMessages(conversationId, connectionId)
      setConversation(data.conversation)
      setMessages(data.messages ?? [])
      setError('')
    } catch {
      setError('Não deu para carregar a conversa: sem resposta do servidor')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const initialLoad = window.setTimeout(() => { void load() }, 0)
    const interval = window.setInterval(() => { void load() }, 5000)
    return () => {
      window.clearTimeout(initialLoad)
      window.clearInterval(interval)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, connectionId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  async function sendReply() {
    const message = reply.trim()
    if (!message || sending) return
    setSending(true)
    try {
      const ok = await window.api.sendWhatsappReply(conversationId, message, connectionId)
      if (ok === false) {
        setError('Não deu para enviar a mensagem: o WhatsApp não confirmou o envio')
        return
      }
      setReply('')
      setError('')
      onChanged()
      window.setTimeout(() => { void load() }, 1500)
    } catch {
      setError('Não deu para enviar a mensagem: sem resposta do servidor')
    } finally {
      setSending(false)
    }
  }

  async function resumeBot() {
    const ok = await confirmar({
      titulo: 'Devolver a conversa para o atendente automático?',
      descricao: 'O atendente automático volta a responder este cliente.',
      confirmarRotulo: 'Devolver conversa',
      cancelarRotulo: 'Continuar atendendo',
    })
    if (!ok) return
    setResuming(true)
    try {
      const feito = await window.api.resumeWhatsappBot(conversationId, connectionId)
      if (feito === false) {
        setError('Não deu para devolver a conversa: o servidor não confirmou')
        return
      }
      setError('')
      onChanged()
      void load()
    } catch {
      setError('Não deu para devolver a conversa: sem resposta do servidor')
    } finally {
      setResuming(false)
    }
  }

  return (
    <Folha
      titulo={conversation ? telefoneLegivel(conversation.phone) : 'Conversa'}
      onFechar={onClose}
      rodape={
        <div className="w-full space-y-2">
          {error && <p role="alert" className="font-semibold text-perigo">{error}</p>}
          <AreaDeTexto
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendReply() } }}
            placeholder="Escreva a resposta"
            aria-label="Resposta ao cliente"
            rows={2}
          />
          <div className="flex flex-wrap gap-2">
            <Botao variante="primario" grande className="flex-1" andamento={sending ? 'Enviando' : null} falta={reply.trim() ? null : 'Escreva a resposta'} onClick={() => void sendReply()}>Enviar resposta</Botao>
            <Botao grande className="flex-1" andamento={resuming ? 'Devolvendo' : null} onClick={() => void resumeBot()}>Devolver ao atendente automático</Botao>
          </div>
        </div>
      }
    >
      {conversation && (
        <p className="mb-4 font-semibold">{rotuloStatus(conversation.status)}{conversation.handoff_reason ? `. ${conversation.handoff_reason}.` : ''}</p>
      )}
      {loading ? (
        <p>Carregando a conversa.</p>
      ) : messages.length === 0 ? (
        !error && <p>Nenhuma mensagem nesta conversa ainda.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {messages.filter((message) => message.role !== 'tool').map((message) => (
            <div key={message.id} className={`max-w-[88%] select-text rounded px-3 py-2 ${LADO[message.role] ?? 'self-center bg-azulejo'}`}>
              <p className="font-semibold">{QUEM[message.role] ? `${QUEM[message.role]}, ` : ''}{horaDe(Date.parse(message.created_at))}</p>
              <p className="whitespace-pre-wrap break-words">{message.content}</p>
            </div>
          ))}
        </div>
      )}
      <div ref={bottomRef} />
    </Folha>
  )
}
