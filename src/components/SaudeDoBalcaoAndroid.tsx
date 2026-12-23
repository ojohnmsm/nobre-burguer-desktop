import { useCallback, useEffect, useState } from 'react'
import type { SaudeDoBalcao } from '../android/global'
import { Botao, Interruptor } from './pecas'

/**
 * "Saúde do balcão" — o que o tablet precisa para avisar pedido com o app no
 * fundo ou a tela apagada, cada item com o estado e o botão de corrigir.
 *
 * Só existe no app Android: sem `window.cardapiaAndroid` (Electron, navegador)
 * não renderiza nada, então é seguro importar em qualquer build.
 */
export function SaudeDoBalcaoAndroid() {
  const ponte = typeof window !== 'undefined' ? window.cardapiaAndroid : undefined
  const [saude, setSaude] = useState<SaudeDoBalcao | null>(null)

  const atualizar = useCallback(async () => {
    if (!ponte) return
    setSaude(await ponte.saudeDoBalcao())
  }, [ponte])

  useEffect(() => {
    if (!ponte) return
    void Promise.resolve().then(atualizar)
    // Quem corrige um item vai para os ajustes do Android e volta: relê ao voltar.
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') void atualizar()
    }
    document.addEventListener('visibilitychange', aoVoltar)
    const intervalo = window.setInterval(() => void atualizar(), 10_000)
    return () => {
      document.removeEventListener('visibilitychange', aoVoltar)
      window.clearInterval(intervalo)
    }
  }, [ponte, atualizar])

  if (!ponte || !saude) return null

  async function depois(acao: () => Promise<unknown>) {
    await acao()
    await atualizar()
  }

  const itens: { ok: boolean; titulo: string; okTexto: string; faltaTexto: string; botao?: { rotulo: string; acao: () => Promise<unknown> } }[] = [
    {
      ok: saude.notificacoes,
      titulo: 'Notificações',
      okTexto: 'Permitidas. O pedido novo toca mesmo com o aplicativo no fundo.',
      faltaTexto: 'Bloqueadas. Com o aplicativo no fundo, pedido novo não toca.',
      botao: {
        rotulo: 'Permitir notificações',
        acao: async () => {
          const permitiu = await ponte.pedirPermissaoNotificacao()
          // Negada de vez, o Android não pergunta de novo: só pelos ajustes.
          if (!permitiu) await ponte.abrirAjustesDoApp()
        },
      },
    },
    {
      ok: saude.isentoBateria,
      titulo: 'Bateria sem restrição',
      okTexto: 'O Android não segura o Cardápia para economizar bateria.',
      faltaTexto: 'Com restrição. O Android pode parar o Cardápia para economizar bateria.',
      botao: { rotulo: 'Liberar bateria', acao: () => ponte.pedirIsencaoBateria() },
    },
    {
      ok: saude.podeTelaCheia,
      titulo: 'Acender a tela',
      okTexto: 'Pedido novo acende a tela e abre a fila.',
      faltaTexto: 'Não permitido. Com a tela apagada, o pedido só aparece como notificação.',
      botao: { rotulo: 'Abrir ajuste', acao: () => ponte.abrirAjusteTelaCheia() },
    },
    {
      ok: saude.vigiaRodando || !saude.lojaPareada,
      titulo: 'Recebendo pedidos',
      okTexto: saude.lojaPareada
        ? 'O tablet está de olho nos pedidos, mesmo com a tela apagada.'
        : 'Ligue uma loja para começar.',
      faltaTexto: saude.nativo
        ? 'Parado. Com o aplicativo no fundo, pedido novo não avisa.'
        : 'Esta versão só recebe pedido com o aplicativo aberto na tela.',
      botao: saude.nativo ? { rotulo: 'Ligar de novo', acao: () => ponte.reiniciarVigia() } : undefined,
    },
    {
      ok: saude.bluetoothPermitido && saude.bluetoothLigado,
      titulo: 'Bluetooth da impressora',
      okTexto: 'Permitido e ligado.',
      faltaTexto: !saude.bluetoothExiste
        ? 'Este tablet não tem Bluetooth.'
        : !saude.bluetoothPermitido
          ? 'Sem permissão. O Cardápia precisa de "dispositivos próximos" para imprimir.'
          : 'Desligado. Ligue o Bluetooth nas configurações rápidas do tablet.',
      botao: saude.bluetoothExiste && !saude.bluetoothPermitido
        ? {
            rotulo: 'Permitir dispositivos próximos',
            acao: async () => {
              const permitiu = await ponte.pedirPermissaoBluetooth()
              if (!permitiu) await ponte.abrirAjustesDoApp()
            },
          }
        : undefined,
    },
  ]

  const faltam = itens.filter(i => !i.ok).length

  return (
    <section className="grid gap-x-8 gap-y-3 border-t-2 border-grafite py-6 min-[900px]:grid-cols-[13rem_1fr]">
      <h2 className="text-secao font-bold">Avisar com a tela apagada</h2>
      <div className="min-w-0 space-y-5">
        <p className="font-semibold">{faltam === 0 ? 'Tudo certo neste tablet.' : faltam === 1 ? 'Falta 1 ajuste para o tablet avisar todo pedido.' : `Faltam ${faltam} ajustes para o tablet avisar todo pedido.`}</p>
        <ul className="border-t border-linha">
          {/* O que falta vem primeiro, com o botão que resolve. */}
          {[...itens].sort((a, b) => Number(a.ok) - Number(b.ok)).map((item) => (
            <li key={item.titulo} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-linha py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="font-semibold">{item.titulo}</p>
                <p className={item.ok ? 'text-grafite-medio' : 'font-semibold text-perigo'}>{item.ok ? item.okTexto : item.faltaTexto}</p>
              </div>
              {!item.ok && item.botao && <Botao onClick={() => void depois(item.botao!.acao)}>{item.botao.rotulo}</Botao>}
            </li>
          ))}
          <li>
            <Interruptor
              titulo="Manter a tela ligada"
              ajuda="A fila fica à vista o dia todo. Desligue só se o tablet não ficar na tomada."
              ligado={saude.telaLigada}
              onMudar={v => void depois(() => ponte.manterTelaLigada(v))}
            />
          </li>
        </ul>
        <div>
          <h3 className="font-semibold">Dois ajustes que só dá para fazer no tablet</h3>
          <ol className="mt-1 list-decimal space-y-2 pl-5">
            <li>
              Em Configurações, Bateria, Limites de uso em segundo plano, Aplicativos que nunca são suspensos, adicione o
              Cardápia. Sem isso, a Samsung pode parar o aplicativo mesmo com a bateria liberada aqui.
            </li>
            <li>
              Em Configurações, Segurança e privacidade, Mais configurações de segurança, ligue Fixar aplicativo. Depois, na
              tela de aplicativos recentes, toque no ícone do Cardápia e em Fixar. Assim o botão de início não tira a fila da tela.
            </li>
          </ol>
          <p className="mt-2">Deixe o tablet do balcão sem PIN nem padrão: só assim a tela acende sozinha já com a fila à vista.</p>
        </div>
      </div>
    </section>
  )
}
