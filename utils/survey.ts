// Ruta: utils/survey.ts
// Definición de la encuesta de fin de curso a alumnos (paper v2, sección 4.1).
// Las claves de las respuestas son estables: no cambiarlas una vez abierta la encuesta,
// porque son las columnas del análisis. La validación definitiva se hace en la base
// de datos (survey_validate_answers).

export const SURVEY_KEY = 'alumnos_2026_27_s1'

// Prefijo de la ruta oculta; el token secreto va detrás (/encuesta/<token>)
export const SURVEY_PATH_PREFIX = '/encuesta/'

export type LikertItem = { key: string, text: string }

// Bloque A: System Usability Scale, versión validada en español de
// Sevilla-Gonzalez et al. (2020), JMIR Human Factors 7(4):e21161, doi 10.2196/21161.
// NO cambiar el orden ni el sentido: impares positivos, pares negativos.
// Única adaptación: "confiado/a" en el ítem 9 (el original dice "confiado").
export const SUS_ITEMS: LikertItem[] = [
  { key: 'sus_1', text: 'Me gustaría usar esta herramienta frecuentemente.' },
  { key: 'sus_2', text: 'Considero que esta herramienta es innecesariamente compleja.' },
  { key: 'sus_3', text: 'Considero que la herramienta es fácil de usar.' },
  { key: 'sus_4', text: 'Considero necesario el apoyo de personal experto para poder utilizar esta herramienta.' },
  { key: 'sus_5', text: 'Considero que las funciones de la herramienta están bien integradas.' },
  { key: 'sus_6', text: 'Considero que la herramienta presenta muchas contradicciones.' },
  { key: 'sus_7', text: 'Imagino que la mayoría de las personas aprenderían a usar esta herramienta rápidamente.' },
  { key: 'sus_8', text: 'Considero que el uso de esta herramienta es tedioso.' },
  { key: 'sus_9', text: 'Me sentí muy confiado/a al usar la herramienta.' },
  { key: 'sus_10', text: 'Necesité saber bastantes cosas antes de poder empezar a usar esta herramienta.' },
]

// Bloque B: motivación y percepción. Los ítems 3 y 6 van en sentido contrario a propósito.
export const MOT_ITEMS: LikertItem[] = [
  { key: 'mot_1', text: 'Electrones me motivó a asistir a clase.' },
  { key: 'mot_2', text: 'Electrones me motivó a participar más en clase.' },
  { key: 'mot_3', text: 'Habría asistido igual aunque no existiera la app.' },
  { key: 'mot_4', text: 'Las recompensas de la tienda me parecieron útiles para preparar la asignatura.' },
  { key: 'mot_5', text: 'Competir en el ranking me resultó motivador.' },
  { key: 'mot_6', text: 'El ranking me generó presión o malestar.' },
  { key: 'mot_7', text: 'Formar parte de un equipo me hizo sentir más implicado/a.' },
  { key: 'mot_8', text: 'Aportar a las campañas colectivas me pareció que merecía la pena.' },
  { key: 'mot_9', text: 'El reparto de electrones me pareció justo.' },
  { key: 'mot_10', text: 'Recomendaría usar Electrones en otras asignaturas.' },
]

// Bloque C: valoración de cada mecánica (1 a 5, o "na" = No lo usé)
export const MEC_ITEMS: LikertItem[] = [
  { key: 'mec_qr', text: 'Fichaje por QR' },
  { key: 'mec_logros', text: 'Logros' },
  { key: 'mec_ranking_ind', text: 'Ranking individual' },
  { key: 'mec_ranking_equipos', text: 'Ranking de equipos' },
  { key: 'mec_tienda', text: 'Tienda' },
  { key: 'mec_cajas', text: 'Cajas de Alto Voltaje' },
  { key: 'mec_crowd_equipo', text: 'Colectas de equipo (compras en grupo con tu equipo)' },
  { key: 'mec_crowd_global', text: 'Colectas globales (compras de toda la clase)' },
]

// Bloque D: preguntas abiertas (opcionales)
export const OPEN_ITEMS: LikertItem[] = [
  { key: 'open_1', text: '¿Qué es lo que más te ha gustado de Electrones?' },
  { key: 'open_2', text: '¿Qué cambiarías o eliminarías?' },
  { key: 'open_3', text: 'Si dejaste de usar la app o de fichar, ¿por qué?' },
]
export const OPEN_MAX_LENGTH = 1000

// Bloque E: contexto (opcional)
export const CTX_MATRICULA = [
  { value: 'primera', label: 'Primera matrícula' },
  { value: 'repetidor', label: 'Repito la asignatura' },
]
export const CTX_ASISTENCIA_PREVIA = [
  { value: 'casi_siempre', label: 'Casi siempre (más del 80 %)' },
  { value: 'a_menudo', label: 'A menudo (50–80 %)' },
  { value: 'a_veces', label: 'A veces (20–50 %)' },
  { value: 'casi_nunca', label: 'Casi nunca (menos del 20 %)' },
]

export const AGREEMENT_LABELS = { low: 'Totalmente en desacuerdo', high: 'Totalmente de acuerdo' }
export const RATING_LABELS = { low: 'Muy mal', high: 'Muy bien' }

// =====================================================================
// Encuesta al profesorado (paper v2, sección 4.2). Mismo enlace: la página
// muestra esta a las cuentas con rol 'admin'. Validación en la base de datos
// (survey_validate_teacher_answers). Claves estables.
// =====================================================================

export const TEACHER_SURVEY_KEY = 'profesores_2026_27_s1'

// SUS aplicado al panel de profesor: mismos ítems validados (hablan de "la herramienta"),
// la instrucción aclara que la herramienta es el panel de profesor.
export const TEACHER_SUS_INTRO =
  'Piensa en el panel de profesor de Electrones (abrir sesiones con QR, dar electrones, consultar estadísticas) e indica tu grado de acuerdo con cada frase.'

export const TEACHER_MINUTOS_CLASE = [
  { value: 'menos_1', label: 'Menos de 1 minuto' },
  { value: '1_2', label: '1–2 minutos' },
  { value: '3_5', label: '3–5 minutos' },
  { value: '6_10', label: '6–10 minutos' },
  { value: 'mas_10', label: 'Más de 10 minutos' },
]

export const TEACHER_MINUTOS_SEMANA = [
  { value: '0', label: 'Nada' },
  { value: 'menos_15', label: 'Menos de 15 minutos' },
  { value: '15_30', label: '15–30 minutos' },
  { value: '30_60', label: '30–60 minutos' },
  { value: 'mas_60', label: 'Más de 1 hora' },
]

export const TEACHER_INCIDENCIAS = [
  { value: 'ninguna', label: 'Ninguna' },
  { value: 'alguna', label: 'Alguna puntual' },
  { value: 'frecuentes', label: 'Frecuentes' },
]

export const TEACHER_VOLVERIA = [
  { value: 'si', label: 'Sí, tal como está' },
  { value: 'con_cambios', label: 'Sí, con cambios' },
  { value: 'no', label: 'No' },
]

// Cookie con la ruta a la que volver tras el login de Google
export const POST_LOGIN_COOKIE = 'post_login_redirect'

// Solo admite rutas internas de la encuesta (evita redirecciones abiertas tras el login)
export function isSafeSurveyRedirect(path: string | null | undefined): path is string {
  return !!path && path.startsWith(SURVEY_PATH_PREFIX) && /^\/encuesta\/[A-Za-z0-9_-]{8,64}$/.test(path)
}
