'use client'
// Ruta: components/survey/SurveyForm.tsx
// Formulario de la encuesta de fin de curso: consentimiento + bloques A a E.
// El envío se hace con la RPC submit_survey, que guarda la respuesta y paga la
// recompensa de forma atómica y una sola vez.

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/utils/supabase/client'
import {
  SUS_ITEMS, MOT_ITEMS, MEC_ITEMS, OPEN_ITEMS, OPEN_MAX_LENGTH,
  CTX_MATRICULA, CTX_ASISTENCIA_PREVIA, AGREEMENT_LABELS, RATING_LABELS,
  type LikertItem,
} from '@/utils/survey'
import { FaBolt, FaCheckCircle, FaChevronLeft, FaChevronRight, FaClipboardList } from 'react-icons/fa'

export type Answers = Record<string, number | string>

interface Props {
  surveyKey: string
  title: string
  consentText: string
  consentVersion: string
  reward: number
  refusedBefore: boolean
}

const STEPS = ['Consentimiento', 'Usabilidad', 'Motivación', 'Mecánicas', 'Opinión', 'Contexto'] as const

export function detectDevice() {
  const ua = navigator.userAgent
  if (/tablet|ipad|playbook|silk/i.test(ua)) return 'tablet'
  if (/Mobile|Android|iP(hone|od)|IEMobile|BlackBerry|Kindle|Silk-Accelerated/i.test(ua)) return 'mobile'
  return 'desktop'
}

