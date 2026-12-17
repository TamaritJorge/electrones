-- =====================================================================
-- Encuesta a profesores (paper v2, sección 4.2), en el mismo enlace oculto.
--
-- - Cada encuesta declara su público (audience): 'student' o 'admin'.
--   El enlace /encuesta/<token> muestra la que corresponde al rol del usuario.
-- - Encuesta de profesores: SUS del panel de profesor + carga docente,
--   incidencias, si la volverían a usar y qué cambiarían. Sin recompensa.
-- - Compatible con la página ya desplegada (sigue devolviendo is_student).
-- =====================================================================

ALTER TABLE public.survey_definitions
  ADD COLUMN audience text NOT NULL DEFAULT 'student' CHECK (audience IN ('student', 'admin'));

-- ---------------------------------------------------------------------
-- Validación de la encuesta de profesores
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.survey_validate_teacher_answers(p_answers jsonb)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $function$
DECLARE
  v_sus     text[] := ARRAY['sus_1','sus_2','sus_3','sus_4','sus_5','sus_6','sus_7','sus_8','sus_9','sus_10'];
  v_open    text[] := ARRAY['prof_incidencias_texto','prof_cambios'];
  v_allowed text[];
  v_key     text;
  v_val     jsonb;
BEGIN
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' THEN
    RETURN 'Formato de respuestas no válido';
  END IF;
  IF pg_column_size(p_answers) > 20000 THEN
    RETURN 'Respuestas demasiado largas';
  END IF;

  v_allowed := v_sus || v_open || ARRAY['prof_minutos_clase','prof_minutos_semana','prof_incidencias','prof_volveria'];

  FOR v_key IN SELECT jsonb_object_keys(p_answers) LOOP
    IF NOT (v_key = ANY (v_allowed)) THEN
      RETURN 'Pregunta desconocida: ' || v_key;
    END IF;
  END LOOP;

  FOREACH v_key IN ARRAY v_sus LOOP
    v_val := p_answers -> v_key;
    IF v_val IS NULL OR jsonb_typeof(v_val) <> 'number'
       OR (v_val #>> '{}') NOT IN ('1','2','3','4','5') THEN
      RETURN 'Falta o no es válida la respuesta ' || v_key;
    END IF;
  END LOOP;

  v_val := p_answers -> 'prof_minutos_clase';
  IF v_val IS NULL OR jsonb_typeof(v_val) <> 'string'
     OR (v_val #>> '{}') NOT IN ('menos_1', '1_2', '3_5', '6_10', 'mas_10') THEN
    RETURN 'Falta o no es válida la respuesta prof_minutos_clase';
  END IF;

  v_val := p_answers -> 'prof_minutos_semana';
  IF v_val IS NULL OR jsonb_typeof(v_val) <> 'string'
     OR (v_val #>> '{}') NOT IN ('0', 'menos_15', '15_30', '30_60', 'mas_60') THEN
    RETURN 'Falta o no es válida la respuesta prof_minutos_semana';
  END IF;

  v_val := p_answers -> 'prof_incidencias';
  IF v_val IS NULL OR jsonb_typeof(v_val) <> 'string'
     OR (v_val #>> '{}') NOT IN ('ninguna', 'alguna', 'frecuentes') THEN
    RETURN 'Falta o no es válida la respuesta prof_incidencias';
  END IF;

  v_val := p_answers -> 'prof_volveria';
  IF v_val IS NULL OR jsonb_typeof(v_val) <> 'string'
     OR (v_val #>> '{}') NOT IN ('si', 'con_cambios', 'no') THEN
    RETURN 'Falta o no es válida la respuesta prof_volveria';
  END IF;

  FOREACH v_key IN ARRAY v_open LOOP
    v_val := p_answers -> v_key;
    IF v_val IS NOT NULL AND (jsonb_typeof(v_val) <> 'string' OR char_length(v_val #>> '{}') > 1000) THEN
      RETURN 'Respuesta no válida en ' || v_key;
    END IF;
  END LOOP;

  RETURN NULL;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.survey_validate_teacher_answers(jsonb) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- Estado: elegibilidad según el público de la encuesta
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_survey_status(p_survey_key text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid      uuid := auth.uid();
  v_def      public.survey_definitions%ROWTYPE;
  v_role     text;
  v_cons     public.survey_consents%ROWTYPE;
  v_eligible boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('status', 'no_session');
  END IF;

  SELECT * INTO v_def FROM public.survey_definitions WHERE survey_key = p_survey_key;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  v_eligible := (v_role = v_def.audience OR v_uid = ANY (v_def.test_user_ids));

  IF EXISTS (SELECT 1 FROM public.survey_responses WHERE user_id = v_uid AND survey_key = p_survey_key) THEN
    RETURN jsonb_build_object('status', 'completed');
  END IF;

  IF NOT v_def.is_active OR now() < v_def.opens_at OR (v_def.closes_at IS NOT NULL AND now() >= v_def.closes_at) THEN
    RETURN jsonb_build_object('status', 'closed');
  END IF;

  SELECT * INTO v_cons FROM public.survey_consents WHERE user_id = v_uid AND survey_key = p_survey_key;

  RETURN jsonb_build_object(
    'status', 'open',
    'audience', v_def.audience,
    'eligible', v_eligible,
    'is_student', v_eligible,   -- compatibilidad con la versión anterior de la página
    'title', v_def.title,
    'consent_text', v_def.consent_text,
    'consent_text_version', v_def.consent_text_version,
    'reward_electrons', v_def.reward_electrons,
    'refused_before', COALESCE(v_cons.consent_usage = false, false)
  );
END;
$function$;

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
  IF NOT (EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = v_def.audience)
          OR v_uid = ANY (v_def.test_user_ids)) THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Esta encuesta no es para tu tipo de cuenta');
  END IF;

  INSERT INTO public.survey_consents (user_id, survey_key, consent_usage, consent_grades, consent_text_version)
  VALUES (v_uid, p_survey_key, false, false, p_consent_version)
  ON CONFLICT (user_id, survey_key) DO NOTHING;

  RETURN jsonb_build_object('status', 'ok');
END;
$function$;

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

  SELECT * INTO v_def FROM public.survey_definitions WHERE survey_key = p_survey_key;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Encuesta no encontrada');
  END IF;

  IF NOT (EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = v_def.audience)
          OR v_uid = ANY (v_def.test_user_ids)) THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Esta encuesta no es para tu tipo de cuenta');
  END IF;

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

  SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) INTO v_answers
  FROM jsonb_each(COALESCE(p_answers, '{}'::jsonb))
  WHERE NOT (jsonb_typeof(value) = 'string' AND btrim(value #>> '{}') = '');

  v_error := CASE v_def.audience
               WHEN 'admin' THEN public.survey_validate_teacher_answers(v_answers)
               ELSE public.survey_validate_answers(v_answers)
             END;
  IF v_error IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'error', 'message', v_error);
  END IF;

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

  -- La encuesta de profesores no enlaza con notas
  INSERT INTO public.survey_consents (user_id, survey_key, consent_usage, consent_grades, consent_text_version)
  VALUES (v_uid, p_survey_key, true,
          CASE WHEN v_def.audience = 'student' THEN COALESCE(p_consent_grades, false) ELSE false END,
          p_consent_version)
  ON CONFLICT (user_id, survey_key) DO UPDATE
    SET consent_usage        = true,
        consent_grades       = EXCLUDED.consent_grades,
        consent_text_version = EXCLUDED.consent_text_version,
        updated_at           = now();

  IF v_def.reward_electrons > 0 THEN
    INSERT INTO public.transactions (user_id, amount, concept)
    VALUES (v_uid, v_def.reward_electrons, v_def.reward_concept);
  END IF;

  RETURN jsonb_build_object('status', 'ok', 'reward', v_def.reward_electrons);
END;
$function$;

-- Resumen: el denominador es el público de cada encuesta
CREATE OR REPLACE FUNCTION public.get_survey_summary(p_survey_key text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_audience text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'Solo administradores' USING ERRCODE = '42501';
  END IF;

  SELECT audience INTO v_audience FROM public.survey_definitions WHERE survey_key = p_survey_key;

  RETURN jsonb_build_object(
    'responses',      (SELECT count(*) FROM public.survey_responses WHERE survey_key = p_survey_key),
    'consent_grades', (SELECT count(*) FROM public.survey_consents c
                        JOIN public.survey_responses r USING (user_id, survey_key)
                        WHERE c.survey_key = p_survey_key AND c.consent_grades),
    'declined',       (SELECT count(*) FROM public.survey_consents c
                        WHERE c.survey_key = p_survey_key AND NOT c.consent_usage
                          AND NOT EXISTS (SELECT 1 FROM public.survey_responses r
                                          WHERE r.user_id = c.user_id AND r.survey_key = c.survey_key)),
    'students',       (SELECT count(*) FROM public.profiles WHERE role = COALESCE(v_audience, 'student')),
    'by_group',       (SELECT COALESCE(jsonb_object_agg(g, n), '{}'::jsonb) FROM (
                         SELECT COALESCE(p.student_group, 'Sin grupo') AS g, count(*) AS n
                         FROM public.survey_responses r JOIN public.profiles p ON p.id = r.user_id
                         WHERE r.survey_key = p_survey_key
                         GROUP BY 1) t),
    'last_response',  (SELECT max(created_at) FROM public.survey_responses WHERE survey_key = p_survey_key)
  );
END;
$function$;

-- ---------------------------------------------------------------------
-- Encuesta de profesores de este semestre (texto de consentimiento: BORRADOR)
-- ---------------------------------------------------------------------
INSERT INTO public.survey_definitions
  (survey_key, title, audience, consent_text, consent_text_version, reward_electrons, reward_concept)
VALUES (
  'profesores_2026_27_s1',
  'Encuesta al profesorado',
  'admin',
  $consent$Esta breve encuesta recoge la experiencia del profesorado que ha usado Electrones en clase este semestre. Forma parte del mismo proyecto de investigación docente que la encuesta a alumnos.

Te llevará unos 3 minutos. Participar es voluntario.

Tus respuestas se analizarán sin tu nombre ni tu correo y solo se publicarán resultados agregados. Como el profesorado participante es un grupo pequeño, las respuestas abiertas solo se citarán de forma anónima y sin detalles que permitan identificarte.

Puedes retirar tu consentimiento en cualquier momento escribiendo a los responsables del estudio; tus respuestas se eliminarán del análisis.$consent$,
  'v1',
  0,
  'Encuesta profesorado'
);

INSERT INTO private.survey_secrets (survey_key) VALUES ('profesores_2026_27_s1');

-- ---------------------------------------------------------------------
-- Exportación: en la encuesta de profesores no se exporta la titulación
-- (grupo muy pequeño: identificaría a la persona)
-- ---------------------------------------------------------------------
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
  v_secret   text;
  v_audience text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'Solo administradores' USING ERRCODE = '42501';
  END IF;

  SELECT s.pid_secret INTO v_secret FROM private.survey_secrets s WHERE s.survey_key = p_survey_key;
  IF v_secret IS NULL THEN
    RAISE EXCEPTION 'Encuesta sin secreto de seudonimización';
  END IF;
  SELECT d.audience INTO v_audience FROM public.survey_definitions d WHERE d.survey_key = p_survey_key;

  RETURN QUERY
  SELECT
    left(encode(extensions.hmac(r.user_id::text, v_secret, 'sha256'), 'hex'), 12) AS pid,
    r.created_at,
    r.device_type,
    CASE WHEN v_audience = 'student' THEN p.student_group END AS titulacion,
    c.consent_grades,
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
