import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { crmService, type DadosFechamentoVenda, type FechamentoVenda } from '@/services/crm'

const camposDoEquipamento = [
  ['nome', 'Nome do equipamento'],
  ['tipo', 'Tipo'],
  ['marca', 'Marca'],
  ['modelo', 'Modelo'],
  ['serie', 'Número de série'],
  ['local', 'Local de instalação'],
] as const

export function useFechamentoVenda(id?: string) {
  const [revisao, setRevisao] = useState(0)
  const [consulta, setConsulta] = useState<{
    id: string
    dados?: DadosFechamentoVenda
    erro?: string
  }>()
  const [formulario, setFormulario] = useState<FechamentoVenda>({})

  useEffect(() => {
    if (!id) {
      setConsulta(undefined)
      return
    }
    let ativa = true
    setConsulta({ id })
    setFormulario({})
    void crmService
      .dadosFechamento(id)
      .then((dados) => {
        if (!ativa) return
        const disponiveis = new Set(dados.equipamentos.map((item) => item.id))
        setFormulario({
          equipamentos_ids: dados.selecionados.filter((item) => disponiveis.has(item)),
        })
        setConsulta({ id, dados })
      })
      .catch((erro: unknown) => {
        if (ativa)
          setConsulta({
            id,
            erro: erro instanceof Error ? erro.message : 'Não foi possível preparar a venda.',
          })
      })
    return () => {
      ativa = false
    }
  }, [id, revisao])

  const atual = id && consulta?.id === id ? consulta : undefined
  const produtoEmDecisao = !!atual?.dados?.produtos.length
  const usarNovos =
    formulario.criar_equipamentos === true && formulario.usar_equipamentos_da_venda === true
  const servicoPronto =
    !atual?.dados?.tem_servico ||
    usarNovos ||
    (atual.dados.equipamentos.length
      ? !!formulario.equipamentos_ids?.length
      : !!formulario.novo_equipamento?.nome.trim())
  const pronto =
    !!atual?.dados &&
    (!produtoEmDecisao || formulario.criar_equipamentos !== undefined) &&
    servicoPronto
  const envio: FechamentoVenda = {
    referencia_orcamento: atual?.dados?.referencia_orcamento,
    ...(produtoEmDecisao ? { criar_equipamentos: formulario.criar_equipamentos } : {}),
    ...(atual?.dados?.tem_servico
      ? {
          equipamentos_ids: usarNovos ? [] : formulario.equipamentos_ids,
          usar_equipamentos_da_venda: usarNovos,
          ...(!usarNovos && !atual.dados.equipamentos.length
            ? { novo_equipamento: formulario.novo_equipamento }
            : {}),
        }
      : {}),
  }
  return {
    dados: atual?.dados,
    erro: atual?.erro,
    pronto,
    envio,
    formulario,
    atualizar: setFormulario,
    recarregar: () => setRevisao((valor) => valor + 1),
  }
}

export default function CamposFechamentoVenda({
  fechamento,
  ocupado,
  grupo,
}: {
  fechamento: ReturnType<typeof useFechamentoVenda>
  ocupado: boolean
  grupo: string
}) {
  const { dados, erro, formulario, atualizar, recarregar } = fechamento
  if (erro) {
    return (
      <div role="alert" className="space-y-2 rounded-lg bg-amber-950/30 p-3 text-xs text-amber-200">
        <p>{erro}</p>
        <Button type="button" size="sm" variant="outline" onClick={recarregar}>
          Tentar carregar novamente
        </Button>
      </div>
    )
  }
  if (!dados) {
    return (
      <p role="status" className="flex items-center gap-2 text-xs text-slate-300">
        <Loader2 className="h-4 w-4 animate-spin" /> Conferindo o orçamento e os equipamentos do
        cliente…
      </p>
    )
  }

  const {
    criar_equipamentos: cadastrar,
    equipamentos_ids: selecionados = [],
    novo_equipamento: novo,
    usar_equipamentos_da_venda: usarNovos,
  } = formulario
  return (
    <fieldset
      disabled={ocupado}
      className="space-y-4 rounded-lg border border-slate-700 p-3 text-xs"
    >
      {dados.produtos.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="font-semibold text-white">
            Cadastrar os equipamentos vendidos e abrir a OS de instalação?
          </legend>
          <ul className="max-h-24 list-disc space-y-1 overflow-y-auto pl-4 text-slate-300">
            {dados.produtos.map(({ indice, nome, quantidade }) => (
              <li key={indice}>
                {quantidade} × {nome}
              </li>
            ))}
          </ul>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name={grupo}
              checked={cadastrar === true}
              onChange={() => atualizar((atual) => ({ ...atual, criar_equipamentos: true }))}
            />
            Sim, cadastrar e criar OS de instalação
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name={grupo}
              checked={cadastrar === false}
              onChange={() =>
                atualizar((atual) => ({
                  ...atual,
                  criar_equipamentos: false,
                  usar_equipamentos_da_venda: false,
                }))
              }
            />
            Não, fechar sem OS de instalação
          </label>
        </fieldset>
      )}

      {dados.tem_servico && (
        <fieldset className="space-y-2">
          <legend className="font-semibold text-white">
            Em quais equipamentos o serviço será realizado?
          </legend>
          {cadastrar && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!usarNovos}
                onChange={(evento) => {
                  const marcado = evento.target.checked
                  atualizar((atual) => ({ ...atual, usar_equipamentos_da_venda: marcado }))
                }}
              />
              Usar os equipamentos desta venda
            </label>
          )}
          {!usarNovos &&
            (dados.equipamentos.length > 0 ? (
              <div className="max-h-36 space-y-1 overflow-y-auto">
                {dados.equipamentos.map((equipamento) => (
                  <label
                    key={equipamento.id}
                    className="flex items-center gap-2 rounded bg-slate-900 px-2 py-2"
                  >
                    <input
                      type="checkbox"
                      checked={selecionados.includes(equipamento.id)}
                      onChange={(evento) => {
                        const incluir = evento.target.checked
                        atualizar((atual) => {
                          const ids = atual.equipamentos_ids || []
                          return {
                            ...atual,
                            equipamentos_ids: incluir
                              ? [...ids, equipamento.id]
                              : ids.filter((id) => id !== equipamento.id),
                          }
                        })
                      }}
                    />
                    {[equipamento.nome, equipamento.codigo].filter(Boolean).join(' · ')}
                  </label>
                ))}
              </div>
            ) : (
              <>
                <p className="text-slate-300">
                  O cliente ainda não tem equipamento cadastrado. Informe o aparelho para abrir a
                  OS.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {camposDoEquipamento.map(([campo, rotulo]) => (
                    <label
                      key={campo}
                      className={campo === 'nome' ? 'col-span-2 space-y-1' : 'space-y-1'}
                    >
                      <span>
                        {rotulo}
                        {campo === 'nome' && ' (obrigatório)'}
                      </span>
                      <Input
                        value={novo?.[campo] || ''}
                        maxLength={200}
                        onChange={(evento) => {
                          const valor = evento.target.value
                          atualizar((atual) => ({
                            ...atual,
                            novo_equipamento: {
                              nome: '',
                              ...atual.novo_equipamento,
                              [campo]: valor,
                            },
                          }))
                        }}
                        className="h-8 bg-slate-900 border-slate-700 text-xs"
                      />
                    </label>
                  ))}
                </div>
              </>
            ))}
        </fieldset>
      )}

      <p className="text-slate-300">
        O pedido em aberto será enviado ao Bling da empresa da negociação.
      </p>
    </fieldset>
  )
}
