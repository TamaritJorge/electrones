-- =====================================================================
-- Encuesta a alumnos de fin de curso (paper v2, sección 4.1)
--
-- - Una respuesta por cuenta y encuesta, no editable (restricción única).
-- - Solo se escribe mediante submit_survey(), que inserta respuesta,
--   consentimiento y la transacción de recompensa de forma atómica.
-- - La recompensa nunca se paga dos veces: solo se inserta la transacción
--   si la fila de respuesta se ha insertado en esta misma llamada.
-- - No crea logros ni notificaciones (la encuesta no debe delatarse).
-- - No modifica ninguna tabla existente.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------

CREATE TABLE public.survey_definitions (
  survey_key           text PRIMARY KEY,
  title                text NOT NULL,
  consent_text         text NOT NULL,          -- editable sin desplegar
  consent_text_version text NOT NULL,
  reward_electrons     integer NOT NULL DEFAULT 100 CHECK (reward_electrons >= 0),
  reward_concept       text NOT NULL DEFAULT 'Encuesta fin de curso',
  opens_at             timestamptz NOT NULL DEFAULT now(),
  closes_at            timestamptz,              -- NULL = abierta sin fecha de cierre
  is_active            boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.survey_consents (
  user_id              uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  survey_key           text NOT NULL REFERENCES public.survey_definitions(survey_key),
  consent_usage        boolean NOT NULL,
  consent_grades       boolean NOT NULL,
  consent_text_version text NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, survey_key),
  -- No se puede aceptar el enlace con notas sin aceptar el uso para investigación
  CONSTRAINT survey_consents_grades_requires_usage CHECK (consent_usage OR NOT consent_grades)
);

CREATE TABLE public.survey_responses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  survey_key  text NOT NULL REFERENCES public.survey_definitions(survey_key),
  answers     jsonb NOT NULL,
  device_type text CHECK (device_type IN ('mobile', 'tablet', 'desktop')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT survey_responses_one_per_user UNIQUE (user_id, survey_key)
);

-- Secreto para calcular seudónimos estables en la exportación.
-- Esquema privado: no expuesto por la API.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE private.survey_secrets (
  survey_key text PRIMARY KEY REFERENCES public.survey_definitions(survey_key),
  pid_secret text NOT NULL DEFAULT encode(extensions.gen_random_bytes(32), 'hex')
);
REVOKE ALL ON TABLE private.survey_secrets FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Permisos y RLS
--    Nadie escribe directamente: solo las funciones SECURITY DEFINER.
--    survey_definitions no es legible por la API (se lee con get_survey_status).
-- ---------------------------------------------------------------------

ALTER TABLE public.survey_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_consents    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_responses   ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.survey_definitions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.survey_consents    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.survey_responses   FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.survey_consents  TO authenticated;
GRANT SELECT ON TABLE public.survey_responses TO authenticated;

CREATE POLICY "Ver mi consentimiento" ON public.survey_consents
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Admins ven todos los consentimientos" ON public.survey_consents
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'));

CREATE POLICY "Ver mi respuesta" ON public.survey_responses
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Admins ven todas las respuestas" ON public.survey_responses
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'));

-- ---------------------------------------------------------------------
-- 3. Validación de respuestas
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.survey_validate_answers(p_answers jsonb)
RETURNS text            -- NULL si es válido; mensaje de error si no
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $function$
DECLARE
  v_likert   text[] := ARRAY['sus_1','sus_2','sus_3','sus_4','sus_5','sus_6','sus_7','sus_8','sus_9','sus_10',
                             'mot_1','mot_2','mot_3','mot_4','mot_5','mot_6','mot_7','mot_8','mot_9','mot_10'];
  v_mec      text[] := ARRAY['mec_qr','mec_logros','mec_ranking_ind','mec_ranking_equipos',
                             'mec_tienda','mec_cajas','mec_crowd_equipo','mec_crowd_global'];
  v_open     text[] := ARRAY['open_1','open_2','open_3'];
  v_allowed  text[];
  v_key      text;
  v_val      jsonb;
