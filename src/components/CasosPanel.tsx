import { useState } from 'react'
import type { CasoAtendente, RespostaCaso } from '../electron-api'
import { fmtMoney } from '../types'
import { telefoneLegivel } from '../pedido'
import { textoEspera } from '../quando'
import { Faixa } from './Avisos'
import { useConfirmar, usePedirTexto } from './Confirmar'
import { Botao, Folha } from './pecas'

/**
 * A pergunta antes de uma resposta que mexe em dinheiro: crédito, cupom ou
 * cancelamento não se desfazem com outro toque. Nulo para a que é só mensagem.
 */
function antesDeMandar(r: RespostaCaso, caso: CasoAtendente): { titulo: string; confirmarRotulo: string } | null {
  if (!r.efeito) return null
  if (/cancela/i.test(r.efeito)) {
    return { titulo: `Mandar a resposta e cancelar o pedido${caso.pedido ? ` ${caso.pedido.numero}` : ''}?`, confirmarRotulo: 'Mandar e cancelar' }
  }
  const valor = `${r.rotulo} ${r.efeito}`.match(/R\$\s?[\d.]+(?:,\d{2})?/)?.[0]
  const cupom = /cupom/i.test(r.rotulo)
  if (valor) return { titulo: cupom ? `Mandar a resposta e dar um cupom de ${valor}?` : `Mandar a resposta e dar ${valor} de crédito?`, confirmarRotulo: `Mandar e dar ${valor}` }
  const pct = r.rotulo.match(/\d+\s?%/)?.[0]
  return pct ? { titulo: `Mandar a resposta e dar ${pct} de desconto?`, confirmarRotulo: `Mandar e dar ${pct}` } : null
}

/**
 * O que o atendente de WhatsApp não resolveu sozinho chega aqui, para quem está
 * no turno: resumo, pedido e 2 ou 3 respostas prontas, calculadas no servidor
 * pelas políticas da loja. Um toque na resposta responde o cliente pelo
 * WhatsApp da loja e devolve a conversa ao atendente; a que dá crédito, cupom
 * ou cancela pergunta antes.
 *
 * Na fila é uma linha só, com quem espera e há quanto tempo; o caso inteiro
 * abre na folha, sem empurrar os pedidos.
 */
export function CasosPanel({ casos, agora, onResolver }: {
  casos: CasoAtendente[]
  agora: number
  onResolver: (caso: CasoAtendente, escolha: string, texto: string | null) => Promise<void>
}) {
  const pedirTexto = usePedirTexto()
  const confirmar = useConfirmar()
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [aberto, setAberto] = useState(false)

  async function resolver(caso: CasoAtendente, escolha: string, texto: string | null = null) {
    if (ocupado) return
    setOcupado(caso.id)
    try {
      await onResolver(caso, escolha, texto)
    } finally {
      setOcupado(null)
    }
  }

  async function mandar(caso: CasoAtendente, r: RespostaCaso) {
    if (ocupado) return
    const pergunta = antesDeMandar(r, caso)
    if (pergunta) {
      const { titulo, confirmarRotulo } = pergunta
      const ok = await confirmar({ titulo, descricao: <>{caso.nome ?? telefoneLegivel(caso.telefone)} vai ler: “{r.previa}”<span className="mt-2 block">{r.efeito}</span></>, confirmarRotulo, cancelarRotulo: 'Voltar', perigo: true })
      if (!ok) return
    }
    await resolver(caso, r.id)
  }

  async function comMinhasPalavras(caso: CasoAtendente) {
    const texto = await pedirTexto({
      titulo: `Responder ${caso.nome ?? telefoneLegivel(caso.telefone)}`,
      descricao: 'Sai pelo WhatsApp da loja como está escrito. Depois o atendente volta a atender essa conversa.',
      rotuloCampo: 'Sua resposta ao cliente',
      obrigatorio: true,
      confirmarRotulo: 'Mandar resposta',
    })
    if (texto) await resolver(caso, 'livre', texto)
  }

  if (casos.length === 0) return null
  const espera = (caso: CasoAtendente) => textoEspera(Math.max(0, Math.floor((agora - Date.parse(caso.criadoEm)) / 60_000)))
  const [primeiro] = casos

  return (
    <>
      <Faixa tom="branca" acoes={<Botao aria-haspopup="dialog" onClick={() => setAberto(true)}>{casos.length === 1 ? 'Escolher a resposta' : 'Ver todos'}</Botao>}>
        {casos.length === 1
          ? `${primeiro.nome ?? telefoneLegivel(primeiro.telefone)} espera uma decisão sua: ${primeiro.titulo.charAt(0).toLowerCase()}${primeiro.titulo.slice(1)}, há ${espera(primeiro)}`
          : `${casos.length} clientes esperam uma decisão sua no WhatsApp`}
      </Faixa>
      {aberto && (
        <Folha titulo={casos.length === 1 ? 'Um cliente espera sua decisão' : `${casos.length} clientes esperam sua decisão`} onFechar={() => setAberto(false)}>
          {casos.map(caso => {
            const travado = ocupado === caso.id
            return (
              <article key={`${caso.connectionId ?? ''}:${caso.id}`} className="border-b border-linha py-5 first:pt-0 last:border-b-0">
                <h3 className="text-secao font-bold">{caso.titulo}</h3>
                <p>{caso.nome ? `${caso.nome}, ` : ''}{telefoneLegivel(caso.telefone)}, espera há {espera(caso)}</p>
                {caso.storeLabel && <p className="font-semibold">{caso.storeLabel}</p>}
                {caso.pedido && <p>Pedido {caso.pedido.numero}, {caso.pedido.canal}, {caso.pedido.statusTexto.toLowerCase()}, {fmtMoney(caso.pedido.totalCents)}</p>}
                {caso.resumo && <p className="mt-2">{caso.resumo}</p>}
                {caso.ultimaDoCliente && <p className="mt-2 rounded bg-azulejo px-3 py-2">O cliente escreveu: “{caso.ultimaDoCliente}”</p>}
                <p className="mt-2 text-grafite-medio">{caso.motivoTexto}</p>
                <h4 className="mb-2 mt-4 font-semibold">Toque na resposta que o cliente vai receber</h4>
                <div className="space-y-2">
                  {caso.respostas.map(r => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => void mandar(caso, r)}
                      aria-disabled={travado || undefined}
                      className={`block w-full rounded border px-4 py-3 text-left transition-colors ${travado ? 'border-linha bg-linha-tabela text-grafite-medio' : 'border-campo bg-white hover:bg-azulejo'}`}
                    >
                      <span className="block font-bold">{travado ? 'Enviando a resposta' : r.rotulo}</span>
                      <span className="block">“{r.previa}”</span>
                      {r.efeito && <span className="block font-semibold">{r.efeito}</span>}
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Botao disabled={travado} onClick={() => void comMinhasPalavras(caso)}>Responder com minhas palavras</Botao>
                  <Botao variante="fantasma" disabled={travado} onClick={() => void resolver(caso, 'encerrar')}>Encerrar sem responder</Botao>
                </div>
              </article>
            )
          })}
        </Folha>
      )}
    </>
  )
}
