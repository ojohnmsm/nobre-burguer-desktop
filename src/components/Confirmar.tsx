import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AreaDeTexto, Botao, Campo, Folha } from './pecas'

/**
 * Confirmação e pedido de texto no visual dos modais do app. Substitui
 * `window.confirm`/`window.prompt`: o `prompt` nem existe no Electron, e os dois
 * bloqueiam a tela inteira do tablet. Uma janela por vez — pedidos novos entram
 * na fila e abrem quando a anterior fecha.
 */

export interface OpcoesConfirmar {
  titulo: string
  descricao?: ReactNode
  confirmarRotulo: string
  cancelarRotulo?: string
  /** Ação que não se desfaz ou custa dinheiro: o foco inicial fica em desistir. */
  perigo?: boolean
}

export interface OpcoesPedirTexto {
  titulo: string
  descricao?: ReactNode
  rotuloCampo: string
  obrigatorio?: boolean
  confirmarRotulo: string
  perigo?: boolean
}

type Pedido =
  | { tipo: 'confirmar'; opcoes: OpcoesConfirmar; resolver: (v: boolean) => void }
  | { tipo: 'texto'; opcoes: OpcoesPedirTexto; resolver: (v: string | null) => void }

type Contexto = {
  enfileirar: (p: Pedido) => void
}

const ConfirmarContext = createContext<Contexto | null>(null)

export function ConfirmarProvider({ children }: { children: ReactNode }) {
  const [fila, setFila] = useState<Pedido[]>([])

  const enfileirar = useCallback((p: Pedido) => {
    setFila(atual => [...atual, p])
  }, [])

  const atual = fila[0] ?? null
  const valor = useMemo<Contexto>(() => ({ enfileirar }), [enfileirar])

  function encerrar() {
    setFila(f => f.slice(1))
  }

  return (
    <ConfirmarContext.Provider value={valor}>
      {children}
      {atual && atual.tipo === 'confirmar' && (
        <JanelaConfirmar
          key={fila.length + atual.opcoes.titulo}
          opcoes={atual.opcoes}
          aoResponder={ok => { atual.resolver(ok); encerrar() }}
        />
      )}
      {atual && atual.tipo === 'texto' && (
        <JanelaTexto
          key={fila.length + atual.opcoes.titulo}
          opcoes={atual.opcoes}
          aoResponder={texto => { atual.resolver(texto); encerrar() }}
        />
      )}
    </ConfirmarContext.Provider>
  )
}

/** Fora do provedor devolve `false` e avisa no console — nunca cai em `window.confirm`. */
export function useConfirmar(): (o: OpcoesConfirmar) => Promise<boolean> {
  const ctx = useContext(ConfirmarContext)
  return useCallback((opcoes: OpcoesConfirmar) => {
    if (!ctx) {
      console.warn('useConfirmar usado fora do ConfirmarProvider; a ação foi recusada por segurança.')
      return Promise.resolve(false)
    }
    return new Promise<boolean>(resolver => ctx.enfileirar({ tipo: 'confirmar', opcoes, resolver }))
  }, [ctx])
}

/** Fora do provedor devolve `null` e avisa no console. */
export function usePedirTexto(): (o: OpcoesPedirTexto) => Promise<string | null> {
  const ctx = useContext(ConfirmarContext)
  return useCallback((opcoes: OpcoesPedirTexto) => {
    if (!ctx) {
      console.warn('usePedirTexto usado fora do ConfirmarProvider; a ação foi recusada por segurança.')
      return Promise.resolve(null)
    }
    return new Promise<string | null>(resolver => ctx.enfileirar({ tipo: 'texto', opcoes, resolver }))
  }, [ctx])
}

function JanelaConfirmar({ opcoes, aoResponder }: { opcoes: OpcoesConfirmar; aoResponder: (ok: boolean) => void }) {
  const desistirRef = useRef<HTMLButtonElement>(null)
  const confirmarRef = useRef<HTMLButtonElement>(null)
  const respondido = useRef(false)

  const responder = useCallback((ok: boolean) => {
    if (respondido.current) return
    respondido.current = true
    aoResponder(ok)
  }, [aoResponder])

  useEffect(() => {
    (opcoes.perigo ? desistirRef.current : confirmarRef.current)?.focus()
  }, [opcoes.perigo])

  return (
    <Folha
      forma="centro"
      titulo={opcoes.titulo}
      onFechar={() => responder(false)}
      rodape={
        <>
          <Botao ref={desistirRef} onClick={() => responder(false)}>{opcoes.cancelarRotulo ?? 'Voltar'}</Botao>
          <Botao ref={confirmarRef} variante={opcoes.perigo ? 'perigo' : 'primario'} onClick={() => responder(true)}>{opcoes.confirmarRotulo}</Botao>
        </>
      }
    >
      {opcoes.descricao}
    </Folha>
  )
}

function JanelaTexto({ opcoes, aoResponder }: { opcoes: OpcoesPedirTexto; aoResponder: (t: string | null) => void }) {
  const [texto, setTexto] = useState('')
  const campoRef = useRef<HTMLTextAreaElement>(null)
  const respondido = useRef(false)

  const responder = useCallback((valor: string | null) => {
    if (respondido.current) return
    respondido.current = true
    aoResponder(valor)
  }, [aoResponder])

  useEffect(() => { campoRef.current?.focus() }, [])

  const limpo = texto.trim()
  const podeConfirmar = !opcoes.obrigatorio || limpo.length > 0

  return (
    <Folha
      forma="centro"
      titulo={opcoes.titulo}
      onFechar={() => responder(null)}
      rodape={
        <>
          <Botao onClick={() => responder(null)}>Voltar</Botao>
          <Botao variante={opcoes.perigo ? 'perigo' : 'primario'} falta={podeConfirmar ? null : 'Escreva para continuar'} onClick={() => responder(limpo)}>
            {opcoes.confirmarRotulo}
          </Botao>
        </>
      }
    >
      {opcoes.descricao && <p className="mb-3">{opcoes.descricao}</p>}
      <Campo rotulo={opcoes.rotuloCampo}>
        {ligacao => (
          <AreaDeTexto
            {...ligacao}
            ref={campoRef}
            value={texto}
            onChange={e => setTexto(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (podeConfirmar) responder(limpo)
              }
            }}
            rows={3}
          />
        )}
      </Campo>
    </Folha>
  )
}
