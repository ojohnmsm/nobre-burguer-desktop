import { useState, type ReactNode } from 'react'
import type { FalhaImpressao, LojaLigada, SaudeApp, WhatsappConnectionState } from '../electron-api'
import type { Order } from '../types'
import { orderLabel } from '../orderLabel'
import { faltaNoIfood, ifoodUrgente } from '../pedido'
import { paradoDesde, textoEspera } from '../quando'
import { Botao, Folha } from './pecas'

/**
 * O que está fazendo a loja perder venda agora, com o que fazer e onde. Vale em
 * todas as telas e só some quando o problema acaba (ou quando a pessoa diz que
 * resolveu fora do app). Duas faixas no máximo: com mais do que isso a segunda
 * junta o resto e abre a lista, senão os avisos empurram a fila para fora da tela.
 */

interface Problema { chave: string; texto: string; acoes?: ReactNode }

/**
 * O WhatsApp de uma loja e desde quando (ms) ele está nesse estado. `emUso`: já
 * vimos conversa dela, ou o número respondendo por ele mesmo.
 */
export type WhatsappDaLoja = WhatsappConnectionState & { desde: number; emUso: boolean }

/** Reconectar leva segundos; passou disto, o cliente está falando sozinho. */
const WHATSAPP_RECONECTANDO_MIN = 5
/** O servidor sem saber dizer costuma ser um soluço dele; passou disto, vale a loja testar. */
const WHATSAPP_SEM_RESPOSTA_MIN = 10

interface Props {
  agora: number
  lojas: LojaLigada[]
  saude: SaudeApp | null
  whatsapp: WhatsappDaLoja[]
  /** Fila à vista, para o pedido que o iFood está para cancelar. */
  pedidos: Order[]
  onVerPedido: (id: string) => void
  falhas: FalhaImpressao[]
  /** Reimprime o pedido; devolve a mensagem de erro, ou null se saiu. */
  onReimprimir: (orderId: string) => Promise<string | null>
  onDispensarFalha: (orderId: string) => void
  /** Abre Configurações já na seção que resolve o problema. */
  onAbrirConfiguracoes: (secao: 'lojas' | 'impressora') => void
  audioBloqueado: boolean
  onLiberarAudio: () => void
}

/** Sem borda verde nem contorno sobre o vermelho: o botão branco é a única coisa clara da faixa. */
const NA_FAIXA = '!border-white'

export function Faixa({ children, acoes, tom = 'vermelha' }: { children: ReactNode; acoes?: ReactNode; tom?: 'vermelha' | 'amarela' | 'branca' }) {
  const cor = tom === 'vermelha' ? 'bg-perigo text-white' : tom === 'amarela' ? 'bg-placa' : 'border-b border-linha'
  return (
    <div role={tom === 'vermelha' ? 'alert' : 'status'} className={`flex min-h-[3.25rem] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-1 text-base font-semibold ${cor} ${tom === 'vermelha' ? 'border-b border-white/40' : ''}`}>
      <span className="min-w-0 flex-1 basis-[20rem] leading-tight">{children}</span>
      {acoes && <span className="flex shrink-0 flex-wrap gap-2 text-grafite">{acoes}</span>}
    </div>
  )
}

function AcoesDaComanda({ falha, onReimprimir, onDispensar }: { falha: FalhaImpressao; onReimprimir: Props['onReimprimir']; onDispensar: () => void }) {
  const [enviando, setEnviando] = useState(false)
  return (
    <>
      <Botao
        className={NA_FAIXA}
        andamento={enviando ? 'Imprimindo' : null}
        onClick={() => { setEnviando(true); void onReimprimir(falha.orderId).finally(() => setEnviando(false)) }}
      >
        Imprimir de novo
      </Botao>
      <Botao className={NA_FAIXA} onClick={onDispensar}>Já resolvi</Botao>
    </>
  )
}

