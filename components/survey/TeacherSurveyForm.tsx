'use client'
// Ruta: components/survey/TeacherSurveyForm.tsx
// Encuesta al profesorado: consentimiento + SUS del panel de profesor + carga docente
// y opinión. Sin recompensa ni enlace con notas. Se envía con la misma RPC submit_survey.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/utils/supabase/client'
import {
  SUS_ITEMS, AGREEMENT_LABELS, OPEN_MAX_LENGTH, TEACHER_SUS_INTRO,
  TEACHER_MINUTOS_CLASE, TEACHER_MINUTOS_SEMANA, TEACHER_INCIDENCIAS, TEACHER_VOLVERIA,
} from '@/utils/survey'
import { type Answers, detectDevice, Card, Checkbox, LikertBlock, Choices } from './SurveyForm'
import { FaCheckCircle, FaChevronLeft, FaChevronRight, FaChalkboardTeacher } from 'react-icons/fa'

interface Props {
  surveyKey: string
  title: string
  consentText: string
  consentVersion: string
  refusedBefore: boolean
}

const STEPS = ['Consentimiento', 'Usabilidad del panel', 'Uso en clase', 'Opinión'] as const

const REQUIRED: Record<number, string[]> = {
  1: SUS_ITEMS.map(i => i.key),
  2: ['prof_minutos_clase', 'prof_minutos_semana', 'prof_incidencias', 'prof_volveria'],
}

