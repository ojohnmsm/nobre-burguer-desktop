import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fmtMoney } from '../types'
import type { CategoriaEsgotar, ModoEsgotado, ProdutoEsgotar } from '../electron-api'
import { Botao, Entrada, Escolha, Selecao, TopoDaTela } from './pecas'

/**
 * Esgotar produto pela cozinha, num toque.
 *
 * Mora numa aba própria, e não dentro da folha de pausa: a folha é para três
 * chaves (cardápio próprio, iFood, 99Food); uma lista de dezenas de produtos com busca precisa da largura da
 * tela e de alvos do tamanho de um dedo. A folha de pausa só aponta para cá.
 *
 * Confirmação leve, sem modal: "Esgotar" abre as duas opções na própria linha
 * e a segunda escolha é a confirmação. "Voltar a vender" age direto — desfazer
 * custa um toque, e no meio do rush um diálogo a mais custa mais que isso.
 *
 * O servidor faz as contas (até quando é "até a loja abrir de novo", a frase
 * de quando volta, se a categoria ou o horário barram o item). Aqui só se
 * mostra e se devolve o modo escolhido. O servidor também fecha e reabre o
 * item no iFood e na 99Food ligados, e manda a frase de como foi lá.
 */

type Notify = (mensagem: string, tipo?: 'info' | 'erro') => void

interface Props {
  stores: { id: string; storeName: string | null }[]
  notify: Notify
}

/** Recarrega a lista de tempos em tempos: "até a loja abrir" vence sozinho. */
const RECARREGAR_MS = 60_000

/** "Pão" acha "pao": quem digita na cozinha não põe acento. */
function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

/** Esgotado pelo PRÓPRIO produto (o servidor só manda `voltaQuando` enquanto vale). */
function esgotadoAqui(p: ProdutoEsgotar): boolean {
  return p.voltaQuando !== null
}

/** Fora de venda por qualquer motivo: o item, a categoria ou o horário. */
function foraDeVenda(p: ProdutoEsgotar): boolean {
  return esgotadoAqui(p) || p.indisponivel !== null
}

function LinhaProduto({ produto, aberto, ocupado, onAbrir, onFechar, onEscolher }: {
  produto: ProdutoEsgotar
  aberto: boolean
  ocupado: boolean
  onAbrir: () => void
  onFechar: () => void
  onEscolher: (modo: ModoEsgotado) => void
}) {
  const proprio = esgotadoAqui(produto)
  const outro = !proprio ? produto.indisponivel : null

  return (
    <li className="border-b border-linha py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <p className="break-words text-[1.125rem] font-bold">{produto.nome}</p>
          <p>
            <span>{fmtMoney(produto.precoCents)}</span>
            {proprio && <span className="font-semibold text-perigo">, esgotado, {produto.voltaQuando}</span>}
            {outro && (
              <span className="font-semibold">, {outro.origem === 'categoria'
                ? outro.motivo === 'esgotado' ? 'fora de venda: a categoria está esgotada' : 'fora de venda pelo horário da categoria'
                : outro.frase.replace(/\.$/, '').replace(/^./, c => c.toLowerCase())}
              </span>
            )}
          </p>
        </div>
        {proprio ? (
          <Botao variante="primario" grande className="min-w-[11rem]" andamento={ocupado ? 'Devolvendo' : null} aria-label={`Voltar a vender ${produto.nome}`} onClick={() => onEscolher('disponivel')}>Voltar a vender</Botao>
        ) : aberto ? (
          <Botao grande className="min-w-[11rem]" disabled={ocupado} aria-label={`Não esgotar ${produto.nome}`} onClick={onFechar}>Não esgotar</Botao>
        ) : (
          <Botao grande className="min-w-[11rem]" disabled={ocupado} aria-label={`Esgotar ${produto.nome}`} onClick={onAbrir}>Esgotar</Botao>
        )}
      </div>

      {aberto && !proprio && (
        <div className="mt-3 grid grid-cols-1 gap-2 rounded bg-azulejo p-3 sm:grid-cols-2" role="group" aria-label={`Até quando ${produto.nome} fica esgotado`}>
          {([
            ['ate_abrir', 'Até a loja abrir de novo', 'Volta sozinho no próximo expediente.'],
            ['ate_reativar', 'Até eu reativar', 'Só volta quando alguém tocar em "Voltar a vender".'],
          ] as const).map(([modo, titulo, ajuda]) => (
            <button
              key={modo}
              type="button"
              aria-disabled={ocupado || undefined}
              onClick={() => { if (!ocupado) onEscolher(modo) }}
              className={`min-h-16 rounded border px-4 py-2 text-left ${ocupado ? 'border-linha bg-linha-tabela text-grafite-medio' : 'border-campo bg-white hover:border-grafite'}`}
            >
              <span className="block font-bold">{ocupado ? 'Esgotando' : titulo}</span>
              <span className="block">{ajuda}</span>
            </button>
          ))}
        </div>
      )}
    </li>
  )
}

