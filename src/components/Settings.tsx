import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { version } from '../../package.json'
import type { DesktopConfig, DesktopConfigInput, PrinterInfo } from '../electron-api'
import { playMessageAlert, playOrderAlert } from '../notification-sound'
import { useConfirmar } from './Confirmar'
import { SaudeDoBalcaoAndroid } from './SaudeDoBalcaoAndroid'
import { COMO_PEGAR_O_CODIGO } from '../pareamento'
import { Botao, Campo, Entrada, Interruptor, Selecao, TopoDaTela } from './pecas'

interface Props {
  /** Chamado quando as lojas ligadas mudam (parear, remover). Mudar uma opção não chama. */
  onSaved: () => void
}

const EMPTY_CONFIG: DesktopConfig = {
  connections: [],
  apiBaseUrl: '',
  desktopApiKeyConfigured: false,
  printerName: '',
  printerWidth: '58',
  autoPrint: 'true',
  autoPrintChannels: 'all',
  printCopies: '1',
  scannerReady: 'false',
  autoStart: 'true',
}

/** Pedido de mentira só para conferir a saída da impressora. */
const PEDIDO_TESTE = {
  // O scanner reconhece PEDIDOTESTE como diagnóstico, sem chamar a API nem
  // alterar pedido real.
  id: 'TESTE',
  channel: 'web',
  order_number: 1,
  stores: { store_number: 1 },
  created_at: new Date().toISOString(),
  customer_name: 'Cliente Teste',
  customer_phone: '(11) 99999-9999',
  fulfillment_type: 'delivery',
  address: 'Rua de Teste', address_number: '123', address_complement: 'ap. 1',
  neighborhood: 'Centro', city: 'Cidade', state: 'SP',
  subtotal_cents: 3500, delivery_fee_cents: 500, total_cents: 4000,
  payment_method: 'pix', change_for_cents: null, notes: 'Teste de impressão',
  order_items: [
    { id: '1', product_name: 'X-Salada', quantity: 1, subtotal_cents: 2500, notes: 'sem cebola', addon_selections: [{ groupName: 'Extras', selectedOptions: [{ name: 'Bacon', price_cents: 500 }] }] },
    { id: '2', product_name: 'Refrigerante', quantity: 1, subtotal_cents: 1000, notes: null, addon_selections: [] },
  ],
}

type MotivoSemImpressoras = 'permissao' | 'bluetooth' | 'outro'

/** O agente do Android rejeita com `SEM_PERMISSAO` ou `BLUETOOTH_DESLIGADO` na mensagem ou no código. */
function motivoDaFalha(erro: unknown): MotivoSemImpressoras {
  const e = erro as { message?: unknown; code?: unknown } | null
  const texto = `${String(e?.message ?? erro ?? '')} ${String(e?.code ?? '')}`.toUpperCase()
  if (texto.includes('SEM_PERMISSAO')) return 'permissao'
  if (texto.includes('BLUETOOTH_DESLIGADO')) return 'bluetooth'
  return 'outro'
}

function abrirAjustesDoApp() {
  const ponte = (window as unknown as { cardapiaAndroid?: { abrirAjustesDoApp?: () => void } }).cardapiaAndroid
  ponte?.abrirAjustesDoApp?.()
}

/** O navegador só toca áudio depois de um toque; esta checagem diz se o contexto de áudio destravou. */
async function audioDestravado(): Promise<boolean> {
  try {
    const Classe = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Classe) return false
    const ctx = new Classe()
    if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined)
    const ok = ctx.state === 'running'
    void ctx.close().catch(() => undefined)
    return ok
  } catch {
    return false
  }
}

/** A resposta aparece na seção em que a pessoa tocou, não no fim da página. */
type Onde = 'topo' | 'lojas' | 'impressora' | 'som'
interface Recado { onde: Onde; texto: string; erro: boolean }

/** Título à esquerda, conteúdo à direita; em pé, um em cima do outro. */
function Secao({ id, titulo, recado, children }: { id?: string; titulo: string; recado?: Recado | null; children: ReactNode }) {
  return (
    <section id={id} className="grid scroll-mt-2 gap-x-8 gap-y-3 border-t-2 border-grafite py-6 min-[900px]:grid-cols-[13rem_1fr]">
      <h2 className="text-secao font-bold">{titulo}</h2>
      <div className="min-w-0 space-y-5">
        {children}
        {recado && <p role={recado.erro ? 'alert' : 'status'} className={`font-semibold ${recado.erro ? 'text-perigo' : ''}`}>{recado.texto}</p>}
      </div>
    </section>
  )
}

