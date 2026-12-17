// archivo : app/auth/callback/route.ts
import { createClient } from '@/utils/supabase/server'
import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { isSafeSurveyRedirect, POST_LOGIN_COOKIE } from '@/utils/survey'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')

  if (code) {
    // AHORA PONEMOS AWAIT AQUÍ PORQUE createClient ES ASÍNCRONO
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error) {
      // Si el login empezó desde la encuesta, volvemos a ella (solo rutas internas permitidas)
      const cookieStore = await cookies()
      const raw = cookieStore.get(POST_LOGIN_COOKIE)?.value
      const nextPath = raw ? decodeURIComponent(raw) : null
      const target = isSafeSurveyRedirect(nextPath) ? nextPath : '/'

      const response = NextResponse.redirect(`${origin}${target}`)
      if (raw) response.cookies.delete(POST_LOGIN_COOKIE)
      return response
    }
  }

  // Si algo falla, lo devolvemos al login con un error
  return NextResponse.redirect(`${origin}/login?error=auth`)
}
