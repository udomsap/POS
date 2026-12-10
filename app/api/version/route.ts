import build from '@/lib/build-version.json';

export const dynamic='force-dynamic';

export function GET(){
  return Response.json(build,{headers:{'Cache-Control':'no-store, max-age=0','CDN-Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
