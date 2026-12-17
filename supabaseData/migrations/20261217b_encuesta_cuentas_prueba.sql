-- =====================================================================
-- Encuesta: cuentas de prueba que pueden responder aunque no sean de alumno
-- (para verificar el flujo real con una cuenta de profesor).
-- Para habilitar / deshabilitar una cuenta:
--   UPDATE public.survey_definitions SET test_user_ids = ARRAY['<uuid>']::uuid[] WHERE survey_key = '...';
--   UPDATE public.survey_definitions SET test_user_ids = '{}' WHERE survey_key = '...';
-- =====================================================================

ALTER TABLE public.survey_definitions ADD COLUMN test_user_ids uuid[] NOT NULL DEFAULT '{}';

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
    'is_student', (v_role = 'student' OR v_uid = ANY (v_def.test_user_ids)),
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
  IF NOT (EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'student')
          OR v_uid = ANY (v_def.test_user_ids)) THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'Solo para alumnos');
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

  IF NOT (EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'student')
          OR v_uid = ANY (v_def.test_user_ids)) THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'La encuesta es solo para alumnos');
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