BEGIN
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RETURN 'Formato de respuestas no válido';
  END IF;
  IF pg_column_size(p_answers) > 20000 THEN
    RETURN 'Respuestas demasiado largas';
  END IF;

  v_allowed := v_likert || v_mec || v_open || ARRAY['ctx_matricula','ctx_asistencia_previa'];

  -- Solo claves conocidas
  FOR v_key IN SELECT jsonb_object_keys(p_answers) LOOP
    IF NOT (v_key = ANY (v_allowed)) THEN
      RETURN 'Pregunta desconocida: ' || v_key;
    END IF;
  END LOOP;

  -- Bloques A y B: obligatorios, enteros de 1 a 5
  FOREACH v_key IN ARRAY v_likert LOOP
    v_val := p_answers -> v_key;
    IF v_val IS NULL OR jsonb_typeof(v_val) <> 'number'
       OR (v_val #>> '{}') NOT IN ('1','2','3','4','5') THEN
      RETURN 'Falta o no es válida la respuesta ' || v_key;
    END IF;
  END LOOP;

  -- Bloque C: obligatorio, entero de 1 a 5 o "na" (No lo usé)
  FOREACH v_key IN ARRAY v_mec LOOP
    v_val := p_answers -> v_key;
    IF v_val IS NULL THEN
      RETURN 'Falta la respuesta ' || v_key;
    END IF;
    IF NOT (
      (jsonb_typeof(v_val) = 'number' AND (v_val #>> '{}') IN ('1','2','3','4','5'))
      OR (jsonb_typeof(v_val) = 'string' AND (v_val #>> '{}') = 'na')
    ) THEN
      RETURN 'Respuesta no válida en ' || v_key;
    END IF;
  END LOOP;

  -- Bloque D: opcional, texto de hasta 1000 caracteres
  FOREACH v_key IN ARRAY v_open LOOP
    v_val := p_answers -> v_key;
    IF v_val IS NOT NULL AND (jsonb_typeof(v_val) <> 'string' OR char_length(v_val #>> '{}') > 1000) THEN
      RETURN 'Respuesta no válida en ' || v_key;
    END IF;
  END LOOP;

  -- Bloque E: opcional, valores cerrados
  v_val := p_answers -> 'ctx_matricula';
  IF v_val IS NOT NULL AND (jsonb_typeof(v_val) <> 'string'
     OR (v_val #>> '{}') NOT IN ('primera', 'repetidor')) THEN
    RETURN 'Respuesta no válida en ctx_matricula';
  END IF;

  v_val := p_answers -> 'ctx_asistencia_previa';
  IF v_val IS NOT NULL AND (jsonb_typeof(v_val) <> 'string'
     OR (v_val #>> '{}') NOT IN ('casi_siempre', 'a_menudo', 'a_veces', 'casi_nunca')) THEN
    RETURN 'Respuesta no válida en ctx_asistencia_previa';
  END IF;

  RETURN NULL;
END;
$function$;

-- ---------------------------------------------------------------------
-- 4. Estado de la encuesta para el usuario que llama
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_survey_status(p_survey_key text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid  uuid := auth.uid();
  v_def  public.survey_definitions%ROWTYPE;
  v_role text;
  v_cons public.survey_consents%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('status', 'no_session');
  END IF;

  SELECT * INTO v_def FROM public.survey_definitions WHERE survey_key = p_survey_key;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;

  IF EXISTS (SELECT 1 FROM public.survey_responses WHERE user_id = v_uid AND survey_key = p_survey_key) THEN
    RETURN jsonb_build_object('status', 'completed');
  END IF;

  IF NOT v_def.is_active OR now() < v_def.opens_at OR (v_def.closes_at IS NOT NULL AND now() >= v_def.closes_at) THEN
    RETURN jsonb_build_object('status', 'closed');
  END IF;

  SELECT * INTO v_cons FROM public.survey_consents WHERE user_id = v_uid AND survey_key = p_survey_key;

  RETURN jsonb_build_object(
    'status', 'open',
    'is_student', v_role = 'student',
    'title', v_def.title,
    'consent_text', v_def.consent_text,
    'consent_text_version', v_def.consent_text_version,
    'reward_electrons', v_def.reward_electrons,
    'refused_before', COALESCE(v_cons.consent_usage = false, false)
  );
END;
$function$;

-- ---------------------------------------------------------------------
-- 5. Registrar que el alumno NO da su consentimiento (para la tasa de participación)
--    No sobrescribe un consentimiento afirmativo previo.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.decline_survey(p_survey_key text, p_consent_version text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_def public.survey_definitions%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Sin sesión');
  END IF;
  SELECT * INTO v_def FROM public.survey_definitions WHERE survey_key = p_survey_key;
  IF NOT FOUND OR p_consent_version IS DISTINCT FROM v_def.consent_text_version THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Encuesta no válida');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'student') THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Solo para alumnos');
  END IF;

  INSERT INTO public.survey_consents (user_id, survey_key, consent_usage, consent_grades, consent_text_version)
  VALUES (v_uid, p_survey_key, false, false, p_consent_version)
  ON CONFLICT (user_id, survey_key) DO NOTHING;

  RETURN jsonb_build_object('status', 'ok');
END;
$function$;

-- ---------------------------------------------------------------------
-- 6. Enviar la encuesta: respuesta + consentimiento + recompensa, atómico
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.submit_survey(
  p_survey_key      text,
  p_consent_usage   boolean,
  p_consent_grades  boolean,
  p_consent_version text,
  p_answers         jsonb,
  p_device_type     text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid         uuid := auth.uid();
  v_def         public.survey_definitions%ROWTYPE;
  v_error       text;
  v_response_id uuid;
  v_answers     jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Sin sesión');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'student') THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'La encuesta es solo para alumnos');
  END IF;

  SELECT * INTO v_def FROM public.survey_definitions WHERE survey_key = p_survey_key;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Encuesta no encontrada');
  END IF;

  -- Ya respondida: no se toca nada ni se paga
  IF EXISTS (SELECT 1 FROM public.survey_responses WHERE user_id = v_uid AND survey_key = p_survey_key) THEN
    RETURN jsonb_build_object('status', 'already_done');
  END IF;

  IF NOT v_def.is_active OR now() < v_def.opens_at OR (v_def.closes_at IS NOT NULL AND now() >= v_def.closes_at) THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'La encuesta está cerrada');
  END IF;

  IF p_consent_version IS DISTINCT FROM v_def.consent_text_version THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'El texto del consentimiento ha cambiado. Recarga la página.');
  END IF;

  IF p_consent_usage IS NOT TRUE THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Sin consentimiento no se puede enviar la encuesta');
  END IF;

  -- Quitar textos abiertos vacíos antes de validar y guardar
  SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) INTO v_answers
  FROM jsonb_each(COALESCE(p_answers, '{}'::jsonb))
  WHERE NOT (jsonb_typeof(value) = 'string' AND btrim(value #>> '{}') = '');

  v_error := public.survey_validate_answers(v_answers);
  IF v_error IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'error', 'message', v_error);
  END IF;

  -- La restricción única garantiza una sola fila aunque lleguen llamadas simultáneas:
  -- la segunda espera a que termine la primera y no inserta nada.
  INSERT INTO public.survey_responses (user_id, survey_key, answers, device_type)
  VALUES (
    v_uid, p_survey_key, v_answers,
    CASE WHEN p_device_type IN ('mobile', 'tablet', 'desktop') THEN p_device_type END
  )
  ON CONFLICT (user_id, survey_key) DO NOTHING
  RETURNING id INTO v_response_id;

  IF v_response_id IS NULL THEN
    RETURN jsonb_build_object('status', 'already_done');
  END IF;

  INSERT INTO public.survey_consents (user_id, survey_key, consent_usage, consent_grades, consent_text_version)
  VALUES (v_uid, p_survey_key, true, COALESCE(p_consent_grades, false), p_consent_version)
  ON CONFLICT (user_id, survey_key) DO UPDATE
    SET consent_usage        = true,
        consent_grades       = EXCLUDED.consent_grades,
        consent_text_version = EXCLUDED.consent_text_version,
        updated_at           = now();

  -- Recompensa: el trigger on_transaction_added actualiza current_balance y lifetime_score
  IF v_def.reward_electrons > 0 THEN
    INSERT INTO public.transactions (user_id, amount, concept)
    VALUES (v_uid, v_def.reward_electrons, v_def.reward_concept);
  END IF;

  RETURN jsonb_build_object('status', 'ok', 'reward', v_def.reward_electrons);
END;
$function$;

-- ---------------------------------------------------------------------
-- 7. Administración: recuento y exportación seudonimizada
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_survey_summary(p_survey_key text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'Solo administradores' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'responses',      (SELECT count(*) FROM public.survey_responses WHERE survey_key = p_survey_key),
    'consent_grades', (SELECT count(*) FROM public.survey_consents c
                        JOIN public.survey_responses r USING (user_id, survey_key)
                        WHERE c.survey_key = p_survey_key AND c.consent_grades),
    'declined',       (SELECT count(*) FROM public.survey_consents c
                        WHERE c.survey_key = p_survey_key AND NOT c.consent_usage
                          AND NOT EXISTS (SELECT 1 FROM public.survey_responses r
                                          WHERE r.user_id = c.user_id AND r.survey_key = c.survey_key)),
    'students',       (SELECT count(*) FROM public.profiles WHERE role = 'student'),
    'by_group',       (SELECT COALESCE(jsonb_object_agg(g, n), '{}'::jsonb) FROM (
                         SELECT COALESCE(p.student_group, 'Sin grupo') AS g, count(*) AS n
                         FROM public.survey_responses r JOIN public.profiles p ON p.id = r.user_id
                         WHERE r.survey_key = p_survey_key
                         GROUP BY 1) t),
    'last_response',  (SELECT max(created_at) FROM public.survey_responses WHERE survey_key = p_survey_key)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_survey_export(p_survey_key text)
RETURNS TABLE (
  pid            text,
  created_at     timestamptz,
  device_type    text,
  titulacion     text,
  consent_grades boolean,
  sus_score      numeric,
  answers        jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_secret text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'Solo administradores' USING ERRCODE = '42501';
  END IF;

  SELECT s.pid_secret INTO v_secret FROM private.survey_secrets s WHERE s.survey_key = p_survey_key;
  IF v_secret IS NULL THEN
    RAISE EXCEPTION 'Encuesta sin secreto de seudonimización';
  END IF;

  -- Solo respuestas con consentimiento de uso. Sin nombre, correo ni user_id.
  RETURN QUERY
  SELECT
    left(encode(extensions.hmac(r.user_id::text, v_secret, 'sha256'), 'hex'), 12) AS pid,
    r.created_at,
    r.device_type,
    p.student_group AS titulacion,
    c.consent_grades,
    -- SUS: impares (respuesta - 1), pares (5 - respuesta), suma x 2,5
    (
      ((r.answers->>'sus_1')::int - 1) + (5 - (r.answers->>'sus_2')::int) +
      ((r.answers->>'sus_3')::int - 1) + (5 - (r.answers->>'sus_4')::int) +
      ((r.answers->>'sus_5')::int - 1) + (5 - (r.answers->>'sus_6')::int) +
      ((r.answers->>'sus_7')::int - 1) + (5 - (r.answers->>'sus_8')::int) +
      ((r.answers->>'sus_9')::int - 1) + (5 - (r.answers->>'sus_10')::int)
    ) * 2.5 AS sus_score,
    r.answers
  FROM public.survey_responses r
  JOIN public.profiles p ON p.id = r.user_id
  JOIN public.survey_consents c ON c.user_id = r.user_id AND c.survey_key = r.survey_key
  WHERE r.survey_key = p_survey_key AND c.consent_usage
  ORDER BY r.created_at;
END;
$function$;

-- Solo usuarios con sesión pueden llamar a las funciones
REVOKE EXECUTE ON FUNCTION public.survey_validate_answers(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_survey_status(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.decline_survey(text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.submit_survey(text, boolean, boolean, text, jsonb, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_survey_summary(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_survey_export(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_survey_status(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decline_survey(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_survey(text, boolean, boolean, text, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_survey_summary(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_survey_export(text) TO authenticated;

-- ---------------------------------------------------------------------
-- 8. Encuesta de este semestre
--    El texto del consentimiento es un BORRADOR: debe validarlo la Comisión
--    Deontológica / DPD de la UJI. Para cambiarlo, actualizar consent_text y
--    subir consent_text_version (los envíos con la versión anterior se rechazan).
-- ---------------------------------------------------------------------

INSERT INTO public.survey_definitions (survey_key, title, consent_text, consent_text_version, reward_electrons, reward_concept)
VALUES (
  'alumnos_2026_27_s1',
  'Encuesta de fin de curso',
  $consent$Esta encuesta forma parte de un proyecto de investigación docente sobre el uso de Electrones en la asignatura. La responsable es el profesorado de la asignatura en la Universitat Jaume I.

Te llevará unos 3 minutos. Participar es voluntario y no afecta en nada a tu nota. Si no quieres participar, puedes seguir usando la app con total normalidad.

Si participas, tus respuestas y tus datos de uso de la app (fichajes, electrones, compras, logros) se analizarán seudonimizados: sin tu nombre ni tu correo. Solo se publicarán resultados agregados, nunca datos individuales.

Por completar la encuesta recibirás 100 electrones. La cantidad es la misma para todos, sean cuales sean tus respuestas.

Puedes retirar tu consentimiento en cualquier momento escribiendo al profesorado de la asignatura por Aula Virtual; tus datos se eliminarán del análisis.$consent$,
  'v1',
  100,
  'Encuesta fin de curso'
);

INSERT INTO private.survey_secrets (survey_key) VALUES ('alumnos_2026_27_s1');
