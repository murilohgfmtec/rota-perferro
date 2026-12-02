/**
 * Seletor de peça do estoque do técnico — BUSCA + LISTA COMPLETA.
 *
 * HISTÓRICO DO PEDIDO (02/12/2026)
 *  1) "na seleção de itens para adicionar no serviço no relatório, está a
 *     seleção somente por barra deslizante, colocar também a possibilidade de
 *     pesquisar por nome".
 *  2) Depois: "você removeu a opção de usar a seleção e deixou apenas uma aba de
 *     pesquisa. Isso é ruim, pois o técnico não consegue ver os itens que ele
 *     tem em estoque apenas se pesquisar pelo nome."
 *
 * ERRO MEU NO PASSO 1: eu troquei a lista pela busca em vez de somar as duas.
 * Quem chega na OS sem lembrar o nome da peça precisa VER o que tem no veículo;
 * quem já sabe o nome quer digitar e achar rápido. As duas coisas são o mesmo
 * trabalho — espiar o estoque e escolher.
 *
 * REGRA ATUAL
 *  - O campo de busca continua no topo (filtra na hora, sem acento/caixa).
 *  - Os itens do estoque aparecem SEMPRE, em lista rolável e compacta, com
 *    saldo. Quem não digitou nada vê tudo; quem digitou vê o filtrado.
 *  - Área de toque de 44 px por linha: é o dedo com luva, no sol, em pé.
 *
 * POR QUE UM COMPONENTE SÓ: o seletor existe em dois lugares (tela de execução
 * e cartão do equipamento). Duplicar a lógica faz um deles ficar para trás.
 */
import { useMemo, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Search, Check, Package, List } from 'lucide-react'

export type ItemEstoque = {
  id: string
  quantity?: number
  expand?: {
    catalog_item_id?: {
      id?: string
      name?: string
      code?: string
      unit?: string
      price?: number
      type?: string
    }
  }
}

