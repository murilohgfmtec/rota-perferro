import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Building2,
  Plus,
  Loader2,
  Trash2,
  Upload,
  CheckCircle2,
  AlertTriangle,
  ChevronLeft,
} from 'lucide-react'
import { toast } from 'sonner'

/**
 * Revendedores.
 *
 * Por que isso existe: o orçamento pode sair em nome de um revendedor — e nesse
 * caso leva a logo dele junto com a da Perferro. Sem o cadastro do revendedor,
 * não há logo para colocar.
 *
 * O vendedor interno não precisa de nada disso: o orçamento dele sai só com a
 * marca Perferro. O revendedor é opcional por decisão de projeto, não por
 * falta de tempo.
 */

interface RevendedorForm {
  id?: string
  nome: string
  razao_social: string
  cnpj: string
  telefone: string
  email: string
  cidade: string
  representante: string
  representante_telefone: string
  representante_email: string
  observacoes: string
  ativo: boolean
  logo: string
}

function vazio(): RevendedorForm {
  return {
    nome: '',
    razao_social: '',
    cnpj: '',
    telefone: '',
    email: '',
    cidade: '',
    representante: '',
    representante_telefone: '',
    representante_email: '',
    observacoes: '',
    ativo: true,
    logo: '',
  }
}

export default function ComercialRevendedores() {
  const navigate = useNavigate()
  const [lista, setLista] = useState<RevendedorForm[]>([])
  const [carregando, setCarregando] = useState(true)
  const [form, setForm] = useState<RevendedorForm | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [enviandoLogo, setEnviandoLogo] = useState(false)
  const inputLogo = useRef<HTMLInputElement>(null)

  const carregar = () => {
    setCarregando(true)
    pb.collection('crm_revendedores')
      .getFullList<RevendedorForm>({ sort: 'nome' })
      .then(setLista)
      .catch(() => setLista([]))
      .finally(() => setCarregando(false))
  }

  useEffect(() => {
    carregar()
  }, [])

  const salvar = async () => {
    if (!form) return
    if (!form.nome.trim()) {
      toast.error('Informe o nome do revendedor.')
      return
    }
    setSalvando(true)
    try {
      const dados = {
        nome: form.nome.trim(),
        razao_social: form.razao_social,
        cnpj: form.cnpj,
        telefone: form.telefone,
        email: form.email,
        cidade: form.cidade,
        representante: form.representante,
        representante_telefone: form.representante_telefone,
        representante_email: form.representante_email,
        observacoes: form.observacoes,
        ativo: form.ativo,
      }
      if (form.id) {
        await pb.collection('crm_revendedores').update(form.id, dados)
      } else {
        await pb.collection('crm_revendedores').create(dados)
      }
      toast.success('Revendedor salvo.')
      setForm(null)
      carregar()
    } catch (err) {
      const msg = (err as { message?: string })?.message || ''
      toast.error(
        msg.includes('403') || msg.includes('permission')
          ? 'Seu perfil não pode cadastrar revendedor. Fale com o administrador.'
          : 'Não foi possível salvar o revendedor.',
      )
    } finally {
      setSalvando(false)
    }
  }

  const enviarLogo = async (arquivos: FileList | null) => {
    if (!arquivos || !arquivos.length || !form?.id) return
    setEnviandoLogo(true)
    try {
      const fd = new FormData()
      fd.append('logo', arquivos[0])
      const atualizado = await pb.collection('crm_revendedores').update(form.id, fd)
      setForm({ ...form, logo: String(atualizado.logo || '') })
      toast.success('Logo enviada.')
      carregar()
    } catch {
      toast.error('Não foi possível enviar a logo. Use PNG ou JPG até 5 MB.')
    } finally {
      setEnviandoLogo(false)
    }
  }

  const remover = async (id: string) => {
    if (!confirm('Excluir este revendedor? Os orçamentos já emitidos não mudam.')) return
    try {
      await pb.collection('crm_revendedores').delete(id)
      toast.success('Revendedor excluído.')
      carregar()
    } catch {
      toast.error('Só o administrador pode excluir. Use "Ativo" para desativar.')
    }
  }

  const urlLogo = (r: RevendedorForm) =>
    r.logo
      ? pb.files.getURL(
          {
            id: r.id,
            collectionId: 'crm_revendedores',
            collectionName: 'crm_revendedores',
          } as never,
          r.logo,
        )
      : ''

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/comercial')}
            className="text-slate-400 h-8 w-8"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-lg font-bold text-white flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#81C64D]" />
              Revendedores
            </h1>
            <p className="text-[11px] text-slate-400">
              Cada revendedor tem a própria logo, que entra no orçamento junto com a da Perferro.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          onClick={() => setForm(vazio())}
          className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold text-[11px] h-8"
        >
          <Plus className="w-3.5 h-3.5 mr-1" /> Novo revendedor
        </Button>
      </div>

      {carregando && (
        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando...
        </div>
      )}

      {!carregando && lista.length === 0 && !form && (
        <Card className="bg-[#121926] border-slate-800 p-4 text-center space-y-2">
          <p className="text-[11px] text-slate-400">
            Nenhum revendedor cadastrado. Sem revendedor, o orçamento sai só com a marca Perferro —
            que é o caso do vendedor interno.
          </p>
          <Button
            size="sm"
            onClick={() => setForm(vazio())}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] text-[11px] h-8"
          >
            Cadastrar o primeiro
          </Button>
        </Card>
      )}

      {/* ---------- lista ---------- */}
      <div className="grid gap-2 sm:grid-cols-2">
        {lista.map((r) => (
          <Card key={r.id} className="bg-[#121926] border-slate-800 p-3 space-y-2">
            <div className="flex items-start gap-2.5">
              {r.logo ? (
                <img
                  src={urlLogo(r)}
                  alt={r.nome}
                  className="h-10 w-16 object-contain bg-slate-900 rounded border border-slate-800 shrink-0"
                />
              ) : (
                <div className="h-10 w-16 rounded border border-dashed border-slate-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold text-white truncate">{r.nome}</div>
                <div className="text-[10px] text-slate-400 truncate">
                  {[r.cidade, r.cnpj].filter(Boolean).join(' · ') || 'sem cidade/CNPJ'}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {r.representante ? `Rep.: ${r.representante}` : 'sem representante cadastrado'}
                </div>
              </div>
              <div className="flex flex-col gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setForm(r)}
                  className="text-[10px] text-[#81C64D] hover:underline"
                >
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => r.id && remover(r.id)}
                  className="text-slate-500 hover:text-rose-400"
                  aria-label="Excluir"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
            {!r.logo && (
              <p className="text-[9px] text-amber-300">
                Sem logo: o orçamento deste revendedor sai só com a Perferro.
              </p>
            )}
          </Card>
        ))}
      </div>

      {/* ---------- formulário ---------- */}
      {form && (
        <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4 space-y-3">
          <h2 className="text-xs font-bold text-white">
            {form.id ? 'Editar revendedor' : 'Novo revendedor'}
          </h2>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Nome (como aparece no orçamento)</Label>
              <Input
                value={form.nome}
                onChange={(e) => setForm({ ...form, nome: e.target.value })}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Razão social</Label>
              <Input
                value={form.razao_social}
                onChange={(e) => setForm({ ...form, razao_social: e.target.value })}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">CNPJ</Label>
              <Input
                value={form.cnpj}
                onChange={(e) => setForm({ ...form, cnpj: e.target.value })}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Cidade / UF</Label>
              <Input
                value={form.cidade}
                onChange={(e) => setForm({ ...form, cidade: e.target.value })}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Telefone</Label>
              <Input
                value={form.telefone}
                onChange={(e) => setForm({ ...form, telefone: e.target.value })}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">E-mail</Label>
              <Input
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-3 pt-1 border-t border-slate-800">
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Representante</Label>
              <Input
                value={form.representante}
                onChange={(e) => setForm({ ...form, representante: e.target.value })}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Telefone do representante</Label>
              <Input
                value={form.representante_telefone}
                onChange={(e) => setForm({ ...form, representante_telefone: e.target.value })}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">E-mail do representante</Label>
              <Input
                value={form.representante_email}
                onChange={(e) => setForm({ ...form, representante_email: e.target.value })}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
          </div>

          {/* Logo: só depois de salvar, porque precisa do id do registro. */}
          <div className="pt-1 border-t border-slate-800 space-y-1.5">
            <Label className="text-[10px] text-slate-400">Logo (vai no orçamento)</Label>
            {form.id ? (
              <div className="flex items-center gap-2 flex-wrap">
                {form.logo && (
                  <img
                    src={urlLogo(form)}
                    alt="logo"
                    className="h-10 w-16 object-contain bg-white rounded border border-slate-700"
                  />
                )}
                <input
                  ref={inputLogo}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => enviarLogo(e.target.files)}
                  className="hidden"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => inputLogo.current?.click()}
                  disabled={enviandoLogo}
                  className="border-slate-700 bg-slate-900 text-slate-300 text-[10px] h-7"
                >
                  {enviandoLogo ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <>
                      <Upload className="w-3 h-3 mr-1" />
                      {form.logo ? 'Trocar logo' : 'Enviar logo'}
                    </>
                  )}
                </Button>
                <span className="text-[9px] text-slate-500">
                  PNG com fundo transparente fica melhor
                </span>
              </div>
            ) : (
              <p className="text-[10px] text-amber-300">
                Salve o revendedor primeiro para poder enviar a logo.
              </p>
            )}
          </div>

          <div className="space-y-1">
            <Label className="text-[10px] text-slate-400">Observações</Label>
            <Textarea
              value={form.observacoes}
              onChange={(e) => setForm({ ...form, observacoes: e.target.value })}
              rows={2}
              className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
            />
          </div>

          <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={form.ativo}
              onChange={(e) => setForm({ ...form, ativo: e.target.checked })}
              className="accent-[#81C64D]"
            />
            Ativo (aparece na lista de orçamento)
          </label>

          <div className="flex gap-2">
            <Button
              onClick={salvar}
              disabled={salvando}
              className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold text-xs h-8"
            >
              {salvando ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
              )}
              Salvar
            </Button>
            <Button
              variant="ghost"
              onClick={() => setForm(null)}
              className="text-slate-400 text-xs h-8"
            >
              Cancelar
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}