export function Settings({ onSaved }: Props) {
  const confirmar = useConfirmar()
  const [config, setConfig] = useState<DesktopConfig>(EMPTY_CONFIG)
  const [desktopApiKey, setDesktopApiKey] = useState('')
  const [printers, setPrinters] = useState<PrinterInfo[]>([])
  const [impressorasCarregadas, setImpressorasCarregadas] = useState(false)
  const [motivoSemImpressoras, setMotivoSemImpressoras] = useState<MotivoSemImpressoras | null>(null)
  const [salvo, setSalvo] = useState(false)
  const [recado, setRecado] = useState<Recado | null>(null)
  const [showToken, setShowToken] = useState(false)
  const [novaUrl, setNovaUrl] = useState('')
  const [mostrarAvancado, setMostrarAvancado] = useState(false)
  const [codigo, setCodigo] = useState('')
  const [pareando, setPareando] = useState(false)
  // O campo do código LONGO some por padrão. Ele existe para quem já tinha o
  // token antigo anotado; o caminho normal agora é o de 8 caracteres.
  const [mostrarCodigoLongo, setMostrarCodigoLongo] = useState(false)
  // Com a loja já ligada, ligar outra é raro: o campo só aparece quando pedido.
  const [ligandoOutra, setLigandoOutra] = useState(false)
  const temporizadorSalvo = useRef<number | null>(null)
  const falhou = (onde: Onde, texto: string) => setRecado({ onde, texto, erro: true })
  const avisar = (onde: Onde, texto: string) => setRecado({ onde, texto, erro: false })
  const recadoDe = (onde: Onde) => (recado?.onde === onde ? recado : null)

  // O app Android reaproveita esta tela; lá não existe "iniciar com o Windows"
  // e a impressora vem da lista de aparelhos Bluetooth pareados.
  const naoEhDesktop = window.api.plataforma === 'android'
  const aparelho = naoEhDesktop ? 'este tablet' : 'este computador'

  useEffect(() => {
    window.api.getConfig().then(setConfig).catch(() => falhou('topo', 'Não deu para ler as configurações: o aplicativo não respondeu. Feche e abra de novo.'))
    carregarImpressoras()
    return () => { if (temporizadorSalvo.current) window.clearTimeout(temporizadorSalvo.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function carregarImpressoras() {
    window.api.getPrinters()
      .then(lista => { setPrinters(lista); setMotivoSemImpressoras(null) })
      .catch(erro => { setPrinters([]); setMotivoSemImpressoras(motivoDaFalha(erro)) })
      .finally(() => setImpressorasCarregadas(true))
  }

  function update<K extends keyof DesktopConfig>(key: K, value: DesktopConfig[K]) {
    setConfig(current => ({ ...current, [key]: value }))
  }

  async function recarregar() {
    const atual = await window.api.getConfig()
    setConfig(atual)
  }

  /**
   * Grava SÓ o campo que mudou. Mandar a tela inteira regravava `autoPrint` com
   * o valor que esta tela leu ao abrir, desfazendo o que a barra de cima tinha
   * trocado nesse meio-tempo. Depois de gravar, relê a configuração do app.
   */
  async function salvarCampo(parcial: DesktopConfigInput) {
    setRecado(null)
    try {
      await window.api.saveConfig(parcial)
      await recarregar()
      setSalvo(true)
      if (temporizadorSalvo.current) window.clearTimeout(temporizadorSalvo.current)
      temporizadorSalvo.current = window.setTimeout(() => setSalvo(false), 2000)
    } catch (falha) {
      falhou('topo', `Não deu para salvar: ${falha instanceof Error ? falha.message : 'o aplicativo não respondeu'}`)
      try { await recarregar() } catch { /* mantém a tela como está */ }
    }
  }

  function mudarCampo<K extends keyof DesktopConfigInput & keyof DesktopConfig>(key: K, value: string) {
    update(key, value as DesktopConfig[K])
    void salvarCampo({ [key]: value } as DesktopConfigInput)
  }

  async function adicionarLoja() {
    setRecado(null)
    const resultado = await window.api.addConnection(novaUrl, desktopApiKey)
    if (resultado.erro) { falhou('lojas', resultado.erro); return }

    setNovaUrl('')
    setDesktopApiKey('')
    setLigandoOutra(false)
    await recarregar()
    // Avisa a tela principal: ela precisa buscar os pedidos da loja nova e
    // perguntar o nome dela ao servidor.
    onSaved()
  }

  /** Caminho normal: 8 caracteres digitados aqui viram o token no cofre. */
  async function parearAparelho() {
    setRecado(null)
    setPareando(true)
    try {
      const resultado = await window.api.pairDevice(novaUrl, codigo)
      if (resultado.erro) { falhou('lojas', resultado.erro); return }

      setNovaUrl('')
      setCodigo('')
      setLigandoOutra(false)
      await recarregar()
      onSaved()
    } finally {
      setPareando(false)
    }
  }

  async function removerLoja(id: string, nome: string) {
    const certeza = await confirmar({
      titulo: `Desligar ${nome || 'esta loja'} deste aparelho?`,
      descricao: `Os pedidos dela param de aparecer ${naoEhDesktop ? 'neste tablet' : 'neste computador'}. Para voltar, será preciso um código novo do painel.`,
      confirmarRotulo: 'Desligar loja',
      cancelarRotulo: 'Manter loja',
      perigo: true,
    })
    if (!certeza) return

    await window.api.removeConnection(id)
    await recarregar()
    onSaved()
  }

  async function testarImpressao() {
    setRecado(null)
    // A impressora e a largura já foram gravadas quando a pessoa as escolheu.
    try {
      const resultado = await window.api.printOrder(PEDIDO_TESTE as never, config.scannerReady === 'true')
      if (resultado.ok) avisar('impressora', 'Teste enviado. Confira se o papel saiu.')
      else falhou('impressora', `Não deu para imprimir o teste: ${resultado.error || 'a impressora não confirmou'}`)
    } catch {
      falhou('impressora', 'Não deu para imprimir o teste: o aplicativo não respondeu.')
    }
  }

  async function testarSom(tocar: () => void) {
    setRecado(null)
    const destravado = await audioDestravado()
    tocar()
    if (destravado) avisar('som', 'Som tocando. Se você não ouviu, aumente o volume do aparelho.')
    else falhou('som', `O som está bloqueado ${naoEhDesktop ? 'neste tablet' : 'neste computador'}. Toque em qualquer parte da tela e teste de novo. Se continuar mudo, confira o volume e o modo silencioso.`)
  }

  const interruptor = (key: 'autoPrint' | 'scannerReady' | 'autoStart', titulo: string, ajuda: string) => (
    <Interruptor titulo={titulo} ajuda={ajuda} ligado={config[key] === 'true'} onMudar={v => mudarCampo(key, v ? 'true' : 'false')} />
  )

  const comQr = config.scannerReady === 'true'

  return (
    <div className="mx-auto max-w-[64rem] px-4 py-4 text-base">
      <TopoDaTela titulo="Configurações" acoes={<span role="status" aria-live="polite" className="font-bold text-verde">{salvo ? 'Salvo' : ''}</span>}>
        Valem só para {aparelho} e mudam na hora, sem botão de salvar.
      </TopoDaTela>
      {recadoDe('topo') && <p role="alert" className="mb-4 font-semibold text-perigo">{recado?.texto}</p>}

      <Secao id="config-lojas" titulo={`Lojas ${naoEhDesktop ? 'neste tablet' : 'neste computador'}`} recado={recadoDe('lojas')}>
        {config.connections.length > 0 && (
          <ul className="border-t border-linha">
            {config.connections.map(conexao => (
              <li key={conexao.id} className="flex items-center justify-between gap-3 border-b border-linha py-2">
                <span className="min-w-0 break-words text-[1.125rem] font-bold">{conexao.label || 'Loja sem nome'}</span>
                <Botao aria-label={`Desligar ${conexao.label || 'loja'} deste aparelho`} onClick={() => void removerLoja(conexao.id, conexao.label)}>Desligar</Botao>
              </li>
            ))}
          </ul>
        )}

        {config.connections.length > 0 && !ligandoOutra ? <Botao onClick={() => setLigandoOutra(true)}>Ligar outra loja</Botao> : <>
        {/* 8 caracteres grandes: alguém lê do celular e digita aqui. O token
            real tem 47 e nunca passa por esta tela: vai do servidor ao cofre. */}
        <div>
          <Campo
            rotulo={config.connections.length === 0 ? 'Código para ligar a loja' : 'Código para ligar outra loja'}
            ajuda={COMO_PEGAR_O_CODIGO}
          >
            {ligacao => (
              <Entrada
                {...ligacao}
                inputMode="text"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder="XXXX-XXXX"
                value={codigo.length > 4 ? `${codigo.slice(0, 4)}-${codigo.slice(4)}` : codigo}
                onChange={event => setCodigo(event.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8))}
                onKeyDown={event => { if (event.key === 'Enter' && codigo.length === 8 && !pareando) void parearAparelho() }}
                className="!h-16 max-w-[20rem] font-display !text-titulo font-extrabold tracking-[0.08em]"
              />
            )}
          </Campo>
          <Botao
            variante="primario"
            grande
            className="mt-3 w-full max-w-[20rem]"
            andamento={pareando ? 'Ligando' : null}
            falta={codigo.length === 8 ? null : codigo.length === 0 ? 'Digite o código' : codigo.length === 7 ? 'Falta 1 caractere' : `Faltam ${8 - codigo.length} caracteres`}
            onClick={() => void parearAparelho()}
          >
            Ligar loja
          </Botao>
        </div>

        <div className="space-y-3">
          {/* O código já diz qual servidor procurar; só quem roda instalação própria precisa do endereço. */}
          <div className="-ml-4 flex flex-wrap">
            <Botao variante="fantasma" aria-expanded={mostrarAvancado} onClick={() => setMostrarAvancado(v => !v)}>{mostrarAvancado ? 'Esconder endereço do servidor' : 'Uso meu próprio servidor'}</Botao>
            <Botao variante="fantasma" aria-expanded={mostrarCodigoLongo} onClick={() => setMostrarCodigoLongo(v => !v)}>{mostrarCodigoLongo ? 'Esconder código longo' : 'Tenho um código longo'}</Botao>
          </div>
          {mostrarAvancado && (
            <Campo rotulo="Endereço do servidor">
              {ligacao => <Entrada {...ligacao} type="url" placeholder="https://www.cardapia.shop" value={novaUrl} onChange={event => setNovaUrl(event.target.value)} />}
            </Campo>
          )}
          {mostrarCodigoLongo && (
            <>
              <Campo rotulo="Código longo" ajuda="Começa com cpd_. É o código antigo, de antes do código de 8 caracteres.">
                {ligacao => <Entrada {...ligacao} type={showToken ? 'text' : 'password'} autoComplete="off" value={desktopApiKey} onChange={event => setDesktopApiKey(event.target.value)} />}
              </Campo>
              <div className="flex flex-wrap gap-2">
                <Botao falta={desktopApiKey.trim() ? null : 'Cole o código longo'} onClick={() => void adicionarLoja()}>Ligar com código longo</Botao>
                <Botao variante="fantasma" onClick={() => setShowToken(v => !v)}>{showToken ? 'Ocultar código' : 'Mostrar código'}</Botao>
              </div>
            </>
          )}
        </div>
        </>}
      </Secao>

      {naoEhDesktop && <SaudeDoBalcaoAndroid />}

      <Secao id="config-impressora" titulo="Impressora" recado={recadoDe('impressora')}>
        <div className="grid gap-4 min-[600px]:grid-cols-2">
          {printers.length > 0 ? (
            <Campo rotulo="Qual impressora" erro={impressorasCarregadas && !config.printerName ? 'Escolha uma: sem ela a comanda não sai.' : null}>
              {ligacao => (
                <Selecao {...ligacao} value={config.printerName} onChange={event => mudarCampo('printerName', event.target.value)}>
                  <option value="">Escolher impressora</option>
                  {printers.map(printer => <option key={printer.name} value={printer.name}>{printer.displayName || printer.name}</option>)}
                </Selecao>
              )}
            </Campo>
          ) : naoEhDesktop ? (
            // No tablet a impressora é a pareada por Bluetooth; digitar um nome
            // aqui não levaria a lugar nenhum.
            <div>
              <p className="mb-1 font-semibold">Qual impressora</p>
              <p className={motivoSemImpressoras ? 'font-semibold text-perigo' : ''}>
                {!impressorasCarregadas ? 'Procurando impressoras pareadas.'
                  : motivoSemImpressoras === 'permissao' ? 'O aplicativo não tem permissão de Bluetooth. Libere nos ajustes do aplicativo e volte aqui.'
                  : motivoSemImpressoras === 'bluetooth' ? 'O Bluetooth do tablet está desligado. Ligue e procure de novo.'
                  : motivoSemImpressoras === 'outro' ? 'Não deu para listar as impressoras: o Android não respondeu. Procure de novo.'
                  : 'Nenhuma impressora pareada. Ligue a impressora, pareie nas configurações de Bluetooth do Android e procure de novo.'}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {motivoSemImpressoras === 'permissao' && <Botao onClick={abrirAjustesDoApp}>Abrir ajustes do aplicativo</Botao>}
                <Botao aria-label="Atualizar lista de impressoras" onClick={() => { setImpressorasCarregadas(false); carregarImpressoras() }}>Procurar de novo</Botao>
              </div>
            </div>
          ) : (
            <Campo rotulo="Qual impressora" ajuda="Escreva o nome como aparece no Windows.">
              {ligacao => (
                <Entrada
                  {...ligacao}
                  placeholder="POS-58"
                  value={config.printerName}
                  onChange={event => update('printerName', event.target.value)}
                  onBlur={event => void salvarCampo({ printerName: event.target.value })}
                />
              )}
            </Campo>
          )}
          <Campo rotulo="Largura do papel">
            {ligacao => (
              <Selecao {...ligacao} value={config.printerWidth} onChange={event => mudarCampo('printerWidth', event.target.value)}>
                <option value="58">58 mm, a mais comum</option>
                <option value="80">80 mm</option>
              </Selecao>
            )}
          </Campo>
        </div>

        <div className="border-t border-linha">
          {interruptor('autoPrint', 'Imprimir sozinho', 'A comanda sai assim que o pedido novo chega.')}
          {interruptor('scannerReady', 'Marcar pronto pelo QR da comanda', naoEhDesktop
            ? 'Imprime o QR na comanda e lê o QR neste tablet.'
            : 'Imprime o QR na comanda e lê pelo leitor de código ligado neste computador.')}
        </div>

        {config.autoPrint === 'true' && (
          <div className="grid gap-4 min-[600px]:grid-cols-2">
            <Campo rotulo="Imprimir sozinho quais pedidos" ajuda="Se o aplicativo do iFood ou da 99Food já imprime a comanda dele, escolha só os da loja.">
              {ligacao => (
                <Selecao {...ligacao} value={config.autoPrintChannels} onChange={event => mudarCampo('autoPrintChannels', event.target.value)}>
                  <option value="all">Todos</option>
                  <option value="own">Só da loja: cardápio, WhatsApp e balcão</option>
                  <option value="ifood">Só do iFood e da 99Food</option>
                </Selecao>
              )}
            </Campo>
            <Campo rotulo="Vias por pedido" ajuda="Só na impressão automática. Imprimir pelo pedido aberto sai com uma via.">
              {ligacao => (
                <Selecao {...ligacao} value={config.printCopies} onChange={event => mudarCampo('printCopies', event.target.value)}>
                  <option value="1">1 via</option>
                  <option value="2">2 vias, cozinha e sacola</option>
                  <option value="3">3 vias</option>
                </Selecao>
              )}
            </Campo>
          </div>
        )}

        <div>
          <Botao falta={config.printerName ? null : 'Escolha a impressora para testar'} onClick={() => void testarImpressao()}>{comQr ? 'Testar impressão e QR' : 'Testar impressão'}</Botao>
          {comQr && <p className="mt-2 text-grafite-medio">Depois leia o QR da comanda de teste{naoEhDesktop ? '' : ' com o Cardápia aberto na frente'}. A tela confirma sem mexer em pedido nenhum.</p>}
        </div>
      </Secao>

      <Secao titulo="Som" recado={recadoDe('som')}>
        <p>O som é o que a loja escolheu no painel, em Pedidos, no botão &quot;Som&quot;, e vale para todos os aparelhos.</p>
        <div className="flex flex-wrap gap-2">
          <Botao onClick={() => void testarSom(playOrderAlert)}>Ouvir som de pedido</Botao>
          <Botao onClick={() => void testarSom(playMessageAlert)}>Ouvir som de mensagem</Botao>
        </div>
      </Secao>

      {!naoEhDesktop && (
        <Secao titulo="Computador">
          <div className="border-t border-linha">
            {interruptor('autoStart', 'Abrir com o Windows', 'O Cardápia abre sozinho quando o computador ligar.')}
          </div>
        </Secao>
      )}

      <Secao titulo="Aplicativo">
        {/* Vem do package.json na hora do build: é o número do instalador e o do Android. */}
        <p>Versão {version}</p>
      </Secao>
    </div>
  )
}
