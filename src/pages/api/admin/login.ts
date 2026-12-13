import type { APIRoute } from 'astro';
import { checkPassword, startSession } from '../../../lib/auth';

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const password = String(form.get('password') ?? '');

  if (!checkPassword(password)) {
    // Jeda kecil supaya tebak-tebakan password lebih lambat.
    await new Promise((r) => setTimeout(r, 800));
    return redirect('/admin/login?error=1', 303);
  }

  startSession(cookies);
  return redirect('/admin', 303);
};