export default function SurveyForm({ surveyKey, title, consentText, consentVersion, reward, refusedBefore }: Props) {
  const draftKey = `survey_draft_${surveyKey}`

  const [step, setStep] = useState(0)
  const [consentUsage, setConsentUsage] = useState(false)
  const [consentGrades, setConsentGrades] = useState(false)
  const [answers, setAnswers] = useState<Answers>({})
  const [showMissing, setShowMissing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<'ok' | 'already_done' | 'declined' | null>(null)
  const [paid, setPaid] = useState(0)

  // Recuperar borrador (si se cerró la app a mitad)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey)
      if (raw) {
        const draft = JSON.parse(raw)
        // Se restaura tras montar (no en el render inicial) para no romper la hidratación del servidor
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (draft && typeof draft === 'object' && draft.answers) setAnswers(draft.answers)
      }
    } catch { /* sin almacenamiento local: se sigue sin borrador */ }
  }, [draftKey])

  useEffect(() => {
    try { localStorage.setItem(draftKey, JSON.stringify({ answers })) } catch { /* ignorar */ }
  }, [answers, draftKey])

  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }) }, [step, result])

  const setAnswer = (key: string, value: number | string) => setAnswers(a => ({ ...a, [key]: value }))

  const requiredByStep: Record<number, string[]> = useMemo(() => ({
    1: SUS_ITEMS.map(i => i.key),
    2: MOT_ITEMS.map(i => i.key),
    3: MEC_ITEMS.map(i => i.key),
  }), [])

  const missing = (requiredByStep[step] || []).filter(k => answers[k] === undefined)

  const next = () => {
    if (step === 0 && !consentUsage) return
    if (missing.length) { setShowMissing(true); return }
    setShowMissing(false)
    setStep(s => s + 1)
  }

  const back = () => { setShowMissing(false); setError(null); setStep(s => Math.max(0, s - 1)) }

  const decline = async () => {
    setSubmitting(true)
    const supabase = createClient()
    await supabase.rpc('decline_survey', { p_survey_key: surveyKey, p_consent_version: consentVersion })
    setSubmitting(false)
    setResult('declined')
  }

  const submit = async () => {
    setSubmitting(true)
    setError(null)
    const supabase = createClient()

    // Solo enviamos claves conocidas; los textos se recortan
    const payload: Answers = {}
    Object.entries(answers).forEach(([k, v]) => {
      payload[k] = typeof v === 'string' ? v.trim().slice(0, OPEN_MAX_LENGTH) : v
    })

    const { data, error: rpcError } = await supabase.rpc('submit_survey', {
      p_survey_key: surveyKey,
      p_consent_usage: consentUsage,
      p_consent_grades: consentUsage && consentGrades,
      p_consent_version: consentVersion,
      p_answers: payload,
      p_device_type: detectDevice(),
    })
    setSubmitting(false)

    if (rpcError) {
      setError('No se ha podido enviar. Comprueba la conexión e inténtalo de nuevo; tus respuestas no se han perdido.')
      return
    }
    if (data?.status === 'ok' || data?.status === 'already_done') {
      try { localStorage.removeItem(draftKey) } catch { /* ignorar */ }
      setPaid(data.status === 'ok' ? (data.reward ?? 0) : 0)
      setResult(data.status)
      return
    }
    setError(data?.message || 'No se ha podido enviar la encuesta.')
  }

  // --- Pantallas finales ---
  if (result === 'ok' || result === 'already_done') {
    return (
      <Card className="text-center py-10">
        <FaCheckCircle className="text-5xl text-emerald-400 mx-auto mb-4" />
        <h1 className="text-xl font-bold text-white mb-2">
          {result === 'ok' ? '¡Gracias por participar!' : 'Encuesta ya completada'}
        </h1>
        {result === 'ok' && paid > 0 && (
          <p className="inline-flex items-center gap-2 text-yellow-400 font-bold text-lg my-3">
            <FaBolt /> +{paid} electrones
          </p>
        )}
        <p className="text-slate-400 text-sm mb-6">
          {result === 'ok'
            ? 'Tus respuestas se han guardado correctamente.'
            : 'Ya habías enviado tus respuestas. Solo se puede responder una vez.'}
        </p>
        <Link href="/" className="inline-block px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-500">
          Volver a Electrones
        </Link>
      </Card>
    )
  }

  if (result === 'declined') {
    return (
      <Card className="text-center py-10">
        <h1 className="text-xl font-bold text-white mb-2">De acuerdo, no participas</h1>
        <p className="text-slate-400 text-sm mb-6">
          No pasa nada: puedes seguir usando la app con total normalidad. Si cambias de opinión, vuelve a abrir este enlace.
        </p>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          <button onClick={() => { setResult(null); setStep(0) }} className="px-5 py-2.5 rounded-xl bg-slate-800 text-slate-200 font-bold text-sm hover:bg-slate-700">
            He cambiado de opinión
          </button>
          <Link href="/" className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-500">
            Volver a Electrones
          </Link>
        </div>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Cabecera y progreso */}
      <div>
        <h1 className="text-2xl font-black text-white flex items-center gap-2">
          <FaClipboardList className="text-indigo-400" /> {title}
        </h1>
        {step > 0 && (
          <div className="mt-3">
            <div className="flex justify-between text-xs text-slate-400 mb-1">
              <span>{STEPS[step]}</span>
              <span>Paso {step} de {STEPS.length - 1}</span>
            </div>
            <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full bg-indigo-500 transition-all" style={{ width: `${(step / (STEPS.length - 1)) * 100}%` }} />
            </div>
          </div>
        )}
      </div>

      {/* PASO 0: consentimiento */}
      {step === 0 && (
        <Card>
          <h2 className="font-bold text-white mb-3">Antes de empezar</h2>
          {refusedBefore && (
            <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2 mb-3">
              La otra vez indicaste que no querías participar. Puedes cambiar de opinión si quieres.
            </p>
          )}
          <div className="text-sm text-slate-300 space-y-3 leading-relaxed">
            {consentText.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}
          </div>
          <div className="mt-5 flex flex-col gap-3">
            <Checkbox checked={consentUsage} onChange={v => { setConsentUsage(v); if (!v) setConsentGrades(false) }}>
              Acepto que mis respuestas y mis datos de uso de la app se usen para investigación. <span className="text-slate-500">(Necesario para responder.)</span>
            </Checkbox>
            <Checkbox checked={consentGrades} disabled={!consentUsage} onChange={setConsentGrades}>
              Acepto además que se enlacen con mis calificaciones de la asignatura. <span className="text-slate-500">(Opcional.)</span>
            </Checkbox>
          </div>
          <div className="mt-6 flex flex-col-reverse sm:flex-row gap-2 sm:justify-between">
            <button onClick={decline} disabled={submitting} className="px-4 py-3 rounded-xl text-sm font-semibold text-slate-400 hover:text-slate-200 hover:bg-slate-800">
              No quiero participar
            </button>
            <button
              onClick={next}
              disabled={!consentUsage}
              className="px-5 py-3 rounded-xl bg-indigo-600 text-white font-bold text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-indigo-500 flex items-center justify-center gap-2"
            >
              Empezar <FaChevronRight className="text-xs" />
            </button>
          </div>
        </Card>
      )}

      {/* PASO 1: SUS */}
      {step === 1 && (
        <LikertBlock
          intro="Indica tu grado de acuerdo con cada frase sobre la app Electrones."
          items={SUS_ITEMS} answers={answers} onChange={setAnswer}
          labels={AGREEMENT_LABELS} showMissing={showMissing}
        />
      )}

      {/* PASO 2: motivación */}
      {step === 2 && (
        <LikertBlock
          intro="Ahora, sobre lo que te ha supuesto usar Electrones en la asignatura."
          items={MOT_ITEMS} answers={answers} onChange={setAnswer}
          labels={AGREEMENT_LABELS} showMissing={showMissing}
        />
      )}

      {/* PASO 3: mecánicas */}
      {step === 3 && (
        <LikertBlock
          intro="¿Cómo valoras cada parte de la app? Si no la usaste, marca «No lo usé»."
          items={MEC_ITEMS} answers={answers} onChange={setAnswer}
          labels={RATING_LABELS} showMissing={showMissing} allowNotUsed
        />
      )}

      {/* PASO 4: abiertas */}
      {step === 4 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-400">Opcional. Escribe lo que quieras, aunque sea una frase.</p>
          {OPEN_ITEMS.map(item => (
            <Card key={item.key}>
              <label className="block text-sm font-semibold text-slate-100 mb-2" htmlFor={item.key}>{item.text}</label>
              <textarea
                id={item.key}
                rows={3}
                maxLength={OPEN_MAX_LENGTH}
                value={(answers[item.key] as string) || ''}
                onChange={e => setAnswer(item.key, e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-sm text-slate-200 outline-none focus:border-indigo-500"
              />
            </Card>
          ))}
        </div>
      )}

      {/* PASO 5: contexto */}
      {step === 5 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-400">Opcional. Solo para describir el grupo de forma agregada.</p>
          <Card>
            <div className="text-sm font-semibold text-slate-100 mb-2">¿Es tu primera matrícula en esta asignatura?</div>
            <Choices options={CTX_MATRICULA} value={answers.ctx_matricula as string} onChange={v => setAnswer('ctx_matricula', v)} />
          </Card>
          <Card>
            <div className="text-sm font-semibold text-slate-100 mb-2">
              Antes de este curso, ¿con qué frecuencia solías ir a clase en otras asignaturas?
            </div>
            <Choices options={CTX_ASISTENCIA_PREVIA} value={answers.ctx_asistencia_previa as string} onChange={v => setAnswer('ctx_asistencia_previa', v)} />
          </Card>
        </div>
      )}

      {/* Navegación */}
      {step > 0 && (
        <div className="flex flex-col gap-2">
          {showMissing && missing.length > 0 && (
            <p className="text-sm text-amber-300 text-center">{missing.length === 1 ? 'Te falta 1 respuesta' : `Te faltan ${missing.length} respuestas`} por marcar.</p>
          )}
          {error && <p className="text-sm text-red-400 text-center">{error}</p>}
          <div className="flex gap-2">
            <button onClick={back} disabled={submitting} className="px-4 py-3 rounded-xl bg-slate-800 text-slate-200 font-bold text-sm hover:bg-slate-700 flex items-center gap-2">
              <FaChevronLeft className="text-xs" /> Atrás
            </button>
            {step < STEPS.length - 1 ? (
              <button onClick={next} className="flex-1 px-5 py-3 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-500 flex items-center justify-center gap-2">
                Siguiente <FaChevronRight className="text-xs" />
              </button>
            ) : (
              <button onClick={submit} disabled={submitting} className="flex-1 px-5 py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-500 disabled:opacity-60 flex items-center justify-center gap-2">
                {submitting ? 'Enviando…' : <>Enviar y recibir <FaBolt className="text-yellow-300" /> {reward}</>}
              </button>
            )}
          </div>
          {step === STEPS.length - 1 && (
            <p className="text-xs text-slate-500 text-center">Una vez enviada, la encuesta no se puede modificar.</p>
          )}
        </div>
      )}
    </div>
  )
}

