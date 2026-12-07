import { useRef, useState } from 'react'
import type { ChecklistItem, QuestionnaireTemplate } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { validateImageFile, compressImage, type ProcessedImage } from '@/lib/imageCompressor'
import { validatePreparation } from '@/lib/preparation'
import { toast } from 'sonner'
import {
  X,
  Loader2,
  Camera,
  ClipboardList,
  Trash2,
  ShieldCheck,
  AlertCircle,
  Image as ImageIcon,
} from 'lucide-react'

/**
 * Modal obrigatório do Questionário de Preparação (EPIs / segurança / local).
 * Usado:
 *  - ao INICIAR a OS (deve ser preenchido e salvo antes da OS mudar para Executando)
 *  - ao FINALIZAR, para rever/editar as respostas e a foto comprobatória
 *
 * O estado do questionário e das fotos vive no pai (ExecuteService/ServiceDetail):
 * este componente é controlado, edita via callbacks e delega a validação/salvamento
 * ao `onConfirm`, que usa a validação compartilhada de src/lib/preparation.ts.
 */
interface PreparationChecklistModalProps {
  open: boolean
  template: QuestionnaireTemplate | null
  checklist: ChecklistItem[]
  onChangeChecklist: (items: ChecklistItem[]) => void
  existingPhotos: string[]
  /** URL de uma foto já salva no PocketBase (para exibição); vazio se não houver relatório salvo */
  getExistingPhotoUrl?: (filename: string) => string
  onRemoveExistingPhoto?: (filename: string) => void
  newPhotos: ProcessedImage[]
  onAddNewPhotos: (photos: ProcessedImage[]) => void
  onRemoveNewPhoto: (index: number) => void
  saving: boolean
  onConfirm: () => Promise<void>
  onClose: () => void
  /** Título do botão de confirmação (ex: "Confirmar Preparação e Iniciar OS") */
  confirmLabel: string
  /** true quando a preparação já foi salva antes (modo revisão/edição na finalização) */
  reviewMode?: boolean
}

