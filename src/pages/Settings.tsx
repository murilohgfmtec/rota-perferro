import { useEffect, useState } from 'react'
import type {
  QuestionType,
  QuestionnaireQuestion,
  QuestionnaireTemplate,
  QuestionnaireTarget,
} from '@/types/database'
import { ALLOWED_EQUIPMENT_TYPES } from '@/types/database'
import {
  questionnaireService,
  SERVICE_TYPE_OPTIONS,
  QUESTION_TYPE_OPTIONS,
  QUESTIONNAIRE_TARGET_OPTIONS,
} from '@/services/questionnaire'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Settings as SettingsIcon,
  Plus,
  Trash2,
  Pencil,
  Copy,
  ClipboardList,
  Loader2,
  Save,
  X,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import UserManagementSection from '@/components/UserManagementSection'
import { useAuth } from '@/contexts/AuthContext'
import pb from '@/lib/pocketbase/client'

const CONTAS_BLING = [
  { nome: 'Perferro', rota: '/backend/v1/bling/autorizar' },
  { nome: 'GF', rota: '/backend/v1/bling/gf/autorizar' },
] as const

function ReautorizacaoBling() {
  const [contaEmAutorizacao, setContaEmAutorizacao] = useState<string | null>(null)

  async function autorizar(conta: (typeof CONTAS_BLING)[number]) {
    setContaEmAutorizacao(conta.nome)
    try {
      const resposta = await pb.send<{ url_autorizacao?: string }>(conta.rota, { method: 'GET' })
      const destino = new URL(resposta.url_autorizacao ?? '')
      if (
        destino.origin !== 'https://www.bling.com.br' ||
        destino.pathname !== '/Api/v3/oauth/authorize'
      ) {
        toast.error('O endereço de autorização do Bling é inválido.')
        setContaEmAutorizacao(null)
        return
      }
      window.location.assign(destino.href)
    } catch {
      toast.error(
        `Não foi possível abrir a autorização do Bling ${conta.nome}. Entre como administrador e tente novamente.`,
      )
      setContaEmAutorizacao(null)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-[#121926] p-4 space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-white">Integração com o Bling</h2>
        <p className="mt-1 text-xs text-slate-400">
          Abra a autorização e confira a conta conectada no Bling antes de confirmar.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {CONTAS_BLING.map((conta) => (
          <Button
            key={conta.nome}
            type="button"
            variant="outline"
            className="bg-slate-900 border-slate-700 text-slate-100"
            disabled={contaEmAutorizacao !== null}
            onClick={() => void autorizar(conta)}
          >
            {contaEmAutorizacao === conta.nome && <Loader2 className="animate-spin" />}
            Reautorizar Bling {conta.nome}
          </Button>
        ))}
      </div>
    </section>
  )
}

const EMPTY_FORM = {
  id: '',
  name: '',
  target: 'execution' as QuestionnaireTarget,
  service_type: '*',
  equipment_type: '*',
  active: true,
  questions: [] as QuestionnaireQuestion[],
}

function serviceTypeLabel(value?: string): string {
  const found = SERVICE_TYPE_OPTIONS.find((o) => o.value === value)
  if (value === '*') return 'Todos os serviços'
  return found?.label || value || '—'
}

function equipmentTypeLabel(value?: string): string {
  if (!value || value === '*') return 'Todos os equipamentos'
  return value
}

function questionTypeLabel(type?: string): string {
  return QUESTION_TYPE_OPTIONS.find((o) => o.value === type)?.label || type || 'Texto'
}

export default function Settings() {
  // Aba inicial: quem tem controle de acesso começa em Usuários; quem só tem
  // questionário começa direto nos checklists. Sem isso, o vendedor abriria a
  // tela numa aba que não pode ver.
  const { canView: podeVer } = useAuth()
  const podeAcesso = podeVer('settings')
  const [activeTab, setActiveTab] = useState<'users' | 'questionnaires'>(
    podeAcesso ? 'users' : 'questionnaires',
  )
  const [templates, setTemplates] = useState<QuestionnaireTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<typeof EMPTY_FORM | null>(null)

  useEffect(() => {
    load()
  }, [])

  const load = async () => {
    try {
      setLoading(true)
      setTemplates(await questionnaireService.getAll())
    } catch (err) {
      console.error(err)
      toast.error('Erro ao carregar questionários.')
    } finally {
      setLoading(false)
    }
  }

  const startCreate = () => setForm({ ...EMPTY_FORM, questions: [newQuestion('check')] })

  const startEdit = (t: QuestionnaireTemplate) =>
    setForm({
      id: t.id,
      name: t.name,
      target: (t.target as QuestionnaireTarget) || 'execution',
      service_type: t.service_type || '*',
      equipment_type: t.equipment_type || '*',
      active: t.active !== false,
      questions: (t.questions && t.questions.length > 0 ? t.questions : [newQuestion('check')]).map(
        (q) => ({ ...q, options: q.options ? [...q.options] : undefined }),
      ),
    })

  const handleSave = async () => {
    if (!form) return
    if (!form.name.trim()) {
      toast.error('Dê um nome ao questionário.')
      return
    }
    const validQuestions = form.questions.filter((q) => q.question.trim())
    if (validQuestions.length === 0) {
      toast.error('Adicione pelo menos uma pergunta com texto preenchido.')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        target: form.target,
        service_type: form.service_type,
        equipment_type: form.target === 'preparation' ? '*' : form.equipment_type,
        active: form.active,
        questions: validQuestions.map((q) => ({
          ...q,
          options:
            q.type === 'single' || q.type === 'multiple'
              ? (q.options || []).filter((o) => o.trim())
              : undefined,
        })),
      }
      if (form.id) {
        await questionnaireService.update(form.id, payload)
        toast.success('Questionário atualizado!')
      } else {
        await questionnaireService.create(payload)
        toast.success('Questionário criado! Ele já vale para as próximas execuções.')
      }
      setForm(null)
      await load()
    } catch (err) {
      console.error(err)
      toast.error('Erro ao salvar o questionário.')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (t: QuestionnaireTemplate) => {
    try {
      await questionnaireService.update(t.id, { active: t.active === false })
      await load()
      toast.success(t.active === false ? 'Questionário ativado.' : 'Questionário desativado.')
    } catch {
      toast.error('Erro ao alterar o questionário.')
    }
  }

  const handleDelete = async (t: QuestionnaireTemplate) => {
    if (!confirm(`Excluir o questionário "${t.name}"? Esta ação não pode ser desfeita.`)) return
    try {
      await questionnaireService.remove(t.id)
      await load()
      toast.success('Questionário excluído.')
    } catch {
      toast.error('Erro ao excluir o questionário.')
    }
  }

  const handleDuplicate = (t: QuestionnaireTemplate) => {
    setForm({
      id: '',
      name: `${t.name} (cópia)`,
      target: (t.target as QuestionnaireTarget) || 'execution',
      service_type: t.service_type || '*',
      equipment_type: t.equipment_type || '*',
      active: t.active !== false,
      questions: (t.questions || []).map((q) => ({
        ...q,
        options: q.options ? [...q.options] : [],
      })),
    })
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
            <SettingsIcon className="w-6 h-6 text-[#81C64D]" />
            Configurações & Acessos
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Gestão de logins e permissões de acesso, além de questionários de checklist para ordens
            de serviço.
          </p>
        </div>
        {activeTab === 'questionnaires' && (
          <Button
            onClick={startCreate}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 shadow-md shadow-[#81C64D]/20 w-fit"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Novo Questionário
          </Button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
        {/* A aba de usuários só existe para quem tem `settings`. O vendedor
            tem apenas questionário — e a aba escondida é o que impede que ele
            alcance a lista de usuários, mesmo sabendo o caminho. */}
        {podeAcesso && (
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              activeTab === 'users'
                ? 'bg-[#81C64D] text-[#111827]'
                : 'text-slate-400 hover:text-white bg-slate-900/60'
            }`}
          >
            <Users className="w-4 h-4" />
            Usuários & Controle de Acesso
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('questionnaires')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeTab === 'questionnaires'
              ? 'bg-[#81C64D] text-[#111827]'
              : 'text-slate-400 hover:text-white bg-slate-900/60'
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          Checklists & Questionários
        </button>
      </div>

      {/* Users Tab Content */}
      {activeTab === 'users' && podeAcesso && (
        <>
          <ReautorizacaoBling />
          <UserManagementSection />
        </>
      )}

      {/* Questionnaires Tab Content */}
      {activeTab === 'questionnaires' && (
        <div className="space-y-6">
          {/* Editor */}
          {form && (
            <div className="bg-[#121926] border border-slate-800 rounded-2xl p-5 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-[#81C64D]" />
                  {form.id ? 'Editar Questionário' : 'Novo Questionário'}
                </h2>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setForm(null)}
                  className="h-8 w-8 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs text-slate-300">Nome do questionário</Label>
                  <Input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Ex: Preparação para Trabalho em Altura / Checklist Portátil"
                    className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Momento de aplicação</Label>
                  <select
                    value={form.target}
                    onChange={(e) =>
                      setForm({ ...form, target: e.target.value as QuestionnaireTarget })
                    }
                    className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 h-9 focus:outline-none focus:border-[#81C64D]"
                  >
                    {QUESTIONNAIRE_TARGET_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Tipo de serviço</Label>
                  <select
                    value={form.service_type}
                    onChange={(e) => setForm({ ...form, service_type: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 h-9 focus:outline-none focus:border-[#81C64D]"
                  >
                    {SERVICE_TYPE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                {form.target === 'execution' && (
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label className="text-xs text-slate-300">Tipo de equipamento</Label>
                    <select
                      value={form.equipment_type}
                      onChange={(e) => setForm({ ...form, equipment_type: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 h-9 focus:outline-none focus:border-[#81C64D]"
                    >
                      <option value="*">Todos os tipos de equipamento</option>
                      {ALLOWED_EQUIPMENT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <p className="text-[10px] text-slate-400">
                      O técnico responderá este questionário específico no cartão de cada aparelho
                      desse tipo.
                    </p>
                  </div>
                )}
                {form.target === 'preparation' && (
                  <div className="sm:col-span-2 rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-200 flex items-center gap-2">
                    <span className="font-bold text-amber-400">Atenção:</span>
                    <span>
                      Este questionário será exigido obrigatoriamente do técnico no momento de
                      clicar em "Iniciar OS", junto com pelo menos uma foto comprobatória de
                      preparação do local e EPIs.
                    </span>
                  </div>
                )}
              </div>

              {/* Questions */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-slate-300">Perguntas</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setForm({ ...form, questions: [...form.questions, newQuestion('text')] })
                    }
                    className="border-slate-700 bg-slate-800 text-slate-200 text-xs h-8"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Adicionar Pergunta
                  </Button>
                </div>

                {form.questions.map((q, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-900/60 border border-slate-800 rounded-xl p-3.5 space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-400 w-6 shrink-0">
                        {idx + 1}.
                      </span>
                      <Input
                        value={q.question}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            questions: form.questions.map((qq, i) =>
                              i === idx ? { ...qq, question: e.target.value } : qq,
                            ),
                          })
                        }
                        placeholder="Ex: Vazão do climatizador (m³/h)"
                        className="bg-slate-950 border-slate-700 text-xs text-slate-200 h-9"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setForm({
                            ...form,
                            questions: form.questions.filter((_, i) => i !== idx),
                          })
                        }
                        className="h-8 w-8 shrink-0 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:pl-8">
                      <div className="space-y-1">
                        <Label className="text-[11px] text-slate-400">Tipo de resposta</Label>
                        <select
                          value={q.type}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              questions: form.questions.map((qq, i) =>
                                i === idx ? { ...qq, type: e.target.value as QuestionType } : qq,
                              ),
                            })
                          }
                          className="w-full bg-slate-950 border border-slate-700 text-xs rounded-lg px-2.5 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                        >
                          {QUESTION_TYPE_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {(q.type === 'single' || q.type === 'multiple') && (
                        <div className="space-y-1 sm:col-span-2">
                          <Label className="text-[11px] text-slate-400">
                            Opções (uma por linha)
                          </Label>
                          <textarea
                            rows={2}
                            value={(q.options || []).join('\n')}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                questions: form.questions.map((qq, i) =>
                                  i === idx ? { ...qq, options: e.target.value.split('\n') } : qq,
                                ),
                              })
                            }
                            placeholder={'Opção A\nOpção B'}
                            className="w-full bg-slate-950 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 resize-none focus:outline-none focus:border-[#81C64D]"
                          />
                        </div>
                      )}

                      <label className="flex items-center gap-2 text-xs text-slate-300 sm:col-span-1 self-end pb-1">
                        <input
                          type="checkbox"
                          checked={q.required === true}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              questions: form.questions.map((qq, i) =>
                                i === idx ? { ...qq, required: e.target.checked } : qq,
                              ),
                            })
                          }
                          className="accent-[#81C64D]"
                        />
                        Resposta obrigatória
                      </label>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setForm({ ...form, active: e.target.checked })}
                    className="accent-[#81C64D]"
                  />
                  Questionário ativo (usado na execução das OS)
                </label>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() => setForm(null)}
                    className="border-slate-700 bg-slate-800 text-slate-200 text-xs h-9"
                  >
                    Cancelar
                  </Button>
                  <Button
                    onClick={handleSave}
                    disabled={saving}
                    className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9"
                  >
                    {saving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Save className="w-4 h-4 mr-1.5" />
                    )}
                    Salvar Questionário
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* List */}
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                Questionários cadastrados
              </h2>
              <span className="text-[11px] text-slate-400">
                O técnico responde este questionário ao executar a OS
              </span>
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-8 text-slate-400 text-xs">
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                Carregando questionários...
              </div>
            ) : templates.length === 0 ? (
              <div className="text-center py-8 border border-dashed border-slate-800 rounded-xl text-xs text-slate-500">
                Nenhum questionário personalizado ainda. A execução das OS usa o checklist padrão
                evaporativo até que um questionário seja criado aqui.
              </div>
            ) : (
              <div className="space-y-2">
                {templates.map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900/60 border border-slate-800"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-white">{t.name}</span>
                        <span
                          className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${
                            t.active !== false
                              ? 'bg-[#81C64D]/20 text-[#81C64D]'
                              : 'bg-slate-700/40 text-slate-400'
                          }`}
                        >
                          {t.active !== false ? 'ATIVO' : 'INATIVO'}
                        </span>
                        <span
                          className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${
                            t.target === 'preparation'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {t.target === 'preparation'
                            ? 'PREPARAÇÃO (AO INICIAR)'
                            : 'EXECUÇÃO (POR APARELHO)'}
                        </span>
                        <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-[#314366] text-slate-200">
                          {serviceTypeLabel(t.service_type)}
                        </span>
                        {t.target !== 'preparation' && (
                          <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-300">
                            {equipmentTypeLabel(t.equipment_type)}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        {(t.questions || []).length} pergunta(s) —{' '}
                        {(t.questions || [])
                          .slice(0, 3)
                          .map((q) => q.question)
                          .join(' | ')}
                        {(t.questions || []).length > 3 ? '...' : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleToggleActive(t)}
                        className="text-xs text-slate-300 hover:text-white h-9 min-h-[36px] px-3"
                      >
                        {t.active !== false ? 'Desativar' : 'Ativar'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDuplicate(t)}
                        title="Duplicar"
                        className="h-8 w-8 text-slate-400 hover:text-white"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => startEdit(t)}
                        className="text-[11px] text-[#81C64D] hover:text-[#81C64D] h-8"
                      >
                        <Pencil className="w-3.5 h-3.5 mr-1" />
                        Editar
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(t)}
                        title="Excluir"
                        className="h-8 w-8 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function newQuestion(type: QuestionType): QuestionnaireQuestion {
  return {
    question: '',
    type,
    options: type === 'single' || type === 'multiple' ? [''] : undefined,
    required: false,
  }
}
