import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { StorePauseState } from '../electron-api'
import { acabaQuando, ateQuando } from '../cardapio'
import { useConfirmar } from './Confirmar'
import { Botao, Folha } from './pecas'

/**
 * Pausar/retomar a loja pelo app da cozinha — cardápio próprio, iFood e 99Food.
 * Cada bloco diz o nome do canal no próprio botão ou logo acima dele: ninguém
 * pode parar o iFood achando que mexeu no cardápio próprio.
 *
 * Só a ação por tempo indeterminado (fechar o cardápio próprio) pede
 * confirmação. Pausa temporária de marketplace e "Retomar" agem direto e
 * avisam o fato: um toque a mais, no meio do rush, custa mais que desfazer.
 * O estado do iFood e da 99Food custa chamadas às APIs deles, então só é
 * consultado aqui, ao abrir o painel e depois de cada ação — nunca no polling
 * de 10s dos pedidos.
 */

const OPCOES_PAUSA = [15, 30, 60, 120]
/** As mesmas do painel web. */
const OPCOES_PAUSA_CARDAPIO = [15, 30, 60] as const
/** A 99Food aceita uma mudança por minuto; a que ficou na fila já saiu depois disto. */
const RELER_99FOOD_MS = 65_000

/** Mesmas 4 opções da tela de Integrações: 1=10min, 2=20min, 3=30min, 4=até o fim do dia. */
const OPCOES_PAUSA_99FOOD: { value: 1 | 2 | 3 | 4; label: string }[] = [
  { value: 1, label: '10 min' },
  { value: 2, label: '20 min' },
  { value: 3, label: '30 min' },
  { value: 4, label: 'Resto do dia' },
]

interface Loja {
  id: string
  storeName: string | null
}

type Notify = (m: string, tipo?: 'info' | 'erro') => void
type Alvo = 'loja' | 'ifood' | '99food'

const horaCurta = (iso: string) => ateQuando(iso, Date.now())

function rotuloDuracao(min: number): string {
  if (min < 60) return `${min} minutos`
  const h = min / 60
  return `${h} ${h === 1 ? 'hora' : 'horas'}`
}