export function Avisos(props: Props) {
  const { agora, lojas, saude, whatsapp, pedidos, onVerPedido, falhas, onReimprimir, onDispensarFalha, onAbrirConfiguracoes, audioBloqueado, onLiberarAudio } = props
  const [relogioDispensadoMin, setRelogioDispensadoMin] = useState<number | null>(null)
  const [verTodos, setVerTodos] = useState(false)

  const varias = lojas.length > 1
  const conexoes = saude?.conexoes ?? []
  const problemas: Problema[] = []

  // ── O que tem minutos para resolver vem primeiro ──
  for (const order of pedidos.filter(o => ifoodUrgente(o, agora)).sort((a, b) => (faltaNoIfood(a, agora) ?? 0) - (faltaNoIfood(b, agora) ?? 0))) {
    problemas.push({
      chave: `ifood-cancela-${order.id}`,
      texto: `Pedido ${orderLabel(order)}: o iFood cancela em ${faltaNoIfood(order, agora)} min se ninguém confirmar`,
      acoes: <Botao className={NA_FAIXA} onClick={() => { setVerTodos(false); onVerPedido(order.id) }}>Ver pedido</Botao>,
    })
  }

  const semConexao = conexoes.filter(c => c.estado === 'sem_rede' || c.estado === 'erro_servidor')
  const todasFora = semConexao.length > 0 && semConexao.length === conexoes.length
  // Todas as lojas fora pelo mesmo motivo é um problema só: a internet daqui.
  for (const c of todasFora ? semConexao.slice(0, 1) : semConexao) {
    const desde = c.ultimoSucessoEm ? ` ${paradoDesde(c.ultimoSucessoEm)}` : ''
    const semRede = c.estado === 'sem_rede'
    problemas.push({
      chave: `conexao-${c.connectionId}`,
      texto: todasFora || !c.label
        ? semRede
          ? `Sem conexão${desde}. Pedido novo não chega neste aparelho: confira a internet.`
          : `O servidor não responde${desde}. Pedido novo não chega neste aparelho: acompanhe pelo painel no celular.`
        : `${c.label} está sem conexão${desde}. Pedido novo dela não chega neste aparelho.`,
    })
  }
  // A lista de lojas também sabe quem não respondeu; vale quando a saúde do
  // processo principal não veio ou ainda não percebeu.
  {
    const jaDitas = new Set(conexoes.filter(c => c.estado !== 'ok').map(c => c.connectionId))
    for (const l of lojas.filter(x => !x.online && !jaDitas.has(x.id))) {
      problemas.push({ chave: `loja-${l.id}`, texto: `${l.storeName ?? 'A loja'} está sem conexão. Pedido novo dela não chega neste aparelho.` })
    }
  }

  for (const c of conexoes.filter(x => x.estado === 'nao_autorizado')) {
    problemas.push({
      chave: `desligado-${c.connectionId}`,
      texto: `Este aparelho foi desligado da loja ${c.label || ''} no painel e não recebe mais pedido dela.`.replace('  ', ' '),
      acoes: <Botao className={NA_FAIXA} onClick={() => { setVerTodos(false); onAbrirConfiguracoes('lojas') }}>Ligar de novo</Botao>,
    })
  }

  // O aparelho deixou de buscar no iFood: a loja sai do ar lá em silêncio.
  for (const l of lojas.filter(x => x.online && x.ifoodConectado && x.ifoodPollingParadoSegundos != null && x.ifoodPollingParadoSegundos > 180)) {
    problemas.push({
      chave: `ifood-${l.id}`,
      texto: `O iFood${varias ? ` da ${l.storeName ?? 'loja'}` : ''} não manda pedido para cá ${paradoDesde(agora - (l.ifoodPollingParadoSegundos ?? 0) * 1000, agora)}. Confirme pelo aplicativo do iFood e reconecte no painel, em Integrações.`,
    })
  }

  for (const falha of falhas) {
    problemas.push({
      chave: `comanda-${falha.orderId}`,
      texto: `A comanda do pedido ${falha.rotulo} não saiu: ${falha.motivo}`,
      acoes: <AcoesDaComanda falha={falha} onReimprimir={onReimprimir} onDispensar={() => onDispensarFalha(falha.orderId)} />,
    })
  }

  // Sem loja ligada ainda não há comanda para sair: o aviso só confundiria a primeira tela.
  if (saude?.autoPrintSemImpressora === true && conexoes.length > 0) {
    problemas.push({
      chave: 'sem-impressora',
      texto: 'Nenhuma impressora escolhida: as comandas não estão saindo.',
      acoes: <Botao className={NA_FAIXA} onClick={() => { setVerTodos(false); onAbrirConfiguracoes('impressora') }}>Escolher impressora</Botao>,
    })
  }

  if (audioBloqueado) {
    problemas.push({
      chave: 'som',
      texto: 'O som está bloqueado neste aparelho: pedido novo não vai tocar.',
      acoes: <Botao className={NA_FAIXA} onClick={onLiberarAudio}>Ligar o som</Botao>,
    })
  }

  const haMin = (w: WhatsappDaLoja) => Math.floor((agora - w.desde) / 60_000)
  const daLoja = (w: WhatsappDaLoja) => (w.storeLabel ? ` da ${w.storeLabel}` : '')
  for (const w of whatsapp) {
    if (w.state === 'close') {
      problemas.push({
        chave: `whatsapp-${w.connectionId}`,
        texto: `O WhatsApp${daLoja(w) || ' da loja'} caiu e o cliente não recebe resposta. Reconecte no painel, em Integrações.`,
      })
    } else if (w.state === 'connecting' && haMin(w) >= WHATSAPP_RECONECTANDO_MIN) {
      problemas.push({
        chave: `whatsapp-${w.connectionId}`,
        texto: `O WhatsApp${daLoja(w)} está tentando reconectar há ${textoEspera(haMin(w))}. Os clientes podem estar sem resposta.`,
      })
    }
  }
  // Servidor antigo responde "erro" também para a loja que nunca ligou o WhatsApp;
  // o novo tira essa loja da resposta (e é ele que manda `cardapioLigado`).
  const temWhatsapp = (w: WhatsappDaLoja) => w.emUso || lojas.some(l => l.id === w.connectionId && l.cardapioLigado !== null)
  const whatsappSemSaber = whatsapp.filter(w => w.state === 'erro' && haMin(w) >= WHATSAPP_SEM_RESPOSTA_MIN && temWhatsapp(w))

  const diferenca = saude?.diferencaRelogioMs ?? 0
  const relogioMin = Math.round(Math.abs(diferenca) / 60000)
  const relogioErrado = Math.abs(diferenca) > 2 * 60000 && relogioMin !== relogioDispensadoMin

  const visiveis = problemas.length > 2 ? problemas.slice(0, 1) : problemas
  const resto = problemas.slice(visiveis.length)

  return (
    <>
      {visiveis.map(p => <Faixa key={p.chave} acoes={p.acoes}>{p.texto}</Faixa>)}
      {resto.length > 0 && (
        <Faixa acoes={<Botao className={NA_FAIXA} aria-haspopup="dialog" onClick={() => setVerTodos(true)}>Ver o que fazer</Botao>}>
          Mais {resto.length} problemas fazem a loja perder pedido
        </Faixa>
      )}
      {whatsappSemSaber.map(w => (
        <Faixa key={w.connectionId} tom="branca">Não dá para saber se o WhatsApp{daLoja(w)} está respondendo. Mande um oi de outro celular para testar.</Faixa>
      ))}
      {relogioErrado && (
        <Faixa tom="branca" acoes={<Botao onClick={() => setRelogioDispensadoMin(relogioMin)}>Entendi</Botao>}>
          O relógio deste aparelho está {relogioMin} min errado. Os tempos desta tela já usam a hora certa.
        </Faixa>
      )}
      {verTodos && problemas.length > 0 && (
        <Folha titulo="O que está parado" onFechar={() => setVerTodos(false)}>
          <ul>
            {problemas.map(p => (
              <li key={p.chave} className="border-b border-linha py-4 first:pt-0">
                <p className="font-semibold">{p.texto}</p>
                {p.acoes && <div className="mt-3 flex flex-wrap gap-2 [&>button]:!border-campo">{p.acoes}</div>}
              </li>
            ))}
          </ul>
        </Folha>
      )}
    </>
  )
}
