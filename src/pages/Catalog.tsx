import React, { useEffect, useState } from 'react'
import { catalogService } from '@/services/catalog'
import type { CatalogItem, CatalogItemType } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Plus,
  Search,
  Trash2,
  Edit,
  Power,
  PowerOff,
  AlertTriangle,
  Loader2,
  ImagePlus,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import { useAuth } from '@/contexts/AuthContext'

export default function Catalog() {
  const { canCreate, canEdit, canDelete } = useAuth()
  const canCreateCatalog = canCreate('catalog')
  const canEditCatalog = canEdit('catalog')
  const canDeleteCatalog = canDelete('catalog')

  const [items, setItems] = useState<CatalogItem[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('active')

  // Modal criar/editar (mesmo formulário; editingId null = criação)
  const [showModal, setShowModal] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState<CatalogItemType>('part')
  const [code, setCode] = useState('')
  const [unit, setUnit] = useState('un')
  const [price, setPrice] = useState<number>(0)
  const [costPrice, setCostPrice] = useState<number>(0)
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)

  // Imagem do item — nomes de arquivo que o PocketBase gravou no campo `fotos`.
  const [fotosAtuais, setFotosAtuais] = useState<string[]>([])
  const [salvandoImagem, setSalvandoImagem] = useState(false)
  const [erroImagem, setErroImagem] = useState('')

  // Confirmações (excluir / desativar)
  const [confirmDelete, setConfirmDelete] = useState<CatalogItem | null>(null)
  const [usage, setUsage] = useState<{ stock: number; reports: number; total: number } | null>(null)
  const [checkingUsage, setCheckingUsage] = useState(false)
  const [working, setWorking] = useState(false)

  const loadData = async () => {
    try {
      setLoading(true)
      const data = await catalogService.getAll()
      setItems(data)
    } catch (err) {
      toast.error('Erro ao carregar catálogo.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const resetForm = () => {
    setEditingId(null)
    setName('')
    setType('part')
    setCode('')
    setUnit('un')
    setPrice(0)
    setCostPrice(0)
    setDescription('')
    setFotosAtuais([])
    setErroImagem('')
  }

  const openCreate = () => {
    resetForm()
    setShowModal(true)
  }

  const openEdit = (item: CatalogItem) => {
    if (!canEditCatalog) {
      toast.error('Você não tem permissão para editar o catálogo.')
      return
    }
    setEditingId(item.id)
    setName(item.name || '')
    setType(item.type || 'part')
    setCode(item.code || '')
    setUnit(item.unit || 'un')
    setPrice(Number(item.price) || 0)
    setCostPrice(Number(item.cost_price) || 0)
    setDescription(item.description || '')
    setFotosAtuais(item.fotos || [])
    setErroImagem('')
    setShowModal(true)
  }

  /**
   * Envio e remoção da imagem do item.
   *
   * Valido o tamanho antes de mandar: o limite do campo é 5 MB e o erro do
   * servidor chega como mensagem genérica — melhor avisar direto qual arquivo
   * é grande do que fazer a pessoa adivinhar.
   */
  const enviarImagens = async (arquivos: FileList | null) => {
    if (!arquivos || !arquivos.length || !editingId) return
    setErroImagem('')

    const lista = Array.from(arquivos)
    const grande = lista.find((f) => f.size > 5 * 1024 * 1024)
    if (grande) {
      setErroImagem(`"${grande.name}" passa de 5 MB. Reduza a imagem antes de enviar.`)
      return
    }
    const total = fotosAtuais.length + lista.length
    if (total > 6) {
      setErroImagem(
        `O item já tem ${fotosAtuais.length} imagem(ns) e o limite é 6. Remova alguma antes.`,
      )
      return
    }

    setSalvandoImagem(true)
    try {
      const atualizado = await catalogService.adicionarFotos(editingId, lista)
      setFotosAtuais(atualizado.fotos || [])
      toast.success('Imagem adicionada.')
      loadData()
    } catch {
      setErroImagem('Não foi possível enviar a imagem. Tente de novo.')
    } finally {
      setSalvandoImagem(false)
    }
  }

  const removerImagem = async (arquivo: string) => {
    if (!editingId) return
    setSalvandoImagem(true)
    setErroImagem('')
    try {
      const atualizado = await catalogService.removerFoto(editingId, arquivo)
      setFotosAtuais(atualizado.fotos || [])
      toast.success('Imagem removida.')
      loadData()
    } catch {
      setErroImagem('Não foi possível remover a imagem. Tente de novo.')
    } finally {
      setSalvandoImagem(false)
    }
  }

  const handleSubmitItem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingId && !canCreateCatalog) {
      toast.error(
        'Apenas administradores ou usuários com permissão de cadastro podem adicionar itens ao catálogo.',
      )
      return
    }
    if (editingId && !canEditCatalog) {
      toast.error('Você não tem permissão para editar o catálogo.')
      return
    }
    if (!name.trim()) return

    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        type,
        code: code.trim(),
        unit: unit.trim() || 'un',
        price: Number(price) || 0,
        cost_price: Number(costPrice) || 0,
        description: description.trim(),
      }

      if (editingId) {
        await catalogService.update(editingId, payload)
        toast.success('Item atualizado com sucesso!')
      } else {
        await catalogService.create({ ...payload, active: true })
        toast.success('Item cadastrado no catálogo com sucesso!')
      }

      setShowModal(false)
      resetForm()
      loadData()
    } catch (err) {
      toast.error(editingId ? 'Erro ao atualizar item.' : 'Erro ao salvar item.')
    } finally {
      setSaving(false)
    }
  }

  /** Abre a confirmação de exclusão e consulta os vínculos antes */
  const openDelete = async (item: CatalogItem) => {
    if (!canDeleteCatalog) {
      toast.error('Você não tem permissão para excluir itens do catálogo.')
      return
    }
    setConfirmDelete(item)
    setUsage(null)
    setCheckingUsage(true)
    try {
      const result = await catalogService.getUsage(item.id)
      setUsage(result)
    } catch (err) {
      setUsage({ stock: 0, reports: 0, total: 0 })
    } finally {
      setCheckingUsage(false)
    }
  }

  const handleDelete = async () => {
    if (!confirmDelete) return
    setWorking(true)
    try {
      await catalogService.delete(confirmDelete.id)
      toast.success('Item excluído do catálogo.')
      setConfirmDelete(null)
      setUsage(null)
      loadData()
    } catch (err) {
      toast.error('Erro ao excluir item. Use "Desativar" para manter o histórico.')
    } finally {
      setWorking(false)
    }
  }

  const handleToggleActive = async (item: CatalogItem) => {
    if (!canEditCatalog) {
      toast.error('Você não tem permissão para alterar o catálogo.')
      return
    }
    setWorking(true)
    try {
      const nextActive = item.active === false
      await catalogService.setActive(item.id, nextActive)
      toast.success(nextActive ? 'Item reativado.' : 'Item desativado.')
      setConfirmDelete(null)
      loadData()
    } catch (err) {
      toast.error('Erro ao alterar situação do item.')
    } finally {
      setWorking(false)
    }
  }

  const filtered = items.filter((item) => {
    const isActive = item.active !== false
    if (statusFilter === 'active' && !isActive) return false
    if (statusFilter === 'inactive' && isActive) return false
    if (typeFilter !== 'all' && item.type !== typeFilter) return false
    if (search.trim()) {
      const q = search.toLowerCase()
      return (
        item.name.toLowerCase().includes(q) ||
        item.code?.toLowerCase().includes(q) ||
        item.description?.toLowerCase().includes(q)
      )
    }
    return true
  })

  const typeLabel = (t: CatalogItemType) =>
    t === 'service' ? 'Serviço' : t === 'part' ? 'Peça' : 'Produto'

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Catálogo & Lista de Preços
          </h1>
        </div>

        {canCreateCatalog && (
          <Button
            onClick={openCreate}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Novo Item de Catálogo
          </Button>
        )}
      </div>

      {/* Filter and search */}
      <div className="bg-[#121926] border border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col md:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Buscar item por nome ou código..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-slate-900 border-slate-700 text-xs text-slate-200 placeholder:text-slate-500 h-11"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
          >
            <option value="active">Ativos</option>
            <option value="inactive">Inativos</option>
            <option value="all">Todos</option>
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
          >
            <option value="all">Todos os Tipos</option>
            <option value="part">Peças de Reposição</option>
            <option value="product">Produtos / Equipamentos</option>
            <option value="service">Serviços / Mão de Obra</option>
          </select>
        </div>
      </div>

      {/* Modal criar/editar */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-base font-bold text-white">
              {editingId ? 'Editar Item do Catálogo' : 'Cadastrar Item no Catálogo'}
            </h2>

            <form onSubmit={handleSubmitItem} className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs text-slate-300">
                  Nome do Item <span className="text-[#81C64D]">*</span>
                </Label>
                <Input
                  required
                  placeholder="Ex: Painel Evaporativo (Colméia) Celdek 7090"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Tipo</Label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as CatalogItemType)}
                    className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                  >
                    <option value="part">Peça de Reposição</option>
                    <option value="product">Produto / Insumo</option>
                    <option value="service">Serviço / Mão de Obra</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Código / SKU</Label>
                  <Input
                    placeholder="Ex: PEC-042"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Unidade</Label>
                  <Input
                    placeholder="un, kg, m, serv"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Preço Venda (R$)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={price}
                    onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Custo (R$)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={costPrice}
                    onChange={(e) => setCostPrice(parseFloat(e.target.value) || 0)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Descrição / Aplicação</Label>
                <Input
                  placeholder="Aplicação técnica e compatibilidade..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              {/*
                IMAGEM DO ITEM — pedido do dono em 27/11/2026.
                O campo já existia no banco e a foto já saía no orçamento em
                PDF; o que faltava era a tela deixar enviar e remover.

                Imagens só depois de salvar: o PocketBase grava arquivo em um
                registro que já existe. No cadastro novo, salvo primeiro e
                reabro em edição com o recado na tela.
              */}
              {editingId ? (
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">
                    Imagem do item
                    <span className="ml-1 text-slate-500 font-normal">
                      (até 6 · JPG, PNG ou WebP · vai no orçamento em PDF)
                    </span>
                  </Label>

                  {fotosAtuais.length > 0 && (
                    <div className="grid grid-cols-3 gap-2">
                      {fotosAtuais.map((arq) => (
                        <div
                          key={arq}
                          className="relative group rounded-lg overflow-hidden border border-slate-700 bg-slate-900"
                        >
                          <img
                            src={catalogService.urlDaFoto({ id: editingId } as CatalogItem, arq)}
                            alt="Imagem do item"
                            className="w-full h-20 object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => removerImagem(arq)}
                            disabled={salvandoImagem}
                            className="absolute top-1 right-1 bg-black/70 hover:bg-rose-600 text-white rounded-full p-1"
                            aria-label="Remover imagem"
                            title="Remover imagem"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <label className="flex items-center justify-center gap-1.5 h-9 rounded-lg border border-dashed border-slate-600 hover:border-[#81C64D] cursor-pointer text-xs text-slate-300">
                    {salvandoImagem ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Enviando...
                      </>
                    ) : (
                      <>
                        <ImagePlus className="w-3.5 h-3.5" />
                        {fotosAtuais.length ? 'Adicionar outra imagem' : 'Adicionar imagem'}
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      disabled={salvandoImagem}
                      onChange={(e) => enviarImagens(e.target.files)}
                      className="hidden"
                    />
                  </label>

                  {erroImagem && <p className="text-[10px] text-rose-400">{erroImagem}</p>}
                </div>
              ) : (
                <p className="text-[10px] text-slate-500 bg-slate-900/60 border border-slate-800 rounded-lg px-2 py-1.5">
                  A imagem é adicionada depois de salvar: salve o item e abra em &quot;Editar&quot;
                  para enviar a foto.
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setShowModal(false)
                    resetForm()
                  }}
                  className="text-slate-400 hover:text-white text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-5"
                >
                  {saving ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Salvar Item'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmação de exclusão */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
              Excluir item do catálogo
            </h2>

            <p className="text-xs text-slate-300 leading-relaxed">
              Item: <strong className="text-white">{confirmDelete.name}</strong>
              {confirmDelete.code ? (
                <span className="text-slate-400"> ({confirmDelete.code})</span>
              ) : null}
            </p>

            {checkingUsage ? (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                Verificando vínculos em estoque e relatórios...
              </div>
            ) : usage && usage.total > 0 ? (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1">
                  <p className="font-semibold">Este item está em uso e não pode ser excluído.</p>
                  <p>
                    {usage.stock} registro(s) de estoque e {usage.reports} relatório(s) de serviço
                    usam este item. Excluir apagaria o estoque e perderia o histórico das OS.
                  </p>
                </div>
                <p className="text-xs text-slate-400">
                  Desative o item: ele deixa de aparecer nos seletores de estoque e orçamento, mas o
                  histórico continua intacto.
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-400 leading-relaxed">
                Nenhum vínculo encontrado. A exclusão é definitiva e não pode ser desfeita.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setConfirmDelete(null)
                  setUsage(null)
                }}
                className="text-slate-400 hover:text-white text-xs"
              >
                Cancelar
              </Button>

              {usage && usage.total > 0 ? (
                <Button
                  type="button"
                  disabled={working || !canEditCatalog}
                  onClick={() => handleToggleActive(confirmDelete)}
                  className="bg-amber-500 hover:bg-amber-600 text-[#111827] font-semibold text-xs h-9 px-4"
                >
                  <PowerOff className="w-4 h-4 mr-1.5" />
                  Desativar item
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={working || checkingUsage}
                  onClick={handleDelete}
                  className="bg-red-600 hover:bg-red-700 text-white font-semibold text-xs h-9 px-4"
                >
                  <Trash2 className="w-4 h-4 mr-1.5" />
                  {working ? 'Excluindo...' : 'Excluir definitivamente'}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Catalog Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {loading ? (
          <div className="col-span-3 bg-[#121926] border border-slate-800 rounded-xl p-8 text-center text-slate-400 text-sm">
            Carregando itens do catálogo...
          </div>
        ) : filtered.length === 0 ? (
          <div className="col-span-3 bg-[#121926] border border-slate-800 rounded-xl p-12 text-center text-slate-500 text-sm">
            Nenhum item encontrado no catálogo.
          </div>
        ) : (
          filtered.map((item) => {
            const isActive = item.active !== false
            return (
              <div
                key={item.id}
                className={`bg-[#121926] border rounded-2xl p-4 flex flex-col justify-between space-y-3 ${
                  isActive ? 'border-slate-800' : 'border-slate-800/60 opacity-70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold text-[#81C64D] bg-[#81C64D]/10 px-2 py-0.5 rounded">
                      {item.code || 'SEM SKU'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {!isActive && (
                        <Badge className="bg-slate-500/15 text-slate-300 border-slate-500/30">
                          Inativo
                        </Badge>
                      )}
                      <Badge
                        className={
                          item.type === 'service'
                            ? 'bg-purple-500/15 text-purple-400 border-purple-500/30'
                            : item.type === 'part'
                              ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                              : 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                        }
                      >
                        {typeLabel(item.type)}
                      </Badge>
                    </div>
                  </div>

                  {/* Miniatura: sem ela, a imagem só apareceria dentro do
                      formulário e a pessoa não saberia quais itens têm foto. */}
                  {item.fotos && item.fotos.length > 0 && (
                    <img
                      src={catalogService.urlDaFoto(item, item.fotos[0])}
                      alt={item.name}
                      className="w-full h-24 object-cover rounded-lg mt-2 border border-slate-800"
                    />
                  )}

                  <h3 className="text-sm font-bold text-white mt-2 leading-tight">{item.name}</h3>
                  {item.description && (
                    <p className="text-xs text-slate-400 mt-1 line-clamp-2">{item.description}</p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-800/80 space-y-3">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase font-semibold">
                        Preço
                      </span>
                      <div className="text-base font-extrabold text-[#81C64D]">
                        R$ {(item.price || 0).toFixed(2)}
                        <span className="text-xs text-slate-400 font-normal">
                          {' '}
                          / {item.unit || 'un'}
                        </span>
                      </div>
                    </div>

                    {item.cost_price ? (
                      <div className="text-right">
                        <span className="text-[10px] text-slate-500 uppercase font-semibold">
                          Custo
                        </span>
                        <div className="text-xs text-slate-400 font-mono">
                          R$ {item.cost_price.toFixed(2)}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {(canEditCatalog || canDeleteCatalog) && (
                    <div className="flex items-center justify-end gap-1.5">
                      {canEditCatalog && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => openEdit(item)}
                          className="h-9 min-h-[36px] px-3 text-slate-300 hover:text-white hover:bg-slate-800 text-xs"
                          title="Editar item"
                        >
                          <Edit className="w-3.5 h-3.5 mr-1" />
                          Editar
                        </Button>
                      )}
                      {canEditCatalog && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => handleToggleActive(item)}
                          className="h-9 min-h-[36px] px-3 text-slate-300 hover:text-white hover:bg-slate-800 text-xs"
                          title={isActive ? 'Desativar item' : 'Reativar item'}
                        >
                          {isActive ? (
                            <PowerOff className="w-3.5 h-3.5 mr-1" />
                          ) : (
                            <Power className="w-3.5 h-3.5 mr-1" />
                          )}
                          {isActive ? 'Desativar' : 'Reativar'}
                        </Button>
                      )}
                      {canDeleteCatalog && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => openDelete(item)}
                          className="h-9 min-h-[36px] px-3 text-red-400 hover:text-red-300 hover:bg-red-500/10 text-xs"
                          title="Excluir item"
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1" />
                          Excluir
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