function BlocoLoja({ loja, unica, notify, aoMudar, aoMudarCardapio }: {
  loja: Loja
  unica: boolean
  notify: Notify
  /** Diz ao painel se algo desta loja está pausado/fechado (null = sem dado). */
  aoMudar: (lojaId: string, algoPausado: boolean | null) => void
  aoMudarCardapio?: () => void
}) {
  const confirmar = useConfirmar()
  const [estado, setEstado] = useState<StorePauseState | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [falhou, setFalhou] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  /** O que o servidor respondeu quando a mudança não valeu na hora. Fica na linha do canal, com a frase dele. */
  const [recado, setRecado] = useState<{ alvo: Alvo; texto: string } | null>(null)
  const aberta = useRef(true)
  const releitura = useRef(0)
  useEffect(() => {
    aberta.current = true
    return () => { aberta.current = false; window.clearTimeout(releitura.current) }
  }, [])

  const carregar = useCallback(async () => {
    setFalhou(false)
    try {
      const res = await window.api.getStorePauseState(loja.id)
      if (!res || res.ok === false) {
        setEstado(null)
        setFalhou(true)
        aoMudar(loja.id, null)
      } else {
        setEstado(res)
        aoMudar(
          loja.id,
          res.loja?.overrideAtivo === false || res.ifood?.pausada === true || res.food99?.pausada === true,
        )
      }
    } catch {
      setEstado(null)
      setFalhou(true)
      aoMudar(loja.id, null)
    } finally {
      setCarregando(false)
    }
  }, [loja.id, aoMudar])

  useEffect(() => { void Promise.resolve().then(carregar) }, [carregar])

  const nome = loja.storeName || 'Loja'

  async function agir(
    body: Parameters<typeof window.api.setStorePause>[0],
    aviso: string,
  ) {
    const naoDeu = (texto: string) => {
      // Folha já fechada: o recado não tem linha onde ficar.
      if (!aberta.current) { notify(texto, 'erro'); return }
      setRecado({ alvo: body.alvo, texto })
      if (body.alvo === '99food') releitura.current = window.setTimeout(() => { setRecado(null); void carregar() }, RELER_99FOOD_MS)
    }
    setOcupado(true)
    setRecado(null)
    window.clearTimeout(releitura.current)
    try {
      const res = await window.api.setStorePause(body, loja.id)
      if (!res.ok) { naoDeu(res.error || 'Não deu para concluir: o servidor não confirmou a mudança. Tente de novo.'); return }
      notify(aviso)
      if (body.alvo === 'loja') aoMudarCardapio?.()
      await carregar()
    } catch {
      naoDeu('Não deu para concluir: o servidor não respondeu. Tente de novo.')
    } finally {
      setOcupado(false)
    }
  }

  async function fecharCardapioProprio() {
    const ok = await confirmar({
      titulo: `Fechar o cardápio próprio de ${nome}?`,
      descricao: 'Fica fechado até você reabrir, mesmo dentro do horário. Pedidos do site e do WhatsApp deixam de entrar. O iFood e a 99Food continuam como estão.',
      confirmarRotulo: 'Fechar cardápio',
      cancelarRotulo: 'Manter aberto',
      perigo: true,
    })
    if (ok) await agir({ alvo: 'loja', acao: 'pausar' }, 'Cardápio próprio fechado. Para reabrir, use o mesmo botão da barra.')
  }

  const lojaInfo = estado?.loja
  const overrideAtivo = lojaInfo?.overrideAtivo ?? true
  const dentroDoHorario = lojaInfo?.dentroDoHorario ?? true
  const lojaAberta = lojaInfo?.aberta ?? true // efetivo: chave geral E horário
  const pausadaAte = lojaInfo?.pausadaAte
  const abreDepois = lojaInfo?.abreDepoisDaPausa
  // O servidor desliga `overrideAtivo` nas duas pausas; a que tem hora volta sozinha,
  // a não ser que acabe com a loja fora do horário: aí vale quando ela abre.
  const lojaTexto = !overrideAtivo
    ? !pausadaAte ? 'Fechado até você reabrir'
      : abreDepois ? `A pausa acaba ${acabaQuando(pausadaAte, Date.now())}. Abre ${abreDepois}.`
      : `Pausado até ${horaCurta(pausadaAte)}. Volta sozinho.`
    : !dentroDoHorario ? 'Fechado pelo horário. Abre sozinho na hora configurada.'
    : lojaAberta ? 'Aberto' : 'Fechado'
  const ifood = estado?.ifood
  const food99 = estado?.food99

  const pausas = 'grid grid-cols-2 gap-2 min-[420px]:grid-cols-4'
  const recadoDe = (alvo: Alvo) => recado?.alvo === alvo ? recado.texto : null

  return (
    <section className="border-b border-linha pb-5 pt-5 first:pt-0">
      {!unica && <h3 className="mb-1 font-display text-numero font-extrabold">{nome}</h3>}

      {carregando ? (
        <p>Consultando a loja, o iFood e a 99Food.</p>
      ) : falhou ? (
        <>
          <p className="mb-3 font-semibold text-perigo">Não deu para consultar a loja: o servidor não respondeu.</p>
          <Botao onClick={() => { setCarregando(true); void carregar() }}>Tentar de novo</Botao>
        </>
      ) : (
        <div className="divide-y divide-linha">
          {/* "Aberto" só vale com a chave geral ligada E dentro do horário; o
              texto diz qual dos dois está fechando. */}
          <Canal nome="Cardápio próprio e WhatsApp" situacao={lojaTexto} parado={!overrideAtivo} recado={recadoDe('loja')}>
            {lojaAberta && lojaInfo?.aceitaPausaComHora && (
              <>
                <p className="mb-2">Pausar o cardápio por</p>
                <div className="mb-2 grid grid-cols-3 gap-2">
                  {OPCOES_PAUSA_CARDAPIO.map(min => (
                    <Botao
                      key={min}
                      disabled={ocupado}
                      aria-label={`Pausar o cardápio por ${rotuloDuracao(min)}`}
                      onClick={() => {
                        const ate = new Date(Date.now() + min * 60_000).toISOString()
                        void agir({ alvo: 'loja', acao: 'pausar', minutos: min }, `Cardápio próprio pausado até ${horaCurta(ate)}`)
                      }}
                    >
                      {min < 60 ? `${min} min` : rotuloDuracao(min)}
                    </Botao>
                  ))}
                </div>
              </>
            )}
            {overrideAtivo
              ? <Botao disabled={ocupado} aria-label="Fechar cardápio próprio" onClick={() => void fecharCardapioProprio()}>Fechar até eu reabrir</Botao>
              : <Botao variante="primario" disabled={ocupado} aria-label="Reabrir cardápio próprio" onClick={() => void agir({ alvo: 'loja', acao: 'retomar' }, 'Cardápio próprio reaberto. Volta a seguir o horário.')}>{pausadaAte ? 'Reabrir agora' : 'Reabrir'}</Botao>}
            <p className="mt-2 text-grafite-medio">Não mexe no iFood nem na 99Food.</p>
          </Canal>

          {!ifood?.conectada ? <Canal nome="iFood" situacao="Não conectado nesta loja" /> : ifood.pausada ? (
            <Canal nome="iFood" situacao={`Pausado${ifood.pausadaAte ? ` até ${horaCurta(ifood.pausadaAte)}` : ''}`} parado recado={recadoDe('ifood')}>
              <Botao variante="primario" disabled={ocupado} aria-label="Retomar iFood" onClick={() => void agir({ alvo: 'ifood', acao: 'retomar' }, 'O iFood voltou a receber pedidos')}>Voltar a receber do iFood</Botao>
            </Canal>
          ) : (
            <Canal
              nome="iFood"
              situacao={ifood.recebendo === false ? `Fechado${ifood.motivo ? `, ${ifood.motivo.toLowerCase()}` : ''}` : ifood.recebendo ? 'Recebendo pedidos' : 'Conectado'}
              parado={ifood.recebendo === false}
              recado={recadoDe('ifood')}
            >
              <p className="mb-2">Pausar o iFood por</p>
              <div className={pausas}>
                {OPCOES_PAUSA.map(min => (
                  <Botao
                    key={min}
                    disabled={ocupado}
                    aria-label={`Pausar o iFood por ${rotuloDuracao(min)}`}
                    onClick={() => {
                      const ate = new Date(Date.now() + min * 60_000).toISOString()
                      void agir({ alvo: 'ifood', acao: 'pausar', minutos: min }, `iFood pausado até ${horaCurta(ate)}`)
                    }}
                  >
                    {min < 60 ? `${min} min` : rotuloDuracao(min)}
                  </Botao>
                ))}
              </div>
            </Canal>
          )}

          {!food99?.conectada ? <Canal nome="99Food" situacao="Não conectada nesta loja" /> : food99.pausada ? (
            <Canal nome="99Food" situacao={food99.subStatus === 3 ? 'Fechada à mão' : 'Pausada'} parado recado={recadoDe('99food')}>
              <Botao variante="primario" disabled={ocupado} aria-label="Retomar a 99Food" onClick={() => void agir({ alvo: '99food', acao: 'retomar' }, 'A 99Food voltou a receber pedidos')}>Voltar a receber da 99Food</Botao>
            </Canal>
          ) : (
            <Canal nome="99Food" situacao="Recebendo pedidos" recado={recadoDe('99food')}>
              <p className="mb-2">Pausar a 99Food por</p>
              <div className={pausas}>
                {OPCOES_PAUSA_99FOOD.map(opcao => (
                  <Botao
                    key={opcao.value}
                    className="!px-2"
                    disabled={ocupado}
                    aria-label={`Pausar a 99Food: ${opcao.label.toLowerCase()}`}
                    onClick={() => void agir({ alvo: '99food', acao: 'pausar', pauseTime: opcao.value }, opcao.value === 4 ? '99Food pausada até o fim do dia' : `99Food pausada por ${opcao.label}`)}
                  >
                    {opcao.label}
                  </Botao>
                ))}
              </div>
            </Canal>
          )}
        </div>
      )}
    </section>
  )
}

