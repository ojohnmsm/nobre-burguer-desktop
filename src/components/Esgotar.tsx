import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, RefreshCw, Search, X } from 'lucide-react'
import { fmtMoney } from '../types'
import type { CategoriaEsgotar, ModoEsgotado, ProdutoEsgotar } from '../electron-api'

/**
 * Esgotar produto pela cozinha, num toque.
 *
 * Mora numa aba própria, e não dentro do popup de pausa: o popup é um quadro
 * de 320 px para três chaves (cardápio próprio, iFood, 99Food) e fecha ao
 * tocar fora; uma lista de dezenas de produtos com busca precisa da largura da
 * tela e de alvos do tamanho de um dedo. O popup de pausa só aponta para cá.
 *
 * Confirmação leve, sem modal: "Esgotar" abre as duas opções na própria linha
 * e a segunda escolha é a confirmação. "Voltar a vender" age direto — desfazer
 * custa um toque, e no meio do rush um diálogo a mais custa mais que isso.
 *
 * O servidor faz as contas (até quando é "até a loja abrir de novo", a frase
 * de quando volta, se a categoria ou o horário barram o item). Aqui só se
 * mostra e se devolve o modo escolhido. Vale só para o canal próprio: a rota
 * não mexe no iFood nem no 99Food, e a tela diz isso.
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
    <div
      className={`rounded-xl border px-4 py-3 transition-colors ${
        proprio ? 'border-red-500/40 bg-red-500/5'
        : aberto ? 'border-[var(--primary)] bg-[var(--card)]'
        : 'border-[var(--border)] bg-[var(--card)]'
      }`}
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-[var(--text)] break-words">{produto.nome}</p>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span>{fmtMoney(produto.precoCents)}</span>
            {proprio ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="rounded-md bg-red-500/15 px-1.5 py-0.5 font-bold text-[var(--danger)]">Esgotado</span>
                <span className="text-[var(--danger)]">{produto.voltaQuando}</span>
              </>
            ) : outro ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="rounded-md bg-[var(--primary-tint)] px-1.5 py-0.5 font-bold text-[var(--primary-hover)]">{outro.selo}</span>
                <span>
                  {outro.origem === 'categoria'
                    ? outro.motivo === 'esgotado' ? 'a categoria está esgotada' : 'pelo horário da categoria'
                    : outro.frase.replace(/\.$/, '').replace(/^./, c => c.toLowerCase())}
                </span>
              </>
            ) : (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[var(--success)]">à venda</span>
              </>
            )}
          </p>
        </div>

        {proprio ? (
          <button
            type="button"
            disabled={ocupado}
            onClick={() => onEscolher('disponivel')}
            aria-label={`Voltar a vender ${produto.nome}`}
            className="min-h-14 min-w-[9.5rem] flex-shrink-0 rounded-xl bg-[var(--success)] px-4 text-sm font-bold text-white hover:brightness-95 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {ocupado && <Loader2 size={16} className="animate-spin" />}
            Voltar a vender
          </button>
        ) : aberto ? (
          <button
            type="button"
            disabled={ocupado}
            onClick={onFechar}
            aria-label={`Não esgotar ${produto.nome}`}
            className="min-h-14 min-w-14 flex-shrink-0 rounded-xl border border-[var(--border)] px-4 text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            <X size={16} /> Não esgotar
          </button>
        ) : (
          <button
            type="button"
            disabled={ocupado}
            onClick={onAbrir}
            aria-label={`Esgotar ${produto.nome}`}
            className="min-h-14 min-w-[9.5rem] flex-shrink-0 rounded-xl border-2 border-red-500/50 px-4 text-sm font-bold text-[var(--danger)] hover:bg-red-500/10 disabled:opacity-50"
          >
            Esgotar
          </button>
        )}
      </div>

      {aberto && !proprio && (
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label={`Até quando ${produto.nome} fica esgotado`}>
          <button
            type="button"
            disabled={ocupado}
            onClick={() => onEscolher('ate_abrir')}
            className="min-h-16 rounded-xl bg-[var(--danger)] px-4 py-2 text-left text-white hover:brightness-95 disabled:opacity-50"
          >
            <span className="flex items-center gap-2 text-sm font-bold">
              {ocupado && <Loader2 size={16} className="animate-spin" />}
              Até a loja abrir de novo
            </span>
            <span className="block text-xs opacity-90">Volta sozinho no próximo expediente.</span>
          </button>
          <button
            type="button"
            disabled={ocupado}
            onClick={() => onEscolher('ate_reativar')}
            className="min-h-16 rounded-xl border-2 border-[var(--danger)] bg-[var(--card)] px-4 py-2 text-left text-[var(--danger)] hover:bg-red-500/10 disabled:opacity-50"
          >
            <span className="flex items-center gap-2 text-sm font-bold">
              {ocupado && <Loader2 size={16} className="animate-spin" />}
              Até eu reativar
            </span>
            <span className="block text-xs">Só volta quando alguém tocar em "Voltar a vender".</span>
          </button>
        </div>
      )}
    </div>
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
      if (!silencioso) setErro('sem resposta do servidor')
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
        notify(`Não deu para ${acao} ${produto.nome} · ${res.error}. O item segue como estava.`, 'erro')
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
      notify(modo === 'disponivel'
        ? `${produto.nome} voltou a vender no cardápio próprio`
        : `${produto.nome} esgotado · ${res.voltaQuando ?? (modo === 'ate_reativar' ? 'até você reativar' : 'até a loja abrir de novo')}`)
      void carregar(true)
    } catch {
      notify(`Não deu para concluir · sem resposta do servidor. ${produto.nome} segue como estava.`, 'erro')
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
    <div className="h-full flex flex-col overflow-hidden">
      <div className="p-3 space-y-2 border-b border-[var(--border)] flex-shrink-0">
        <div className="flex items-center gap-2">
          {stores.length > 1 && (
            <select
              value={connectionId}
              onChange={e => setConnectionId(e.target.value)}
              aria-label="Loja"
              className="min-h-12 bg-[var(--card)] border border-[var(--border)] rounded-xl px-3 text-sm text-[var(--text)] focus:outline-none focus:border-[var(--primary)]"
            >
              {stores.map(s => <option key={s.id} value={s.id}>{s.storeName ?? 'Loja'}</option>)}
            </select>
          )}
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-xmuted)]" />
            <input
              value={busca}
              onChange={e => setBusca(e.target.value)}
              placeholder="Buscar produto"
              aria-label="Buscar produto"
              className="w-full min-h-12 bg-[var(--card)] border border-[var(--border)] rounded-xl pl-10 pr-12 text-base text-[var(--text)] placeholder:text-[var(--text-xmuted)] focus:outline-none focus:border-[var(--primary)]"
            />
            {busca && (
              <button
                type="button"
                onClick={() => setBusca('')}
                aria-label="Limpar a busca"
                className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--border-light)]"
              >
                <X size={16} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => void carregar(false)}
            aria-label="Atualizar a lista de produtos"
            title="Atualizar a lista de produtos"
            className="min-h-12 w-12 flex-shrink-0 flex items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <RefreshCw size={16} className={carregando ? 'animate-spin' : ''} />
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSoForaDeVenda(false)}
            aria-pressed={!soForaDeVenda}
            className={`min-h-10 px-3 rounded-lg text-xs font-semibold whitespace-nowrap ${!soForaDeVenda ? 'bg-[var(--primary)] text-[var(--primary-fg)]' : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-muted)]'}`}
          >
            Todos · {totalProdutos}
          </button>
          <button
            type="button"
            onClick={() => setSoForaDeVenda(true)}
            aria-pressed={soForaDeVenda}
            className={`min-h-10 px-3 rounded-lg text-xs font-semibold whitespace-nowrap ${soForaDeVenda ? 'bg-[var(--primary)] text-[var(--primary-fg)]' : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-muted)]'}`}
          >
            Fora de venda · {totalForaDeVenda}
          </button>
          {!termo && visiveis.length > 1 && (
            <>
              <span className="w-px flex-shrink-0 bg-[var(--border)] mx-1" aria-hidden="true" />
              {visiveis.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => irParaCategoria(c.id)}
                  className="min-h-10 px-3 rounded-lg text-xs font-semibold whitespace-nowrap bg-[var(--surface)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  {c.nome}
                </button>
              ))}
            </>
          )}
        </div>

        <p className="text-[11px] text-[var(--text-muted)]">
          Vale para o cardápio próprio e o WhatsApp. No iFood e no 99Food, esgote pelo app de cada um: esta tela não mexe neles.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {carregando && categorias.length === 0 ? (
          <p className="text-center py-10 text-[var(--text-muted)] flex items-center justify-center gap-2 text-sm">
            <Loader2 size={14} className="animate-spin" /> Carregando os produtos…
          </p>
        ) : erro && categorias.length === 0 ? (
          <div className="text-center py-10 space-y-3">
            <p className="text-sm text-[var(--danger)]">Não deu para carregar os produtos · {erro}</p>
            <button
              type="button"
              onClick={() => void carregar(false)}
              className="min-h-12 px-5 rounded-xl border border-[var(--border)] text-sm font-semibold hover:border-[var(--primary)] hover:text-[var(--primary)]"
            >
              Tentar de novo
            </button>
          </div>
        ) : categorias.length === 0 ? (
          <p className="text-center py-10 text-sm text-[var(--text-muted)] max-w-md mx-auto">
            Nenhum produto ativo nesta loja. Os produtos cadastrados no painel aparecem aqui para esgotar num toque.
          </p>
        ) : visiveis.length === 0 ? (
          <p className="text-center py-10 text-sm text-[var(--text-muted)] max-w-md mx-auto">
            {termo
              ? `Nenhum produto com "${busca.trim()}"${soForaDeVenda ? ' fora de venda' : ''}. Confira a grafia ou limpe a busca.`
              : 'Tudo à venda agora. Quando você esgotar um produto, ele aparece aqui para voltar a vender.'}
          </p>
        ) : (
          <div className="space-y-5 max-w-4xl mx-auto">
            {visiveis.map(c => (
              <section key={c.id} className="space-y-2">
                <h3
                  ref={el => { titulosRef.current[c.id] = el }}
                  className="scroll-mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 px-1"
                >
                  <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)]">{c.nome}</span>
                  {c.indisponivel && (
                    <span className="text-xs font-semibold text-[var(--primary-hover)]">
                      {c.indisponivel.motivo === 'esgotado'
                        ? `categoria esgotada${c.voltaQuando ? ` · ${c.voltaQuando}` : ''} · reative pelo painel`
                        : `${c.indisponivel.selo.replace(/^./, l => l.toLowerCase())} · ${c.indisponivel.frase.replace(/\.$/, '').replace(/^./, l => l.toLowerCase())}`}
                    </span>
                  )}
                </h3>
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
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