/** Remove acento e caixa para comparar. */
export function normalizarTexto(t: string): string {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

export function SeletorPecaEstoque({
  itens,
  valor,
  onEscolher,
  rotulo = 'Peças no Veículo do Técnico',
  desabilitado,
}: {
  itens: ItemEstoque[]
  valor: string
  onEscolher: (id: string) => void
  rotulo?: string
  desabilitado?: boolean
}) {
  const [busca, setBusca] = useState('')

  /**
   * Filtro por nome, código e tipo. Vazio devolve TUDO — é isso que deixa o
   * técnico "ver os itens que ele tem em estoque" sem digitar.
   */
  const filtrados = useMemo(() => {
    const q = normalizarTexto(busca)
    if (!q) return itens
    return itens.filter((s) => {
      const c = s.expand?.catalog_item_id || {}
      return (
        normalizarTexto(c.name || '').includes(q) ||
        normalizarTexto(c.code || '').includes(q) ||
        normalizarTexto(c.type || '').includes(q)
      )
    })
  }, [itens, busca])

  const escolhido = itens.find((s) => s.id === valor)

  if (desabilitado) {
    return (
      <div className="space-y-1">
        <Label className="text-xs text-slate-400">{rotulo}</Label>
        <div className="text-xs text-slate-300">
          {escolhido
            ? escolhido.expand?.catalog_item_id?.name + ' — Saldo: ' + (escolhido.quantity ?? 0)
            : 'Nenhuma peça selecionada'}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs text-slate-300">{rotulo}</Label>
        <span className="text-[10px] text-slate-500">{itens.length} no estoque</span>
      </div>

      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por nome ou código (ou escolha na lista)..."
          className="pl-8 bg-slate-950 border-slate-700 text-xs text-white h-9"
        />
      </div>

      {/* LISTA SEMPRE VISÍVEL — era o que faltava. Compacta de propósito:
          rola, não empurra o resto do formulário para fora da tela. */}
      {itens.length === 0 ? (
        <div className="text-[11px] text-slate-500">
          Seu estoque está vazio — fale com o administrador.
        </div>
      ) : (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950 divide-y divide-slate-800">
          {filtrados.length === 0 ? (
            <div className="px-3 py-3 text-[11px] text-slate-500 flex items-center gap-2">
              <Package className="w-3.5 h-3.5 shrink-0" />
              Nenhuma peça com "{busca}" no seu estoque.
            </div>
          ) : (
            filtrados.map((s) => {
              const c = s.expand?.catalog_item_id || {}
              const ativo = s.id === valor
              const zerado = (s.quantity ?? 0) <= 0
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onEscolher(ativo ? '' : s.id)}
                  className={
                    'w-full min-h-[44px] text-left px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-900 ' +
                    (ativo ? 'bg-[#81C64D]/10' : '')
                  }
                >
                  <span className="min-w-0">
                    <span className="block text-xs text-slate-100 truncate">{c.name}</span>
                    <span className="block text-[10px] text-slate-500">
                      {c.code ? 'Cód. ' + c.code + ' · ' : ''}
                      <span className={zerado ? 'text-rose-400' : 'text-slate-400'}>
                        Saldo: {s.quantity ?? 0} {c.unit || 'un'}
                      </span>
                      {c.price !== undefined ? ' · R$ ' + Number(c.price).toFixed(2) : ''}
                    </span>
                  </span>
                  {ativo ? <Check className="w-4 h-4 text-[#81C64D] shrink-0" /> : null}
                </button>
              )
            })
          )}
        </div>
      )}

      {escolhido && (
        <div className="flex items-center justify-between rounded-lg border border-[#81C64D]/40 bg-[#81C64D]/10 px-3 py-2">
          <span className="min-w-0 text-xs text-slate-100 truncate">
            Selecionado: {escolhido.expand?.catalog_item_id?.name}
          </span>
          <button
            type="button"
            onClick={() => onEscolher('')}
            className="shrink-0 text-[10px] text-slate-400 underline hover:text-white"
          >
            Limpar
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * MÃO DE OBRA — serviços do catálogo, sem quantidade.
 *
 * PEDIDO DO DONO (02/12/2026): "quero que o técnico além do item, possa
 * adicionar alguma dessas mão de obra, lembrando que diferente de item serviço
 * não precisa ter quantidade pois não acaba."
 *
 * POR QUE NÃO DÁ PARA USAR O SELETOR DE PEÇA: serviço não fica em estoque, então
 * não tem saldo nem registro em `stock_items` — era exatamente por isso que
 * "MÃO DE OBRA" nunca aparecia para escolher no relatório.
 *
 * AQUI: lista os serviços do CATÁLOGO (`type = 'service'`), mostra o preço e
 * devolve o item do relatório já com `quantity: 1` e `deductedFromStock: false`.
 * Esse último campo é o que garante que nada será baixado do estoque.
 */
export function SeletorMaoDeObra({
  servicos,
  onAdicionar,
  desabilitado,
}: {
  servicos: { id: string; name: string; price?: number; unit?: string }[]
  onAdicionar: (servico: { id: string; name: string; price?: number }) => void
  desabilitado?: boolean
}) {
  const [busca, setBusca] = useState('')
  const [valor, setValor] = useState('')

  const filtrados = useMemo(() => {
    const q = normalizarTexto(busca)
    if (!q) return servicos
    return servicos.filter((s) => normalizarTexto(s.name).includes(q))
  }, [servicos, busca])

  const escolhido = servicos.find((s) => s.id === valor)

  if (desabilitado) return null

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs text-slate-300">Mão de obra para esta troca</Label>
        <span className="text-[10px] text-slate-500">{servicos.length} no catálogo</span>
      </div>

      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar mão de obra (troca de correia, inversor...)"
          className="pl-8 bg-slate-900 border-slate-700 text-xs text-white h-9"
        />
      </div>

      <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950 divide-y divide-slate-800">
        {servicos.length === 0 ? (
          <div className="px-3 py-3 text-[11px] text-slate-500 flex items-center gap-2">
            <List className="w-3.5 h-3.5 shrink-0" />
            Nenhum serviço cadastrado no catálogo.
          </div>
        ) : filtrados.length === 0 ? (
          <div className="px-3 py-3 text-[11px] text-slate-500">Nenhum serviço com "{busca}".</div>
        ) : (
          filtrados.map((s) => {
            const ativo = s.id === valor
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setValor(ativo ? '' : s.id)}
                className={
                  'w-full min-h-[44px] text-left px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-900 ' +
                  (ativo ? 'bg-[#81C64D]/10' : '')
                }
              >
                <span className="min-w-0">
                  <span className="block text-xs text-slate-100 truncate">{s.name}</span>
                  <span className="block text-[10px] text-slate-500">
                    Serviço — não baixa estoque
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-xs font-mono text-[#81C64D]">
                    R$ {(s.price || 0).toFixed(2)}
                  </span>
                  {ativo ? <Check className="w-4 h-4 text-[#81C64D] ml-auto" /> : null}
                </span>
              </button>
            )
          })
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400 truncate">
          {escolhido ? escolhido.name : 'Escolha acima para adicionar'}
        </span>
        <button
          type="button"
          disabled={!escolhido}
          onClick={() => {
            if (!escolhido) return
            onAdicionar({ id: escolhido.id, name: escolhido.name, price: escolhido.price })
            setValor('')
            setBusca('')
          }}
          className="shrink-0 text-xs font-semibold h-9 px-3 rounded-lg bg-[#81C64D] text-[#111827] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Adicionar mão de obra
        </button>
      </div>
    </div>
  )
}
