/**
 * Seletor de peça do estoque do técnico — com BUSCA.
 *
 * PROBLEMA (dono, 02/12/2026): "na seleção de itens para adicionar no serviço
 * no relatório, está a seleção somente por barra deslizante, colocar também a
 * possibilidade de pesquisar por nome como alterado em outras abas de pesquisa".
 *
 * "Barra deslizante" é o que o `<select>` nativo do celular parece: o técnico
 * rola uma lista comprida com o dedo para achar a peça. Com 20 itens no veículo
 * ainda dá; com 80, vira procura no escuro, em pé, no sol, com luva.
 *
 * SOLUÇÃO: campo de busca que filtra por NOME, CÓDIGO e TIPO, sem acento e sem
 * diferenciar maiúscula — o mesmo padrão dos seletores de cliente e de item do
 * catálogo no orçamento.
 *
 * POR QUE UM COMPONENTE: o seletor existe em dois lugares (tela de execução e
 * cartão do equipamento). Duplicar a lógica garante que um fique sem busca na
 * próxima mudança.
 */
import { useMemo, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Search, Check } from 'lucide-react'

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
function normalizar(t: string): string {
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
  rotulo = 'Item no Veículo do Técnico',
  desabilitado,
}: {
  itens: ItemEstoque[]
  valor: string
  onEscolher: (id: string) => void
  rotulo?: string
  desabilitado?: boolean
}) {
  const [busca, setBusca] = useState('')

  const filtrados = useMemo(() => {
    const q = normalizar(busca)
    if (!q) return itens
    return itens.filter((s) => {
      const c = s.expand?.catalog_item_id || {}
      return (
        normalizar(c.name || '').includes(q) ||
        normalizar(c.code || '').includes(q) ||
        normalizar(c.type || '').includes(q)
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
      <Label className="text-xs text-slate-300">{rotulo}</Label>

      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={
            escolhido
              ? (escolhido.expand?.catalog_item_id?.name || 'Peça escolhida') + ' — buscar outra...'
              : 'Buscar peça por nome ou código...'
          }
          className="pl-8 bg-slate-950 border-slate-700 text-xs text-white h-9"
        />
      </div>

      {/* Lista só quando há busca: sempre aberta vira parede de opções e o
          técnico perde o botão de finalizar no meio da tela. */}
      {busca.trim() ? (
        <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950 divide-y divide-slate-800">
          {filtrados.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-slate-500">
              Nenhuma peça com "{busca}" no seu estoque.
            </div>
          ) : (
            filtrados.map((s) => {
              const c = s.expand?.catalog_item_id || {}
              const ativo = s.id === valor
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onEscolher(s.id)
                    setBusca('')
                  }}
                  className={
                    'w-full min-h-[44px] text-left px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-900 ' +
                    (ativo ? 'bg-[#81C64D]/10' : '')
                  }
                >
                  <span className="min-w-0">
                    <span className="block text-xs text-slate-100 truncate">{c.name}</span>
                    <span className="block text-[10px] text-slate-500">
                      {c.code ? 'Cód. ' + c.code + ' · ' : ''}Saldo: {s.quantity ?? 0}{' '}
                      {c.unit || 'un'}
                    </span>
                  </span>
                  {ativo ? <Check className="w-4 h-4 text-[#81C64D] shrink-0" /> : null}
                </button>
              )
            })
          )}
        </div>
      ) : escolhido ? (
        <div className="flex items-center justify-between rounded-lg border border-[#81C64D]/40 bg-[#81C64D]/10 px-3 py-2">
          <span className="min-w-0 text-xs text-slate-100 truncate">
            {escolhido.expand?.catalog_item_id?.name}
            <span className="text-slate-400">
              {' — Saldo: '}
              {escolhido.quantity ?? 0} {escolhido.expand?.catalog_item_id?.unit || 'un'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => onEscolher('')}
            className="shrink-0 text-[10px] text-slate-400 underline hover:text-white"
          >
            Trocar
          </button>
        </div>
      ) : (
        <div className="text-[11px] text-slate-500">
          {itens.length === 0
            ? 'Seu estoque está vazio.'
            : itens.length + ' peça(s) no seu estoque — digite para buscar.'}
        </div>
      )}
    </div>
  )
}