// --- Subcomponentes ---

export function Card({ children, className = '' }: { children: React.ReactNode, className?: string }) {
  return <div className={`bg-slate-900/80 border border-slate-800 rounded-2xl p-4 sm:p-5 ${className}`}>{children}</div>
}

export function Checkbox({ checked, onChange, disabled, children }: {
  checked: boolean, onChange: (v: boolean) => void, disabled?: boolean, children: React.ReactNode
}) {
  return (
    <label className={`flex gap-3 items-start text-sm ${disabled ? 'opacity-40' : 'cursor-pointer'}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={e => onChange(e.target.checked)}
        className="mt-0.5 w-5 h-5 shrink-0 accent-indigo-500"
      />
      <span className="text-slate-200">{children}</span>
    </label>
  )
}

export function LikertBlock({ intro, items, answers, onChange, labels, showMissing, allowNotUsed }: {
  intro: string, items: LikertItem[], answers: Answers, onChange: (k: string, v: number | string) => void,
  labels: { low: string, high: string }, showMissing: boolean, allowNotUsed?: boolean
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-400">{intro}</p>
      {items.map((item, idx) => {
        const value = answers[item.key]
        const isMissing = showMissing && value === undefined
        return (
          <div key={item.key} className={`bg-slate-900/80 border rounded-2xl p-4 ${isMissing ? 'border-amber-500/70' : 'border-slate-800'}`}>
            <div className="text-sm font-semibold text-slate-100 mb-3">
              <span className="text-slate-500 mr-1">{idx + 1}.</span>{item.text}
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5].map(n => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onChange(item.key, n)}
                  aria-pressed={value === n}
                  className={`h-11 rounded-lg font-bold text-sm transition-colors ${
                    value === n ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="flex justify-between text-[11px] text-slate-500 mt-1.5">
              <span>{labels.low}</span><span>{labels.high}</span>
            </div>
            {allowNotUsed && (
              <button
                type="button"
                onClick={() => onChange(item.key, 'na')}
                aria-pressed={value === 'na'}
                className={`mt-2 w-full h-9 rounded-lg text-xs font-semibold transition-colors ${
                  value === 'na' ? 'bg-slate-600 text-white' : 'bg-slate-800/60 text-slate-400 hover:bg-slate-700'
                }`}
              >
                No lo usé
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function Choices({ options, value, onChange }: { options: { value: string, label: string }[], value?: string, onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`text-left px-3 py-2.5 rounded-lg text-sm transition-colors ${
            value === o.value ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
