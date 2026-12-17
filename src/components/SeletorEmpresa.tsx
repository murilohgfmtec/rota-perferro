import { useState } from 'react'
import { Building2, Check, ChevronDown } from 'lucide-react'
import { useEmpresa, corDaEmpresa } from '@/contexts/EmpresaContext'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/**
 * SELETOR DE EMPRESA — "de quem é este pedido/OS".
 *
 * CONTEXTO (dono, 17/12/2026): quer escolher de forma fácil em qual CNPJ o
 * pedido ou a OS entra.
 *
 * ---------------------------------------------------------------------------
 * AS TRÊS DECISÕES QUE FAZEM ESTE SELETOR FUNCIONAR
 *
 * 1) MOSTRA O CNPJ, NÃO SÓ O NOME.
 *    As duas GF têm o mesmo nome fantasia — "CLIMATIZADORES PERFERRO", segundo o
 *    cartão CNPJ que o dono mandou. Quem lê "Perferro" no botão não sabe se está
 *    na matriz do Paraná ou na filial de Mato Grosso. Com o CNPJ e a cidade à
 *    vista, a escolha errada fica evidente antes de virar pedido.
 *
 * 2) A EMPRESA ATIVA APARECE EM TODA TELA.
 *    O botão fica no cabeçalho, sempre visível, com a cor do estabelecimento.
 *    O risco real não é o usuário não saber escolher — é ele esquecer que trocou
 *    ou que não trocou. Cor + nome fixo na tela resolve isso sem precisar abrir
 *    menu.
 *
 * 3) NOME ANTES DO CNPJ NA LISTA, COR NA BORDA.
 *    Ao abrir, ele reconhece pela cor e confirma pelo CNPJ. Ler 14 dígitos em
 *    três linhas parecidas é lento; ver a cor e conferir a cidade é rápido.
 * ---------------------------------------------------------------------------
 */

type Props = {
  /** `escuro` para o menu lateral (fundo #121926) e claro para o conteúdo. */
  variante?: 'escuro' | 'claro'
  /** No celular o espaço é curto: esconde o CNPJ e mantém o apelido. */
  compacto?: boolean
}

export default function SeletorEmpresa({ variante = 'escuro', compacto = false }: Props) {
  const { empresas, empresa, trocar, carregando } = useEmpresa()
  const [aberto, setAberto] = useState(false)
  const cor = corDaEmpresa(empresa?.cor)

  // Com uma empresa só não há o que escolher: mostrar um menu de um item é
  // ruído. Mas NÃO escondo o nome — o usuário precisa saber em qual CNPJ está.
  const soUma = empresas.length <= 1

  const cnpjBonito = (cnpj?: string) => {
    const d = String(cnpj || '').replace(/[^0-9]/g, '')
    if (d.length !== 14) return String(cnpj || '')
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
  }

  if (carregando) {
    return (
      <div
        className={`h-9 rounded-lg border animate-pulse ${
          variante === 'escuro'
            ? 'border-slate-800 bg-slate-900/60'
            : 'border-slate-200 bg-slate-100'
        }`}
      />
    )
  }

  return (
    <DropdownMenu open={aberto} onOpenChange={setAberto}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={soUma}
          aria-label={`Empresa ativa: ${empresa?.apelido || 'nenhuma'}. Toque para trocar.`}
          className={`w-full flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
            variante === 'escuro'
              ? 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
              : 'bg-white border-slate-200 hover:border-slate-300'
          } ${soUma ? 'cursor-default opacity-90' : 'cursor-pointer'}`}
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${cor.ponto}`} aria-hidden="true" />
          <Building2
            className={`w-3.5 h-3.5 shrink-0 ${
              variante === 'escuro' ? 'text-slate-400' : 'text-slate-500'
            }`}
          />
          <span className="min-w-0 flex-1">
            <span
              className={`block text-[11px] font-semibold leading-tight truncate ${
                variante === 'escuro' ? 'text-white' : 'text-slate-900'
              }`}
            >
              {empresa?.apelido || empresa?.nome_fantasia || 'Empresa'}
            </span>
            {!compacto && (
              <span
                className={`block text-[9px] leading-tight truncate ${
                  variante === 'escuro' ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                {cnpjBonito(empresa?.cnpj)}
                {empresa?.uf ? ` · ${empresa.uf}` : ''}
              </span>
            )}
          </span>
          {!soUma && (
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                aberto ? 'rotate-180' : ''
              } ${variante === 'escuro' ? 'text-slate-400' : 'text-slate-500'}`}
            />
          )}
        </button>
      </DropdownMenuTrigger>

      {!soUma && (
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
            Emitir documentos no CNPJ de:
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {empresas.map((e) => {
            const c = corDaEmpresa(e.cor)
            const ativo = e.id === empresa?.id
            return (
              <DropdownMenuItem
                key={e.id}
                onSelect={() => trocar(e.id)}
                className="flex items-start gap-2.5 py-2.5 cursor-pointer"
              >
                <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${c.ponto}`} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold truncate text-foreground">
                      {e.apelido || e.nome_fantasia}
                    </span>
                    {ativo && <Check className="w-3 h-3 text-emerald-600 shrink-0" />}
                  </span>
                  <span className="block text-[10px] text-muted-foreground leading-tight">
                    {cnpjBonito(e.cnpj)}
                  </span>
                  {(e.cidade || e.uf) && (
                    <span className="block text-[10px] text-muted-foreground leading-tight">
                      {[e.cidade, e.uf].filter(Boolean).join('/')}
                    </span>
                  )}
                </span>
              </DropdownMenuItem>
            )
          })}
          <DropdownMenuSeparator />
          <div className="px-2 py-1.5 text-[10px] leading-snug text-muted-foreground">
            Vale para OS, orçamento, pedido e cadastro até você trocar de novo.
          </div>
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  )
}