export function Esgotar({ stores, notify }: Props) {
  const [connectionId, setConnectionId] = useState<string | undefined>(stores[0]?.id)
  const [categorias, setCategorias] = useState<CategoriaEsgotar[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [soForaDeVenda, setSoForaDeVenda] = useState(false)
  const [abertoId, setAbertoId] = useState<string | null>(null)
  const [ocupadoId, setOcupadoId] = useState<string | null>(null)
  const emCurso = useRef(false)
  const titulosRef = useRef<Record<string, HTMLHeadingElement | null>>({})

  // Loja removida nas Configurações: cai para a primeira que sobrou.
  useEffect(() => {
    if (stores.length > 0 && !stores.some(s => s.id === connectionId)) {
      void Promise.resolve().then(() => setConnectionId(stores[0].id))
    }
  }, [stores, connectionId])

  /** `silencioso`: recarga de fundo, sem trocar a lista por "Carregando…" nem apagar o que está na tela se falhar. */
  const carregar = useCallback(async (silencioso: boolean) => {
    if (!silencioso) { setCarregando(true); setErro('') }
    try {
      const res = await window.api.getProdutosEsgotar(connectionId)
      if (res.ok) {
        setCategorias(res.categorias)
        setErro('')
      } else if (!silencioso) {
        setErro(res.error)
      }
    } catch {
      if (!silencioso) setErro('o servidor não respondeu')
    } finally {
      if (!silencioso) setCarregando(false)
    }
  }, [connectionId])

  useEffect(() => {
    void Promise.resolve().then(() => {
      setAbertoId(null)
      return carregar(false)
    })
    const timer = window.setInterval(() => {
      if (!emCurso.current) void carregar(true)
    }, RECARREGAR_MS)
    return () => window.clearInterval(timer)
  }, [carregar])

  // Esc fecha as opções abertas (teclado do PC do balcão).
  useEffect(() => {
    if (!abertoId) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbertoId(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [abertoId])

  async function escolher(produto: ProdutoEsgotar, modo: ModoEsgotado) {
    if (emCurso.current) return
    emCurso.current = true
    setOcupadoId(produto.id)
    try {
      const res = await window.api.esgotarProduto(produto.id, modo, connectionId)
      if (!res.ok) {
        const acao = modo === 'disponivel' ? 'devolver' : 'esgotar'
        notify(`Não deu para ${acao} ${produto.nome}: ${res.error}. O item segue como estava.`, 'erro')
        return
      }
      // Mostra o resultado na hora; a recarga logo abaixo traz o resto
      // (categoria esgotada ou horário de venda que ainda barrem o item).
      setCategorias(atual => atual.map(c => ({
        ...c,
        produtos: c.produtos.map(p => p.id !== produto.id ? p : {
          ...p,
          esgotadoAte: res.esgotadoAte,
          voltaQuando: res.voltaQuando,
          indisponivel: modo === 'disponivel' ? null : {
            motivo: 'esgotado',
            origem: 'produto',
            semPrevisao: modo === 'ate_reativar',
            selo: modo === 'ate_reativar' ? 'Esgotado' : 'Esgotado hoje',
            frase: modo === 'ate_reativar' ? 'Esgotado no momento.' : 'Esgotado hoje.',
          },
        }),
      })))
      setAbertoId(null)
      const feito = modo === 'disponivel'
        ? `${produto.nome} voltou a vender no cardápio próprio`
        : `${produto.nome} esgotado, ${res.voltaQuando ?? (modo === 'ate_reativar' ? 'até você reativar' : 'até a loja abrir de novo')}`
      notify(res.marketplaces ? `${feito}. ${res.marketplaces.frase}` : feito, res.marketplaces?.problema ? 'erro' : 'info')
      void carregar(true)
    } catch {
      notify(`Não deu para concluir: o servidor não respondeu. ${produto.nome} segue como estava.`, 'erro')
    } finally {
      emCurso.current = false
      setOcupadoId(null)
    }
  }

  const termo = normalizar(busca)
  const visiveis = useMemo(() => categorias
    .map(c => ({
      ...c,
      produtos: c.produtos.filter(p =>
        (!termo || normalizar(p.nome).includes(termo)) && (!soForaDeVenda || foraDeVenda(p))),
    }))
    .filter(c => c.produtos.length > 0), [categorias, termo, soForaDeVenda])

  const totalForaDeVenda = useMemo(
    () => categorias.reduce((n, c) => n + c.produtos.filter(foraDeVenda).length, 0),
    [categorias],
  )
  const totalProdutos = useMemo(() => categorias.reduce((n, c) => n + c.produtos.length, 0), [categorias])

  function irParaCategoria(id: string) {
    titulosRef.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="flex h-full flex-col overflow-hidden text-base">
      <div className="shrink-0 border-b border-linha px-4 pb-3 pt-4">
        <div className="mx-auto max-w-[64rem]">
          <TopoDaTela titulo="Esgotar um produto">
            Vale para o cardápio próprio e o WhatsApp. Se a loja vende no iFood ou na 99Food, fecha lá também.
          </TopoDaTela>
          <div className="flex flex-wrap gap-2">
            {stores.length > 1 && (
              <Selecao value={connectionId} onChange={e => setConnectionId(e.target.value)} aria-label="Loja" className="!w-auto font-semibold">
                {stores.map(s => <option key={s.id} value={s.id}>{s.storeName ?? 'Loja'}</option>)}
              </Selecao>
            )}
            <Entrada type="search" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar produto" aria-label="Buscar produto" className="min-w-0 flex-1 basis-60" />
            <Escolha
              rotulo="Quais produtos mostrar"
              valor={soForaDeVenda ? 'fora' : 'todos'}
              onMudar={v => setSoForaDeVenda(v === 'fora')}
              opcoes={[{ valor: 'todos', rotulo: `Todos, ${totalProdutos}` }, { valor: 'fora', rotulo: `Fora de venda, ${totalForaDeVenda}` }]}
            />
            <Botao andamento={carregando && categorias.length > 0 ? 'Atualizando' : null} onClick={() => void carregar(false)}>Atualizar</Botao>
          </div>
          {!termo && visiveis.length > 1 && (
            <nav aria-label="Categorias" className="-mb-1 mt-2 flex gap-1 overflow-x-auto">
              {visiveis.map(c => (
                <Botao key={c.id} variante="fantasma" className="shrink-0 !px-3" onClick={() => irParaCategoria(c.id)}>{c.nome}</Botao>
              ))}
            </nav>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-[64rem]">
          {carregando && categorias.length === 0 ? (
            <p>Carregando os produtos.</p>
          ) : erro && categorias.length === 0 ? (
            <>
              <p className="mb-3 font-semibold text-perigo">Não deu para carregar os produtos: {erro}.</p>
              <Botao variante="primario" onClick={() => void carregar(false)}>Tentar de novo</Botao>
            </>
          ) : categorias.length === 0 ? (
            <p>Nenhum produto ativo nesta loja. Os produtos cadastrados no painel aparecem aqui.</p>
          ) : visiveis.length === 0 ? (
            <p>
              {termo
                ? `Nenhum produto com "${busca.trim()}"${soForaDeVenda ? ' fora de venda' : ''}. Confira a grafia ou limpe a busca.`
                : 'Tudo à venda agora. O que você esgotar aparece aqui para voltar a vender.'}
            </p>
          ) : visiveis.map(c => (
            <section key={c.id} className="mb-7">
              <h2 ref={el => { titulosRef.current[c.id] = el }} className="scroll-mt-2 border-b-2 border-grafite pb-1.5 text-secao font-bold">{c.nome}</h2>
              {c.indisponivel && (
                <p className="pt-2 font-semibold">
                  {c.indisponivel.motivo === 'esgotado'
                    ? `Categoria inteira esgotada${c.voltaQuando ? `, ${c.voltaQuando}` : ''}. Reative pelo painel.`
                    : c.indisponivel.frase}
                </p>
              )}
              <ul>
                {c.produtos.map(p => (
                  <LinhaProduto
                    key={p.id}
                    produto={p}
                    aberto={abertoId === p.id}
                    ocupado={ocupadoId === p.id}
                    onAbrir={() => setAbertoId(p.id)}
                    onFechar={() => setAbertoId(null)}
                    onEscolher={modo => void escolher(p, modo)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