export function PreparationChecklistModal({
  open,
  template,
  checklist,
  onChangeChecklist,
  existingPhotos,
  getExistingPhotoUrl,
  onRemoveExistingPhoto,
  newPhotos,
  onAddNewPhotos,
  onRemoveNewPhoto,
  saving,
  onConfirm,
  onClose,
  confirmLabel,
  reviewMode = false,
}: PreparationChecklistModalProps) {
  const [processingPhoto, setProcessingPhoto] = useState(false)
  const [validationErrors, setValidationErrors] = useState<string[]>([])
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  /** Segundo seletor, sem `capture`: abre a GALERIA do celular (02/12/2026). */
  const galeriaInputRef = useRef<HTMLInputElement>(null)

  if (!open) return null

  const totalPhotos = existingPhotos.length + newPhotos.length

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    setProcessingPhoto(true)
    try {
      const processed: ProcessedImage[] = []
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const validation = validateImageFile(file)
        if (!validation.valid) {
          toast.error(validation.error || `Arquivo "${file.name}" inválido.`)
          continue
        }
        processed.push(await compressImage(file))
      }
      if (processed.length > 0) {
        onAddNewPhotos(processed)
        toast.success('Foto de preparação anexada e otimizada!')
      }
    } catch {
      toast.error('Erro ao processar imagem de preparação.')
    } finally {
      setProcessingPhoto(false)
      if (e.target) e.target.value = ''
    }
  }

  const handleConfirm = async () => {
    const errors = validatePreparation(checklist, totalPhotos)
    if (errors.length > 0) {
      setValidationErrors(errors)
      toast.error('Preparação incompleta — verifique os itens pendentes.')
      return
    }
    setValidationErrors([])
    await onConfirm()
  }

  const setItem = (idx: number, patch: Partial<ChecklistItem>) => {
    const next = [...checklist]
    next[idx] = { ...next[idx], ...patch }
    onChangeChecklist(next)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <div className="bg-[#0f1521] border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-800">
          <div className="flex items-start gap-3">
            <span className="flex items-center justify-center w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 shrink-0">
              <ShieldCheck className="w-5 h-5 text-amber-400" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white uppercase tracking-wide">
                Preparação Obrigatória — {template?.name || 'Questionário'}
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {reviewMode
                  ? 'Revise ou corrija as respostas e a foto antes de finalizar a OS.'
                  : 'Questionário e foto comprobatória exigidos antes de iniciar a OS.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body (scrollable) */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Erros de validação */}
          {validationErrors.length > 0 && (
            <div className="bg-rose-950/40 border border-rose-900/60 rounded-xl p-3.5 space-y-1.5">
              <div className="flex items-center gap-2 text-rose-300 font-semibold text-xs">
                <AlertCircle className="w-4 h-4" />
                Não foi possível confirmar a preparação:
              </div>
              <ul className="list-disc list-inside text-[11px] text-rose-200 space-y-0.5">
                {validationErrors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Questionário */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#81C64D]" />
                Questionário de Preparação
              </Label>
              <span className="text-[10px] text-slate-500">
                Itens com <span className="text-rose-400">*</span> são obrigatórios
              </span>
            </div>

            {(template?.questions || []).map((q, idx) => {
              const item = checklist[idx] || { question: q.question }
              return (
                <div
                  key={q.id || idx}
                  className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-xs font-medium text-slate-200">
                      {idx + 1}. {q.question}
                      {q.required && <span className="text-rose-400 ml-1">*</span>}
                    </span>

                    {(!q.type || q.type === 'check') && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setItem(idx, { isOk: true, answer: 'Conforme' })}
                          className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                            item.isOk === true
                              ? 'bg-emerald-500 text-slate-950 font-bold'
                              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Conforme
                        </button>
                        <button
                          type="button"
                          onClick={() => setItem(idx, { isOk: false, answer: 'Irregular' })}
                          className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                            item.isOk === false
                              ? 'bg-rose-500 text-white font-bold'
                              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Irregular
                        </button>
                      </div>
                    )}
                  </div>

                  {q.type === 'text' && (
                    <Input
                      value={item.answer || ''}
                      onChange={(e) => setItem(idx, { answer: e.target.value })}
                      placeholder="Descreva a verificação..."
                      className="bg-slate-950 border-slate-700 text-xs text-white h-8"
                    />
                  )}

                  {q.type === 'number' && (
                    <Input
                      type="number"
                      value={item.answer || ''}
                      onChange={(e) => setItem(idx, { answer: e.target.value })}
                      placeholder="Ex: 220 (V), 18000 (m³/h)..."
                      className="bg-slate-950 border-slate-700 text-xs text-white h-8 font-mono"
                    />
                  )}

                  {q.type === 'single' && q.options && q.options.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {q.options.map((opt, optI) => (
                        <button
                          key={optI}
                          type="button"
                          onClick={() => setItem(idx, { answer: opt })}
                          className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                            item.answer === opt
                              ? 'bg-[#81C64D] text-[#121926] border-[#81C64D] font-bold'
                              : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  )}

                  {q.type === 'multiple' && q.options && q.options.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {q.options.map((opt, optI) => {
                        const currentArr = (item.answer || '')
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean)
                        const isSelected = currentArr.includes(opt)
                        return (
                          <button
                            key={optI}
                            type="button"
                            onClick={() => {
                              const updated = isSelected
                                ? currentArr.filter((x) => x !== opt)
                                : [...currentArr, opt]
                              setItem(idx, { answer: updated.join(', ') })
                            }}
                            className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                              isSelected
                                ? 'bg-[#81C64D] text-[#121926] border-[#81C64D] font-bold'
                                : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            {opt}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {/* Observação para não conforme */}
                  {(!q.type || q.type === 'check') && item.isOk === false && (
                    <Input
                      value={item.notes || ''}
                      onChange={(e) => setItem(idx, { notes: e.target.value })}
                      placeholder="Descreva a não conformidade..."
                      className="bg-slate-950 border-rose-900/60 text-xs text-rose-200 placeholder:text-rose-400/50 h-7"
                    />
                  )}
                </div>
              )
            })}
          </div>

          {/* Foto comprobatória */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#81C64D]" />
              Foto(s) Comprobatória(s) <span className="text-rose-400">*</span>
            </Label>
            <p className="text-[11px] text-slate-400">
              Anexe pelo menos 1 foto do local preparado / uso de EPIs (obrigatório).
            </p>

            {/*
              CÂMERA E GALERIA, AS DUAS (dono, 02/12/2026).
              "o sistema abre a câmera ao anexar imagens da preparação ... quero
              que também tenha a opção de adicionar imagens da galeria".

              O input não tinha `capture`, então no iPhone abria o menu; em
              vários Android abria direto o gerenciador de arquivos. Como o
              pedido é ter as duas coisas de forma previsível, aqui vão dois
              campos: um com `capture` (câmera na hora) e outro sem `capture`
              (galeria). O botão diz o que faz, sem o técnico precisar adivinhar.
            */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              onChange={handlePhotoSelect}
              className="hidden"
            />
            <input
              ref={galeriaInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
              multiple
              onChange={handlePhotoSelect}
              className="hidden"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                disabled={processingPhoto}
                className="border-slate-700 bg-slate-900 text-slate-200 text-xs h-9"
              >
                {processingPhoto ? (
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4 mr-1.5" />
                )}
                {processingPhoto ? 'Processando...' : 'Tirar foto'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => galeriaInputRef.current?.click()}
                disabled={processingPhoto}
                className="border-slate-700 bg-slate-900 text-slate-200 text-xs h-9"
              >
                <ImageIcon className="w-4 h-4 mr-1.5" />
                Escolher da galeria
              </Button>
            </div>

            {(totalPhotos > 0 || processingPhoto) && (
              <div className="flex flex-wrap gap-2 pt-1">
                {existingPhotos.map((photoName) => {
                  const url = getExistingPhotoUrl ? getExistingPhotoUrl(photoName) : ''
                  if (!url) return null
                  return (
                    <div
                      key={photoName}
                      className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-700 group"
                    >
                      <img
                        src={url}
                        alt="Foto Preparação"
                        className="w-full h-full object-cover cursor-pointer"
                        onClick={() => setPreviewUrl(url)}
                      />
                      {onRemoveExistingPhoto && (
                        <button
                          type="button"
                          onClick={() => onRemoveExistingPhoto(photoName)}
                          className="absolute top-0.5 right-0.5 p-0.5 rounded bg-rose-600/90 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                          title="Remover foto"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )
                })}
                {newPhotos.map((p, i) => (
                  <div
                    key={`new-${i}`}
                    className="relative w-16 h-16 rounded-lg overflow-hidden border border-[#81C64D]/60 group"
                  >
                    <img
                      src={p.previewUrl}
                      alt="Nova foto Preparação"
                      className="w-full h-full object-cover cursor-pointer"
                      onClick={() => setPreviewUrl(p.previewUrl)}
                    />
                    <button
                      type="button"
                      onClick={() => onRemoveNewPhoto(i)}
                      className="absolute top-0.5 right-0.5 p-0.5 rounded bg-rose-600/90 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Remover foto"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={saving}
            className="text-slate-400 hover:text-white text-xs"
          >
            {reviewMode ? 'Voltar' : 'Cancelar'}
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={saving}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-bold text-xs h-9 px-5 shadow-lg shadow-[#81C64D]/25"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                Salvando...
              </>
            ) : (
              confirmLabel
            )}
          </Button>
        </div>
      </div>

      {/* Preview de imagem */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <img
            src={previewUrl}
            alt="Ampliação da foto"
            className="max-h-[85vh] max-w-full rounded-lg object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  )
}
