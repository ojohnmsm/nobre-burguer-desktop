import { useEffect, useMemo, useRef, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import {
  fmtMoney,
  PAYMENT_METHODS_BALCAO,
  type CarrinhoComplemento,
  type CarrinhoItem,
  type CatalogoCategoria,
  type CatalogoProduto,
} from '../types'
import type { PedidoBalcaoInput } from '../electron-api'
import { useConfirmar } from './Confirmar'
import { AreaDeTexto, Botao, BotaoIcone, Campo, Entrada, Escolha, Folha, Selecao, TopoDaTela } from './pecas'

/** Linha do carrinho com observação própria (o tipo compartilhado ainda não tem `notes`). */
type ItemCarrinho = CarrinhoItem & { notes?: string | null }

interface Rascunho {
  carrinho: ItemCarrinho[]
  nome: string
  telefone: string
  fulfillmentType: 'pickup' | 'delivery'
  cep: string
  endereco: string
  numero: string
  complemento: string
  paymentMethod: string
  changeFor: string
  notes: string
}

// Rascunho por loja: sair da aba desmonta este componente, e perder o carrinho
// no meio de um pedido de balcão custa o pedido. sessionStorage some ao fechar o app.
const chaveRascunho = (connectionId: string) => `cardapia.rascunho.balcao.${connectionId}`

function lerRascunho(connectionId: string | undefined): Partial<Rascunho> {
  if (!connectionId) return {}
  try {
    const bruto = window.sessionStorage.getItem(chaveRascunho(connectionId))
    return bruto ? (JSON.parse(bruto) as Partial<Rascunho>) : {}
  } catch {
    return {}
  }
}

function gravarRascunho(connectionId: string | undefined, r: Rascunho | null) {
  if (!connectionId) return
  try {
    if (r) window.sessionStorage.setItem(chaveRascunho(connectionId), JSON.stringify(r))
    else window.sessionStorage.removeItem(chaveRascunho(connectionId))
  } catch {
    // armazenamento indisponível: o rascunho simplesmente não persiste
  }
}

interface Props {
  stores: { id: string; storeName: string | null }[]
  onPedidoCriado: (info: { orderId: string; totalCents: number }) => void
}

function novaChave(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/** Preço unitário estimado — soma "sum" dos complementos, que é a regra mais comum. O valor de verdade sempre vem do servidor ao fechar. */
function precoEstimado(produto: CatalogoProduto, variationId: string | null, complementos: CarrinhoComplemento[], categorias: CatalogoCategoria[]): number {
  const base = variationId
    ? produto.variacoes.find((v) => v.id === variationId)?.precoCents ?? produto.precoCents
    : produto.precoCents
  const grupos = produto.gruposComplemento
  const totalComplementos = complementos.reduce((soma, sel) => {
    const grupo = grupos.find((g) => g.id === sel.groupId)
    const opcoes = grupo?.options.filter((o) => sel.optionIds.includes(o.id)) ?? []
    return soma + opcoes.reduce((s, o) => s + o.precoCents, 0)
  }, 0)
  void categorias
  return base + totalComplementos
}

function EscolhaProdutoModal({
  produto,
  onAdicionar,
  onClose,
}: {
  produto: CatalogoProduto
  onAdicionar: (item: ItemCarrinho) => void
  onClose: () => void
}) {
  const [variationId, setVariationId] = useState<string | null>(produto.variacoes[0]?.id ?? null)
  const [selecoes, setSelecoes] = useState<Record<string, string[]>>({})
  const [quantidade, setQuantidade] = useState(1)
  const [observacao, setObservacao] = useState('')

  function alternarOpcao(groupId: string, optionId: string, max: number) {
    setSelecoes((prev) => {
      const atuais = prev[groupId] ?? []
      if (atuais.includes(optionId)) {
        return { ...prev, [groupId]: atuais.filter((id) => id !== optionId) }
      }
      const proximas = max === 1 ? [optionId] : [...atuais, optionId].slice(-max)
      return { ...prev, [groupId]: proximas }
    })
  }

  const gruposIncompletos = produto.gruposComplemento.filter(
    (g) => g.minSelections > 0 && (selecoes[g.id]?.length ?? 0) < g.minSelections
  )

  function confirmar() {
    if (gruposIncompletos.length > 0) return
    const addonSelections: CarrinhoComplemento[] = produto.gruposComplemento
      .filter((g) => (selecoes[g.id]?.length ?? 0) > 0)
      .map((g) => ({
        groupId: g.id,
        groupNome: g.nome,
        optionIds: selecoes[g.id] ?? [],
        opcoesNomes: g.options.filter((o) => selecoes[g.id]?.includes(o.id)).map((o) => o.nome),
      }))
    const variationNome = variationId ? produto.variacoes.find((v) => v.id === variationId)?.nome ?? null : null
    onAdicionar({
      chave: novaChave(),
      productId: produto.id,
      productNome: produto.nome,
      variationId,
      variationNome,
      quantity: quantidade,
      notes: observacao.trim() || null,
      addonSelections,
      precoUnitarioEstimadoCents: precoEstimado(produto, variationId, addonSelections, []),
    })
  }

  const total = precoEstimado(produto, variationId, produto.gruposComplemento.map((g) => ({
    groupId: g.id, groupNome: g.nome, optionIds: selecoes[g.id] ?? [], opcoesNomes: [],
  })), []) * quantidade

  return (
    <Folha
      titulo={produto.nome}
      onFechar={onClose}
      rodape={
        <>
          <Quantidade valor={quantidade} onMenos={() => setQuantidade((q) => Math.max(1, q - 1))} onMais={() => setQuantidade((q) => q + 1)} />
          <Botao variante="primario" grande className="flex-1" falta={gruposIncompletos.length > 0 ? `Falta escolher: ${gruposIncompletos[0].nome}` : null} onClick={confirmar}>
            Adicionar, {fmtMoney(total)}
          </Botao>
        </>
      }
    >
      {produto.variacoes.length > 0 && (
        <fieldset className="mb-6">
          <legend className="mb-1 text-secao font-bold">Tamanho</legend>
          {produto.variacoes.map((v) => (
            <LinhaDeEscolha key={v.id} tipo="radio" nome="variacao" marcado={variationId === v.id} onMudar={() => setVariationId(v.id)} rotulo={v.nome} preco={fmtMoney(v.precoCents)} />
          ))}
        </fieldset>
      )}

      {produto.gruposComplemento.map((grupo) => (
        <fieldset key={grupo.id} className="mb-6">
          <legend className="mb-1 text-secao font-bold">{grupo.nome}</legend>
          <p className="mb-1 text-grafite-medio">
            {grupo.minSelections > 0 ? (grupo.minSelections === 1 ? 'Escolha 1' : `Escolha pelo menos ${grupo.minSelections}`) : 'Opcional'}
            {grupo.maxSelections > 1 && grupo.maxSelections !== grupo.minSelections ? `, até ${grupo.maxSelections}` : ''}
          </p>
          {grupo.options.map((opcao) => (
            <LinhaDeEscolha
              key={opcao.id}
              tipo={grupo.maxSelections === 1 ? 'radio' : 'checkbox'}
              nome={grupo.id}
              marcado={(selecoes[grupo.id] ?? []).includes(opcao.id)}
              onMudar={() => alternarOpcao(grupo.id, opcao.id, grupo.maxSelections)}
              rotulo={opcao.nome}
              preco={opcao.precoCents > 0 ? `mais ${fmtMoney(opcao.precoCents)}` : 'sem custo'}
            />
          ))}
        </fieldset>
      ))}

      <Campo rotulo="Observação deste item">
        {(ligacao) => <Entrada {...ligacao} value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Por exemplo, sem cebola" maxLength={140} />}
      </Campo>
    </Folha>
  )
}

function LinhaDeEscolha({ tipo, nome, marcado, onMudar, rotulo, preco }: { tipo: 'radio' | 'checkbox'; nome: string; marcado: boolean; onMudar: () => void; rotulo: string; preco: string }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-linha py-2 hover:bg-azulejo">
      <input type={tipo} name={nome} checked={marcado} onChange={onMudar} className="h-5 w-5 shrink-0 accent-verde" />
      <span className={`min-w-0 flex-1 ${marcado ? 'font-semibold' : ''}`}>{rotulo}</span>
      <span className="shrink-0">{preco}</span>
    </label>
  )
}

function Quantidade({ valor, onMenos, onMais, de }: { valor: number; onMenos: () => void; onMais: () => void; de?: string }) {
  return (
    <div className="flex items-center rounded border border-campo">
      <BotaoIcone rotulo={de ? `Tirar um ${de}` : 'Menos um'} onClick={onMenos}><Minus size={20} aria-hidden /></BotaoIcone>
      <span className="w-8 text-center text-[1.125rem] font-bold" aria-live="polite">{valor}</span>
      <BotaoIcone rotulo={de ? `Mais um ${de}` : 'Mais um'} onClick={onMais}><Plus size={20} aria-hidden /></BotaoIcone>
    </div>
  )
}

export function NovoPedido({ stores, onPedidoCriado }: Props) {
  const confirmar = useConfirmar()
  const [connectionId, setConnectionId] = useState<string | undefined>(stores[0]?.id)
  // Lido uma vez, na montagem, para a loja que abre selecionada.
  const rascunhoInicial = useRef<Partial<Rascunho>>(lerRascunho(stores[0]?.id))
  const envioEmCurso = useRef(false)
  const [categorias, setCategorias] = useState<CatalogoCategoria[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erroCatalogo, setErroCatalogo] = useState('')
  const [busca, setBusca] = useState('')
  const [categoriaAtivaId, setCategoriaAtivaId] = useState<string | null>(null)

  const [carrinho, setCarrinho] = useState<ItemCarrinho[]>(() => rascunhoInicial.current.carrinho ?? [])
  const [produtoEscolhendo, setProdutoEscolhendo] = useState<CatalogoProduto | null>(null)

  const [nome, setNome] = useState(() => rascunhoInicial.current.nome ?? '')
  const [telefone, setTelefone] = useState(() => rascunhoInicial.current.telefone ?? '')
  const [fulfillmentType, setFulfillmentType] = useState<'pickup' | 'delivery'>(() => rascunhoInicial.current.fulfillmentType ?? 'pickup')
  const [cep, setCep] = useState(() => rascunhoInicial.current.cep ?? '')
  const [endereco, setEndereco] = useState(() => rascunhoInicial.current.endereco ?? '')
  const [numero, setNumero] = useState(() => rascunhoInicial.current.numero ?? '')
  const [complemento, setComplemento] = useState(() => rascunhoInicial.current.complemento ?? '')
  const [paymentMethod, setPaymentMethod] = useState(() => rascunhoInicial.current.paymentMethod ?? 'cash')
  const [changeFor, setChangeFor] = useState(() => rascunhoInicial.current.changeFor ?? '')
  const [notes, setNotes] = useState(() => rascunhoInicial.current.notes ?? '')
  const [enviando, setEnviando] = useState(false)
  const [erroEnvio, setErroEnvio] = useState('')

  useEffect(() => {
    if (!connectionId && stores.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza com a lista de lojas ao montar/mudar, não busca dado.
      setConnectionId(stores[0].id)
    }
  }, [stores, connectionId])

  // Guarda o rascunho a cada mudança; vazio, apaga a chave.
  useEffect(() => {
    const vazio = carrinho.length === 0 && !nome && !telefone && !cep && !endereco && !numero
      && !complemento && !changeFor && !notes
    gravarRascunho(connectionId, vazio ? null : {
      carrinho, nome, telefone, fulfillmentType, cep, endereco, numero, complemento, paymentMethod, changeFor, notes,
    })
  }, [connectionId, carrinho, nome, telefone, fulfillmentType, cep, endereco, numero, complemento, paymentMethod, changeFor, notes])

  async function trocarLoja(novaId: string) {
    if (novaId === connectionId) return
    if (carrinho.length > 0) {
      const ok = await confirmar({
        titulo: 'Trocar de loja e esvaziar o pedido?',
        descricao: 'Os itens escolhidos são do cardápio desta loja e não valem na outra.',
        confirmarRotulo: 'Trocar e esvaziar',
        cancelarRotulo: 'Manter loja',
        perigo: true,
      })
      if (!ok) return
      setCarrinho([])
      gravarRascunho(connectionId, null)
    }
    setConnectionId(novaId)
    setCategoriaAtivaId(null)
  }

  useEffect(() => {
    let ativo = true
    setCarregando(true)
    setErroCatalogo('')
    void Promise.resolve()
      .then(() => window.api.getCatalogo(connectionId))
      .then((res) => {
        if (!ativo) return
        if (res.ok) {
          setCategorias(res.categorias)
          setCategoriaAtivaId((atual) => atual ?? res.categorias[0]?.id ?? null)
        } else {
          setErroCatalogo(res.error)
        }
      })
      .finally(() => { if (ativo) setCarregando(false) })
    return () => { ativo = false }
  }, [connectionId])

  const buscaAtiva = busca.trim().length > 0
  const produtosDaBusca = useMemo(() => {
    if (!buscaAtiva) return []
    const termo = busca.trim().toLowerCase()
    return categorias.flatMap((c) => c.produtos.filter((p) => p.nome.toLowerCase().includes(termo)))
  }, [categorias, busca, buscaAtiva])

  const categoriaAtiva = categorias.find((c) => c.id === categoriaAtivaId) ?? null
  const produtosExibidos = buscaAtiva ? produtosDaBusca : categoriaAtiva?.produtos ?? []

  function adicionarSimples(produto: CatalogoProduto) {
    setCarrinho((prev) => {
      const existente = prev.find((i) => i.productId === produto.id && i.variationId === null && i.addonSelections.length === 0 && !i.notes)
      if (existente) {
        return prev.map((i) => i.chave === existente.chave ? { ...i, quantity: i.quantity + 1 } : i)
      }
      return [...prev, {
        chave: novaChave(),
        notes: null,
        productId: produto.id,
        productNome: produto.nome,
        variationId: null,
        variationNome: null,
        quantity: 1,
        addonSelections: [],
        precoUnitarioEstimadoCents: produto.precoCents,
      }]
    })
  }

  function abrirEscolha(produto: CatalogoProduto) {
    if (produto.variacoes.length === 0 && produto.gruposComplemento.length === 0) {
      adicionarSimples(produto)
      return
    }
    setProdutoEscolhendo(produto)
  }

  function alterarQuantidade(chave: string, delta: number) {
    setCarrinho((prev) => prev
      .map((i) => i.chave === chave ? { ...i, quantity: i.quantity + delta } : i)
      .filter((i) => i.quantity > 0))
  }

  function alterarObservacao(chave: string, texto: string) {
    setCarrinho((prev) => prev.map((i) => i.chave === chave ? { ...i, notes: texto } : i))
  }

  const subtotalCents = carrinho.reduce((soma, item) => soma + item.precoUnitarioEstimadoCents * item.quantity, 0)

  function limparFormulario() {
    setCarrinho([])
    setNome('')
    setTelefone('')
    setFulfillmentType('pickup')
    setCep('')
    setEndereco('')
    setNumero('')
    setComplemento('')
    setPaymentMethod('cash')
    setChangeFor('')
    setNotes('')
    gravarRascunho(connectionId, null)
  }

  async function fecharPedido() {
    if (envioEmCurso.current) return
    setErroEnvio('')
    if (carrinho.length === 0) { setErroEnvio('O pedido está vazio. Toque num produto para adicionar.'); return }
    if (nome.trim().length < 2) { setErroEnvio('Falta o nome do cliente.'); return }
    const telefoneDigitos = telefone.replace(/\D/g, '')
    if (telefoneDigitos.length < 10) { setErroEnvio('Falta o telefone com DDD.'); return }
    if (fulfillmentType === 'delivery') {
      if (cep.replace(/\D/g, '').length !== 8) { setErroEnvio('O CEP precisa ter 8 números.'); return }
      if (endereco.trim().length < 2 || numero.trim().length < 1) { setErroEnvio('Falta a rua ou o número da entrega.'); return }
    }
    const trocoCents = paymentMethod === 'cash' && changeFor.trim()
      ? Math.round(Number(changeFor.replace(',', '.')) * 100)
      : null
    if (trocoCents != null && (!Number.isFinite(trocoCents) || trocoCents <= 0)) {
      setErroEnvio('O troco precisa ser um valor em reais, como 50 ou 50,00.')
      return
    }

    const metodo = PAYMENT_METHODS_BALCAO.find((m) => m.value === paymentMethod)
    const payload: PedidoBalcaoInput = {
      items: carrinho.map((item) => ({
        productId: item.productId,
        variationId: item.variationId,
        quantity: item.quantity,
        notes: item.notes?.trim() || null,
        addonSelections: item.addonSelections.map((a) => ({ groupId: a.groupId, optionIds: a.optionIds })),
      })),
      customerName: nome.trim(),
      customerPhone: telefoneDigitos,
      fulfillmentType,
      cep: fulfillmentType === 'delivery' ? cep.replace(/\D/g, '') : null,
      address: fulfillmentType === 'delivery' ? endereco.trim() : null,
      addressNumber: fulfillmentType === 'delivery' ? numero.trim() : null,
      addressComplement: fulfillmentType === 'delivery' ? (complemento.trim() || null) : null,
      paymentMethod,
      cardOnDelivery: metodo?.cardOnDelivery === true,
      changeForCents: trocoCents,
      notes: notes.trim() || null,
    }

    envioEmCurso.current = true
    setEnviando(true)
    try {
      const res = await window.api.criarPedidoBalcao(payload, connectionId)
      if (!res.ok) { setErroEnvio(res.error); return }
      onPedidoCriado({ orderId: res.orderId, totalCents: res.totalCents })
      limparFormulario()
    } catch {
      setErroEnvio('O servidor não respondeu e o pedido pode ter entrado. Confira em Pedidos antes de tentar de novo.')
    } finally {
      envioEmCurso.current = false
      setEnviando(false)
    }
  }

  return (
    <div className="flex h-full overflow-hidden text-base">
      {/* Cardápio */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="shrink-0 border-b border-linha px-4 pb-2 pt-4">
          <TopoDaTela titulo="Novo pedido" />
          <div className="flex flex-wrap gap-2">
            {stores.length > 1 && (
              <Selecao value={connectionId} onChange={(e) => void trocarLoja(e.target.value)} aria-label="Loja do pedido" className="!w-auto font-semibold">
                {stores.map((s) => <option key={s.id} value={s.id}>{s.storeName ?? 'Loja'}</option>)}
              </Selecao>
            )}
            <Entrada type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto" aria-label="Buscar produto" className="min-w-0 flex-1 basis-48" />
          </div>
          {!buscaAtiva && categorias.length > 0 && (
            <div className="-mx-1 mt-1 flex gap-1 overflow-x-auto px-1" role="group" aria-label="Categorias">
              {categorias.map((c) => {
                const ativa = categoriaAtivaId === c.id
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={ativa}
                    onClick={() => setCategoriaAtivaId(c.id)}
                    className={`foco-dentro min-h-12 shrink-0 whitespace-nowrap border-b-4 px-2.5 transition-colors ${ativa ? 'border-verde font-bold text-verde' : 'border-transparent hover:bg-azulejo'}`}
                  >
                    {c.nome}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {carregando ? (
            <p className="py-6">Carregando o cardápio.</p>
          ) : erroCatalogo ? (
            <p className="py-6 font-semibold text-perigo">Não deu para carregar o cardápio: {erroCatalogo}</p>
          ) : produtosExibidos.length === 0 ? (
            <p className="py-6">{buscaAtiva ? `Nenhum produto com "${busca.trim()}". Confira a grafia ou limpe a busca.` : 'Nenhum produto ativo nesta loja. Cadastre no painel, em Cardápio.'}</p>
          ) : (
            <ul className="gap-x-8 min-[1200px]:grid min-[1200px]:grid-cols-2">
              {produtosExibidos.map((p) => (
                <li key={p.id} className="border-b border-linha">
                  <button type="button" onClick={() => abrirEscolha(p)} className="foco-dentro flex min-h-14 w-full items-center justify-between gap-4 px-1 py-2 text-left hover:bg-azulejo">
                    <span className="min-w-0 text-[1.125rem] font-semibold">{p.nome}</span>
                    <span className="shrink-0">
                      {p.variacoes.length > 0 ? `a partir de ${fmtMoney(Math.min(...p.variacoes.map((v) => v.precoCents)))}` : fmtMoney(p.precoCents)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* O pedido sendo montado */}
      <div className="flex w-[clamp(20rem,36vw,28rem)] shrink-0 flex-col overflow-hidden border-l border-linha bg-azulejo">
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {carrinho.length === 0 ? (
            <p>Toque num produto para começar o pedido.</p>
          ) : (
            <ul>
              {carrinho.map((item) => (
                <li key={item.chave} className="border-b border-linha py-3 first:pt-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 break-words text-[1.125rem] font-bold">{item.productNome}{item.variationNome ? `, ${item.variationNome}` : ''}</p>
                    <span className="shrink-0 font-semibold">{fmtMoney(item.precoUnitarioEstimadoCents * item.quantity)}</span>
                  </div>
                  {item.addonSelections.length > 0 && <p>{item.addonSelections.flatMap((a) => a.opcoesNomes).join(', ')}</p>}
                  <Entrada
                    value={item.notes ?? ''}
                    onChange={(e) => alterarObservacao(item.chave, e.target.value)}
                    placeholder="Observação deste item"
                    aria-label={`Observação de ${item.productNome}`}
                    maxLength={140}
                    className="mt-2"
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="bg-white"><Quantidade de={item.productNome} valor={item.quantity} onMenos={() => alterarQuantidade(item.chave, -1)} onMais={() => alterarQuantidade(item.chave, 1)} /></div>
                    <Botao variante="fantasma" aria-label={`Remover ${item.productNome}`} onClick={() => alterarQuantidade(item.chave, -item.quantity)}>Remover</Botao>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="space-y-4 pt-5">
            <Campo rotulo="Nome do cliente">{(l) => <Entrada {...l} value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="off" />}</Campo>
            <Campo rotulo="Telefone com DDD">{(l) => <Entrada {...l} inputMode="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} autoComplete="off" />}</Campo>
            <Escolha
              className="bg-white"
              rotulo="Como o cliente recebe"
              valor={fulfillmentType}
              onMudar={setFulfillmentType}
              opcoes={[{ valor: 'pickup', rotulo: 'Retirada' }, { valor: 'delivery', rotulo: 'Entrega' }]}
            />
            {fulfillmentType === 'delivery' && (
              <div className="grid grid-cols-2 gap-3">
                <Campo rotulo="CEP" className="col-span-2">{(l) => <Entrada {...l} inputMode="numeric" value={cep} onChange={(e) => setCep(e.target.value)} autoComplete="off" />}</Campo>
                <Campo rotulo="Rua" className="col-span-2">{(l) => <Entrada {...l} value={endereco} onChange={(e) => setEndereco(e.target.value)} autoComplete="off" />}</Campo>
                <Campo rotulo="Número">{(l) => <Entrada {...l} value={numero} onChange={(e) => setNumero(e.target.value)} autoComplete="off" />}</Campo>
                <Campo rotulo="Complemento">{(l) => <Entrada {...l} value={complemento} onChange={(e) => setComplemento(e.target.value)} placeholder="Opcional" autoComplete="off" />}</Campo>
              </div>
            )}
            <Campo rotulo="Pagamento">
              {(l) => (
                <Selecao {...l} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                  {PAYMENT_METHODS_BALCAO.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </Selecao>
              )}
            </Campo>
            {paymentMethod === 'cash' && (
              <Campo rotulo="Troco para quanto">{(l) => <Entrada {...l} inputMode="decimal" value={changeFor} onChange={(e) => setChangeFor(e.target.value)} placeholder="Opcional" />}</Campo>
            )}
            <Campo rotulo="Observação do pedido">{(l) => <AreaDeTexto {...l} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" rows={2} />}</Campo>
          </div>
        </div>

        <div className="shrink-0 border-t border-linha bg-white px-4 py-3">
          {erroEnvio && <p role="alert" className="mb-2 font-semibold text-perigo">{erroEnvio}</p>}
          <p className="mb-2 flex items-baseline justify-between gap-3">
            <span>{fulfillmentType === 'delivery' ? 'Itens, fora a entrega' : 'Total'}</span>
            <span className="font-display text-numero font-extrabold">{fmtMoney(subtotalCents)}</span>
          </p>
          <Botao variante="primario" grande className="w-full" andamento={enviando ? 'Enviando o pedido' : null} falta={carrinho.length === 0 ? 'Escolha um produto' : null} onClick={() => void fecharPedido()}>Fechar pedido</Botao>
        </div>
      </div>

      {produtoEscolhendo && (
        <EscolhaProdutoModal
          produto={produtoEscolhendo}
          onClose={() => setProdutoEscolhendo(null)}
          onAdicionar={(item) => {
            setCarrinho((prev) => [...prev, item])
            setProdutoEscolhendo(null)
          }}
        />
      )}
    </div>
  )
}
