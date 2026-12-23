import type { WhatsappStatusConversation } from '../electron-api'
import { telefoneLegivel } from '../pedido'
import { quando, textoEspera } from '../quando'
import { TopoDaTela, Vazio } from './pecas'

/** Quem escreveu por último, quando não foi o cliente. */
const QUEM: Record<string, string> = { human_agent: 'Você: ', assistant: 'Atendente automático: ' }

/** As conversas que precisam de gente. Quem espera resposta vem primeiro, com a placa. */
export function Conversas({ conversas, precisaDeResposta, agora, onAbrir }: {
  conversas: WhatsappStatusConversation[]
  precisaDeResposta: (c: WhatsappStatusConversation) => boolean
  agora: number
  onAbrir: (c: WhatsappStatusConversation) => void
}) {
  if (conversas.length === 0) {
    return <Vazio titulo="Ninguém espera uma pessoa">O atendente automático está cuidando das conversas. Quando um cliente precisar de você, a conversa aparece aqui e o som toca.</Vazio>
  }
  // Pela situação, não por "já vi": abrir uma conversa não pode tirá-la do lugar.
  // Entre quem espera, primeiro quem espera há mais tempo.
  const desde = (c: (typeof conversas)[number]) => (c.lastMessage ? Date.parse(c.lastMessage.createdAt) : 0)
  const ordenadas = [...conversas].sort((a, b) => {
    const espA = a.status === 'awaiting_human'
    const espB = b.status === 'awaiting_human'
    return espA !== espB ? Number(espB) - Number(espA) : espA ? desde(a) - desde(b) : 0
  })
  return (
    <div className="h-full overflow-y-auto px-4 py-4 text-base">
      <div className="mx-auto max-w-[64rem]">
        <TopoDaTela titulo="WhatsApp">Só as conversas que precisam de uma pessoa ou que você está atendendo.</TopoDaTela>
        <ul className="border-t-2 border-grafite">
          {ordenadas.map(c => {
            const espera = precisaDeResposta(c)
            return (
              <li key={c.id} className="border-b border-linha">
                <button type="button" onClick={() => onAbrir(c)} aria-haspopup="dialog" className="foco-dentro block min-h-16 w-full py-3 text-left hover:bg-azulejo">
                  <span className="flex flex-wrap items-center justify-between gap-x-4">
                    <span className="text-[1.125rem] font-bold">{telefoneLegivel(c.phone)}</span>
                    <span className="flex items-center gap-3">
                      {c.storeLabel && <span className="font-semibold">{c.storeLabel}</span>}
                      <span className={espera ? 'rounded bg-placa px-2 font-bold' : 'text-grafite-medio'}>
                        {espera ? `Espera resposta${c.lastMessage ? ` há ${textoEspera(Math.max(0, Math.floor((agora - Date.parse(c.lastMessage.createdAt)) / 60000)))}` : ''}` : c.status === 'awaiting_human' ? 'Espera uma pessoa' : 'Você está atendendo'}
                      </span>
                      {c.lastMessage && !espera && <span className="text-grafite-medio">{quando(c.lastMessage.createdAt, agora)}</span>}
                    </span>
                  </span>
                  {c.lastMessage?.content && (
                    <span className="mt-0.5 line-clamp-2">{QUEM[c.lastMessage.role] ?? ''}{c.lastMessage.content}</span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
