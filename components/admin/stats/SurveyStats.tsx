'use client'
// Ruta: components/admin/stats/SurveyStats.tsx
// Recuento de respuestas de la encuesta de fin de curso y exportación CSV seudonimizada.
// No muestra el enlace de la encuesta (es una ruta oculta).

import { useEffect, useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import { SURVEY_KEY, TEACHER_SURVEY_KEY, SUS_ITEMS, MOT_ITEMS, MEC_ITEMS, OPEN_ITEMS } from '@/utils/survey'
import { FaClipboardList, FaChalkboardTeacher, FaDownload } from 'react-icons/fa'

interface Summary {
  responses: number
  consent_grades: number
  declined: number
  students: number
  by_group: Record<string, number>
  last_response: string | null
}

// Orden fijo de columnas del CSV de cada encuesta (las claves son estables)
const STUDENT_COLUMNS = [
  ...SUS_ITEMS, ...MOT_ITEMS, ...MEC_ITEMS, ...OPEN_ITEMS,
].map(i => i.key).concat(['ctx_matricula', 'ctx_asistencia_previa'])

const TEACHER_COLUMNS = SUS_ITEMS.map(i => i.key).concat([
  'prof_minutos_clase', 'prof_minutos_semana', 'prof_incidencias', 'prof_incidencias_texto', 'prof_volveria', 'prof_cambios',
])

function csvCell(v: unknown) {
  if (v === null || v === undefined) return ''
  const s = String(v)
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function formatGroup(g: string) {
  return g.replace(/grado en ingenier[ií]a\s*/i, '').trim() || g
}

// Las dos encuestas del mismo enlace oculto: alumnos y profesorado
export default function SurveyStats() {
  return (
    <div className="flex flex-col gap-4">
      <SurveyCard surveyKey={SURVEY_KEY} title="Encuesta de fin de curso · alumnos" columns={STUDENT_COLUMNS} audience="student" />
      <SurveyCard surveyKey={TEACHER_SURVEY_KEY} title="Encuesta al profesorado" columns={TEACHER_COLUMNS} audience="admin" />
    </div>
  )
}

function SurveyCard({ surveyKey, title, columns, audience }: {
  surveyKey: string, title: string, columns: string[], audience: 'student' | 'admin'
}) {
  const isTeacher = audience === 'admin'
  const [summary, setSummary] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    createClient().rpc('get_survey_summary', { p_survey_key: surveyKey }).then(({ data, error }) => {
      if (error) setError(error.message)
      else setSummary(data as Summary)
    })
  }, [surveyKey])

  const exportCsv = async () => {
    setExporting(true)
    const { data, error } = await createClient().rpc('get_survey_export', { p_survey_key: surveyKey })
    setExporting(false)
    if (error) { alert('Error al exportar: ' + error.message); return }

    const header = ['pid', 'created_at', 'device_type', 'titulacion', 'consent_grades', 'sus_score', ...columns]
    const lines = [header.join(',')]
    for (const row of (data || []) as any[]) {
      lines.push([
        row.pid, row.created_at, row.device_type, row.titulacion, row.consent_grades, row.sus_score,
        ...columns.map(k => row.answers?.[k]),
      ].map(csvCell).join(','))
    }

    // BOM para que Excel abra bien los acentos
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `encuesta_${surveyKey}_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="bg-slate-900/80 border border-slate-800 rounded-xl p-5">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-2">
          {isTeacher ? <FaChalkboardTeacher className="text-indigo-400" /> : <FaClipboardList className="text-indigo-400" />}
          <h3 className="font-bold text-white">{title}</h3>
        </div>
        <button
          onClick={exportCsv}
          disabled={exporting || !summary?.responses}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold hover:bg-slate-700 disabled:opacity-40"
          title="CSV seudonimizado: sin nombre ni correo"
        >
          <FaDownload /> {exporting ? 'Exportando…' : 'Exportar CSV'}
        </button>
      </div>

      {error && <p className="text-sm text-red-400">No se pudo cargar la encuesta: {error}</p>}
      {!error && !summary && <p className="text-sm text-slate-500 animate-pulse">Cargando…</p>}

      {summary && (
        <>
          <div className={`grid grid-cols-2 ${isTeacher ? 'sm:grid-cols-3' : 'sm:grid-cols-4'} gap-2 mb-4`}>
            <Tile value={summary.responses} label="Respuestas" />
            <Tile value={summary.students ? `${Math.round((summary.responses / summary.students) * 100)} %` : '—'} label={isTeacher ? 'Del profesorado' : 'De los alumnos'} />
            {!isTeacher && <Tile value={summary.consent_grades} label="Enlace con notas" />}
            <Tile value={summary.declined} label="No participan" />
          </div>
          {!isTeacher && Object.keys(summary.by_group).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {Object.entries(summary.by_group).sort((a, b) => b[1] - a[1]).map(([g, n]) => (
                <span key={g} className="text-xs bg-slate-800 text-slate-300 rounded-full px-3 py-1">
                  {formatGroup(g)}: <strong className="text-white">{n}</strong>
                </span>
              ))}
            </div>
          )}
          {summary.last_response && (
            <p className="text-xs text-slate-500 mt-3">
              Última respuesta: {new Date(summary.last_response).toLocaleString('es-ES')}
            </p>
          )}
        </>
      )}
    </section>
  )
}

function Tile({ value, label }: { value: number | string, label: string }) {
  return (
    <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-3 text-center">
      <div className="text-xl font-bold text-white leading-none">{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mt-1">{label}</div>
    </div>
  )
}
