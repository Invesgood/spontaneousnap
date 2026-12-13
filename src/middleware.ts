import { defineMiddleware } from 'astro:middleware';
import { isAuthed } from './lib/auth';

const PUBLIC = new Set(['/admin/login', '/api/admin/login']);

export const onRequest = defineMiddleware((ctx, next) => {
  const path = ctx.url.pathname.replace(/\/+$/, '') || '/';
  const guarded = path === '/admin' || path.startsWith('/admin/') || path.startsWith('/api/admin/');

  if (guarded && !PUBLIC.has(path) && !isAuthed(ctx.cookies)) {
    if (path.startsWith('/api/')) {
      return Response.json({ error: 'Belum login' }, { status: 401 });
    }
    return ctx.redirect('/admin/login');
  }
  return next();
});
