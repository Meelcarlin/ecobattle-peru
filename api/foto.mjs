import { timingSafeEqual } from 'node:crypto';

const BUCKET = 'fotos-reportes';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = {'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'Vary':'x-pilot-token'};
const json = (mensaje, status) => Response.json({mensaje}, {status, headers});
function tipoImagen(b) {
  if (b.length >= 3 && b[0]===255 && b[1]===216 && b[2]===255) return 'image/jpeg';
  if (b.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v)) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0,4))==='RIFF' && String.fromCharCode(...b.slice(8,12))==='WEBP') return 'image/webp';
  return null;
}
export default {
  async fetch(request) {
    if (request.method !== 'GET') return json('Metodo no permitido',405);
    const url=process.env.SUPABASE_URL?.trim().replace(/\/+$/,'');
    const key=process.env.SUPABASE_SECRET_KEY?.trim();
    const token=process.env.ECOBATTLE_PILOT_TOKEN;
    if (!url || !key?.startsWith('sb_secret_') || !token || token.length<32) return json('Configuracion incompleta',500);
    const a=Buffer.from(request.headers.get('x-pilot-token')||'');
    const b=Buffer.from(token);
    if (a.length!==b.length || !timingSafeEqual(a,b)) return json('Acceso no autorizado',401);
    const id=new URL(request.url).searchParams.get('id')||'';
    if (!uuid.test(id)) return json('Identificador no valido',400);
    try {
      const query=new URL(url+'/rest/v1/reportes');
      query.searchParams.set('select','id,foto_url');
      query.searchParams.set('id','eq.'+id);
      query.searchParams.set('limit','1');
      const r=await fetch(query,{headers:{apikey:key,Accept:'application/json'},redirect:'error'});
      if (!r.ok) return json('No se pudo consultar el reporte',502);
      const [row]=await r.json();
      if (!row?.foto_url) return json('Este reporte no tiene fotografia',404);
      // El registro de prueba usa el UUID del reporte como nombre del archivo.
      // Solo se permiten objetos de ese UUID dentro del bucket fijo.
      const base=String(row.id).toLowerCase();
      const nombre=String(row.foto_url).split(/[?#]/)[0].split('/').pop()||'';
      const posibles=['jpg','jpeg','png','webp'].map(ext=>base+'.'+ext);
      if (posibles.includes(nombre)) posibles.unshift(nombre);
      for (const archivo of new Set(posibles)) {
        const foto=await fetch(url+'/storage/v1/object/authenticated/'+BUCKET+'/'+encodeURIComponent(archivo),{headers:{apikey:key},redirect:'error'});
        if (!foto.ok) {
          if (foto.status===404 || foto.status===400) continue;
          return json('No se pudo acceder al almacenamiento (codigo '+foto.status+')',502);
        }
        const largo=Number(foto.headers.get('content-length')||0);
        if (largo>4*1024*1024) return json('Fotografia demasiado grande',413);
        const bytes=new Uint8Array(await foto.arrayBuffer());
        if (bytes.length>4*1024*1024) return json('Fotografia demasiado grande',413);
        const tipo=tipoImagen(bytes);
        if (!tipo) return json('Formato de imagen no admitido',415);
        return new Response(bytes,{headers:{...headers,'Content-Type':tipo,'Content-Disposition':'inline'}});
      }
      return json('No se encontro el archivo de la fotografia',404);
    } catch {
      return json('Error al consultar la fotografia',500);
    }
  }
};