/** Um canal de venda: como está agora e o que dá para fazer com ele. */
function Canal({ nome, situacao, parado = false, recado, children }: { nome: string; situacao: string; parado?: boolean; recado?: string | null; children?: ReactNode }) {
  return (
    <div className="py-4 first:pt-1 last:pb-0">
      <h4 className="text-secao font-bold">{nome}</h4>
      <p className={parado ? 'font-semibold text-perigo' : ''}>{situacao}</p>
      {recado && <p role="alert" className="mt-2 rounded bg-placa px-3 py-2 font-semibold">{recado}</p>}
      {children && <div className="mt-3">{children}</div>}
    </div>
  )
}

export function StorePausePanel({ stores, onClose, notify, aoMudarEstado, aoMudarCardapio, onAbrirEsgotar }: {
  stores: Loja[]
  onClose: () => void
  notify: (message: string, tipo?: 'info' | 'erro') => void
  /** Leva para a aba Esgotar: quem abre "pausar" por falta de um item quer esgotar só ele. */
  onAbrirEsgotar?: () => void
  /** O cardápio próprio foi pausado ou reaberto por aqui: a barra precisa saber já. */
  aoMudarCardapio?: () => void
  /** Chamado quando muda se há algo pausado/fechado em qualquer loja (cardápio próprio, iFood ou 99Food). */
  aoMudarEstado?: (algoPausado: boolean) => void
}) {
  const porLoja = useRef<Record<string, boolean | null>>({})
  const aoMudarRef = useRef(aoMudarEstado)
  useEffect(() => { aoMudarRef.current = aoMudarEstado })

  const registrar = useCallback((lojaId: string, algoPausado: boolean | null) => {
    porLoja.current[lojaId] = algoPausado
    aoMudarRef.current?.(Object.values(porLoja.current).some(v => v === true))
  }, [])

  return (
    <Folha titulo="Pausar loja" onFechar={onClose}>
      {stores.length === 0 && <p>Nenhuma loja ligada neste aparelho.</p>}
      {/* Quem abre "pausar" por falta de um item quer esgotar só ele. */}
      {onAbrirEsgotar && stores.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded bg-azulejo px-4 py-3">
          <p className="min-w-0 flex-1 basis-56">Acabou só um item? Esgote ele e a loja continua vendendo.</p>
          <Botao onClick={onAbrirEsgotar}>Esgotar um item</Botao>
        </div>
      )}
      {stores.map(loja => (
        <BlocoLoja key={loja.id} loja={loja} unica={stores.length === 1} notify={notify} aoMudar={registrar} aoMudarCardapio={aoMudarCardapio} />
      ))}
    </Folha>
  )
}