export default function TeacherSurveyForm({ surveyKey, title, consentText, consentVersion, refusedBefore }: Props) {
  const draftKey = `survey_draft_${surveyKey}`

  const [step, setStep] = useState(0)
  const [consent, setConsent] = useState(false)
  const [answers, setAnswers] = useState<Answers>({})
  const [showMissing, setShowMissing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<'ok' | 'already_done' | 'declined' | null>(null)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey)
      const draft = raw ? JSON.parse(raw) : null
      // Se restaura tras montar para no romper la hidratación del servidor
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (draft && typeof draft === 'object' && draft.answers) setAnswers(draft.answers)
    } catch { /* sin almacenamiento local */ }
  }, [draftKey])

  useEffect(() => {
    try { localStorage.setItem(draftKey, JSON.stringify({ answers })) } catch { /* ignorar */ }
  }, [answers, draftKey])

  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }) }, [step, result])

  const setAnswer = (key: string, value: number | string) => setAnswers(a => ({ ...a, [key]: value }))
  const missing = (REQUIRED[step] || []).filter(k => answers[k] === undefined)

  const next = () => {
    if (step === 0 && !consent) return
    if (missing.length) { setShowMissing(true); return }
    setShowMissing(false)
    setStep(s => s + 1)
  }
  const back = () => { setShowMissing(false); setError(null); setStep(s => Math.max(0, s - 1)) }

  const decline = async () => {
    setSubmitting(true)
    await createClient().rpc('decline_survey', { p_survey_key: surveyKey, p_consent_version: consentVersion })
    setSubmitting(false)
    setResult('declined')
  }

  const submit = async () => {
    setSubmitting(true)
    setError(null)
    const payload: Answers = {}
    Object.entries(answers).forEach(([k, v]) => {
      payload[k] = typeof v === 'string' ? v.trim().slice(0, OPEN_MAX_LENGTH) : v
    })
    const { data, error: rpcError } = await createClient().rpc('submit_survey', {
      p_survey_key: surveyKey,
      p_consent_usage: consent,
      p_consent_grades: false,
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
      setResult(data.status)
      return
    }
    setError(data?.message || 'No se ha podido enviar la encuesta.')
  }

  if (result === 'ok' || result === 'already_done') {
    return (
      <Card className="text-center py-10">
        <FaCheckCircle className="text-5xl text-emerald-400 mx-auto mb-4" />
        <h1 className="text-xl font-bold text-white mb-2">
          {result === 'ok' ? '¡Gracias por tu tiempo!' : 'Encuesta ya completada'}
        </h1>
        <p className="text-slate-400 text-sm mb-6">
          {result === 'ok'
            ? 'Tus respuestas se han guardado correctamente.'
            : 'Ya habías enviado tus respuestas. Solo se puede responder una vez.'}
        </p>
        <Link href="/admin" className="inline-block px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-500">
          Ir al panel de profesor
        </Link>
      </Card>
    )
  }

  if (result === 'declined') {
    return (
      <Card className="text-center py-10">
        <h1 className="text-xl font-bold text-white mb-2">De acuerdo, no participas</h1>
        <p className="text-slate-400 text-sm mb-6">Si cambias de opinión, vuelve a abrir este enlace.</p>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          <button onClick={() => { setResult(null); setStep(0) }} className="px-5 py-2.5 rounded-xl bg-slate-800 text-slate-200 font-bold text-sm hover:bg-slate-700">
            He cambiado de opinión
          </button>
          <Link href="/admin" className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-500">
            Ir al panel de profesor
          </Link>
        </div>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-black text-white flex items-center gap-2">
          <FaChalkboardTeacher className="text-indigo-400" /> {title}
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
          <div className="mt-5">
            <Checkbox checked={consent} onChange={setConsent}>
              Acepto que mis respuestas se usen para investigación. <span className="text-slate-500">(Necesario para responder.)</span>
            </Checkbox>
          </div>
          <div className="mt-6 flex flex-col-reverse sm:flex-row gap-2 sm:justify-between">
            <button onClick={decline} disabled={submitting} className="px-4 py-3 rounded-xl text-sm font-semibold text-slate-400 hover:text-slate-200 hover:bg-slate-800">
              No quiero participar
            </button>
            <button
              onClick={next}
              disabled={!consent}
              className="px-5 py-3 rounded-xl bg-indigo-600 text-white font-bold text-sm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-indigo-500 flex items-center justify-center gap-2"
            >
              Empezar <FaChevronRight className="text-xs" />
            </button>
          </div>
        </Card>
      )}

      {step === 1 && (
        <LikertBlock
          intro={TEACHER_SUS_INTRO}
          items={SUS_ITEMS} answers={answers} onChange={setAnswer}
          labels={AGREEMENT_LABELS} showMissing={showMissing}
        />
      )}

      {step === 2 && (
        <div className="flex flex-col gap-3">
          <Question title="En una clase típica, ¿cuántos minutos dedicaste a la app (abrir la sesión, proyectar el QR, resolver dudas)?"
            missing={showMissing && answers.prof_minutos_clase === undefined}>
            <Choices options={TEACHER_MINUTOS_CLASE} value={answers.prof_minutos_clase as string} onChange={v => setAnswer('prof_minutos_clase', v)} />
          </Question>
          <Question title="Fuera de clase, ¿cuánto tiempo a la semana le dedicaste (premios manuales, estadísticas, preparar sesiones)?"
            missing={showMissing && answers.prof_minutos_semana === undefined}>
            <Choices options={TEACHER_MINUTOS_SEMANA} value={answers.prof_minutos_semana as string} onChange={v => setAnswer('prof_minutos_semana', v)} />
          </Question>
          <Question title="¿Tuviste incidencias técnicas durante el semestre?"
            missing={showMissing && answers.prof_incidencias === undefined}>
            <Choices options={TEACHER_INCIDENCIAS} value={answers.prof_incidencias as string} onChange={v => setAnswer('prof_incidencias', v)} />
            {(answers.prof_incidencias === 'alguna' || answers.prof_incidencias === 'frecuentes') && (
              <textarea
                rows={2}
                maxLength={OPEN_MAX_LENGTH}
                placeholder="¿Cuáles? (opcional)"
                value={(answers.prof_incidencias_texto as string) || ''}
                onChange={e => setAnswer('prof_incidencias_texto', e.target.value)}
                className="mt-2 w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-sm text-slate-200 outline-none focus:border-indigo-500"
              />
            )}
          </Question>
          <Question title="¿Volverías a usar Electrones en tus clases?"
            missing={showMissing && answers.prof_volveria === undefined}>
            <Choices options={TEACHER_VOLVERIA} value={answers.prof_volveria as string} onChange={v => setAnswer('prof_volveria', v)} />
          </Question>
        </div>
      )}

      {step === 3 && (
        <Card>
          <label className="block text-sm font-semibold text-slate-100 mb-2" htmlFor="prof_cambios">
            ¿Qué cambiarías o mejorarías? <span className="text-slate-500 font-normal">(Opcional)</span>
          </label>
          <textarea
            id="prof_cambios"
            rows={4}
            maxLength={OPEN_MAX_LENGTH}
            value={(answers.prof_cambios as string) || ''}
            onChange={e => setAnswer('prof_cambios', e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-sm text-slate-200 outline-none focus:border-indigo-500"
          />
        </Card>
      )}

      {step > 0 && (
        <div className="flex flex-col gap-2">
          {showMissing && missing.length > 0 && (
            <p className="text-sm text-amber-300 text-center">
              {missing.length === 1 ? 'Te falta 1 respuesta' : `Te faltan ${missing.length} respuestas`} por marcar.
            </p>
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
              <button onClick={submit} disabled={submitting} className="flex-1 px-5 py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-500 disabled:opacity-60">
                {submitting ? 'Enviando…' : 'Enviar respuestas'}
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

function Question({ title, missing, children }: { title: string, missing: boolean, children: React.ReactNode }) {
  return (
    <div className={`bg-slate-900/80 border rounded-2xl p-4 ${missing ? 'border-amber-500/70' : 'border-slate-800'}`}>
      <div className="text-sm font-semibold text-slate-100 mb-2">{title}</div>
      {children}
    </div>
  )
}
