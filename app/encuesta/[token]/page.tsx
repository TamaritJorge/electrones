// Ruta: app/encuesta/[token]/page.tsx
// Encuesta de fin de curso (alumnos o profesorado, según el rol). Ruta oculta: no se enlaza desde ningún sitio de la app.
// Solo se llega con el enlace directo /encuesta/<SURVEY_TOKEN>. Con otro token, 404.
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { SURVEY_KEY, SURVEY_PATH_PREFIX, TEACHER_SURVEY_KEY } from '@/utils/survey'
import SurveyForm from '@/components/survey/SurveyForm'
import TeacherSurveyForm from '@/components/survey/TeacherSurveyForm'
import { FaCheckCircle, FaLock } from 'react-icons/fa'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Encuesta · Electrones',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: 'no-referrer',
}

function tokenIsValid(token: string) {
  const expected = process.env.SURVEY_TOKEN
  // Sin token configurado la encuesta no existe
  return !!expected && expected.length >= 16 && token === expected
}

export default async function SurveyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!tokenIsValid(token)) notFound()

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  // Sin sesión: al login, que nos devolverá aquí tras autenticarse
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(SURVEY_PATH_PREFIX + token)}`)
  }

  // Mismo enlace para todos: el profesorado (rol admin) responde su propia encuesta
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  const isTeacher = profile?.role === 'admin'
  const surveyKey = isTeacher ? TEACHER_SURVEY_KEY : SURVEY_KEY

  const { data: status, error } = await supabase.rpc('get_survey_status', { p_survey_key: surveyKey })

  if (error || !status || status.status === 'not_found') {
    if (error) console.error('Error cargando la encuesta:', error.message)
    notFound()
  }

  if (status.status === 'completed') {
    return (
      <Shell>
        <FaCheckCircle className="text-5xl text-emerald-400 mx-auto mb-4" />
        <h1 className="text-xl font-bold text-white mb-2">Encuesta ya completada</h1>
        <p className="text-slate-400 text-sm">
          Ya enviaste tus respuestas. ¡Muchas gracias por participar! Solo se puede responder una vez.
        </p>
      </Shell>
    )
  }

  if (status.status === 'closed') {
    return (
      <Shell>
        <FaLock className="text-5xl text-slate-500 mx-auto mb-4" />
        <h1 className="text-xl font-bold text-white mb-2">Encuesta cerrada</h1>
        <p className="text-slate-400 text-sm">El plazo para responder ha terminado. Gracias igualmente.</p>
      </Shell>
    )
  }

  if (!status.eligible) {
    return (
      <Shell>
        <FaLock className="text-5xl text-slate-500 mx-auto mb-4" />
        <h1 className="text-xl font-bold text-white mb-2">Encuesta no disponible</h1>
        <p className="text-slate-400 text-sm">Esta encuesta no está disponible para tu tipo de cuenta.</p>
      </Shell>
    )
  }

  if (isTeacher) {
    return (
      <main className="min-h-screen bg-slate-950 px-4 pt-6 pb-28">
        <div className="max-w-xl mx-auto">
          <TeacherSurveyForm
            surveyKey={surveyKey}
            title={status.title}
            consentText={status.consent_text}
            consentVersion={status.consent_text_version}
            refusedBefore={status.refused_before}
          />
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 pt-6 pb-28">
      <div className="max-w-xl mx-auto">
        <SurveyForm
          surveyKey={SURVEY_KEY}
          title={status.title}
          consentText={status.consent_text}
          consentVersion={status.consent_text_version}
          reward={status.reward_electrons}
          refusedBefore={status.refused_before}
        />
      </div>
    </main>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-950 px-4 pt-16 pb-28">
      <div className="max-w-md mx-auto bg-slate-900/80 border border-slate-800 rounded-2xl p-8 text-center">
        {children}
      </div>
    </main>
  )
}
