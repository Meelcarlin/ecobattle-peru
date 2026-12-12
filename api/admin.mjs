import { timingSafeEqual } from 'node:crypto';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fields='id,fecha_reporte,distrito,zona,direccion,tipo_residuo,cantidad,descripcion,estado,fecha_atencion';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'x-admin-token','X-Content-Type-Options':'nosniff'}});
export default {async fetch(req){
 if(!['GET','PATCH'].includes(req.method))return json({mensaje:'Metodo no permitido'},405);
 const url=process.env.SUPABASE_URL?.trim().replace(/\/+$/,'');
 const key=process.env.SUPABASE_SECRET_KEY?.trim();
 const secret=process.env.ECOBATTLE_ADMIN_TOKEN;
 if(!url||!key?.startsWith('sb_secret_')||!secret||secret.length<32||secret===process.env.ECOBATTLE_PILOT_TOKEN)return json({mensaje:'Configura una contraseña administrativa diferente de la piloto en Vercel.'},503);
 const a=Buffer.from(req.headers.get('x-admin-token')||''),b=Buffer.from(secret);
 if(a.length!==b.length||!timingSafeEqual(a,b))return json({mensaje:'Acceso administrativo no autorizado'},401);
 try{
 const target=new URL(url+'/rest/v1/reportes');
 target.searchParams.set('select',fields);
 const headers={apikey:key,Accept:'application/json'};
 if(req.method==='GET'){
 const offset=Number(new URL(req.url).searchParams.get('offset')??'0');
 if(!Number.isSafeInteger(offset)||offset<0||offset>10000)return json({mensaje:'Pagina no valida'},400);
 target.searchParams.set('order','fecha_reporte.desc,id.desc');target.searchParams.set('limit','201');target.searchParams.set('offset',String(offset));
 const res=await fetch(target,{headers,redirect:'error'});
 if(!res.ok)return json({mensaje:'No se pudieron consultar los reportes',codigo:res.status},502);
 const rows=await res.json();if(!Array.isArray(rows))return json({mensaje:'Respuesta inesperada'},502);
 return json({reportes:rows.slice(0,200),siguiente_offset:rows.length>200?offset+200:null});
 }
 if(!req.headers.get('content-type')?.startsWith('application/json'))return json({mensaje:'Formato no valido'},415);
 const raw=await req.text();if(raw.length>2048)return json({mensaje:'Solicitud demasiado grande'},413);
 let data;try{data=JSON.parse(raw)}catch{return json({mensaje:'JSON no valido'},400)}
 if(!data||!uuid.test(data.id||'')||!['Pendiente','Atendido'].includes(data.estado)||!['Pendiente','Atendido'].includes(data.anterior)||data.estado===data.anterior)return json({mensaje:'Cambio de estado no valido'},400);
 target.searchParams.set('id','eq.'+data.id);target.searchParams.set('estado','eq.'+data.anterior);
 const res=await fetch(target,{method:'PATCH',headers:{...headers,'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({estado:data.estado,fecha_atencion:data.estado==='Atendido'?new Date().toISOString():null}),redirect:'error'});
 if(!res.ok)return json({mensaje:'No se pudo cambiar el estado. Revisa permisos y restricciones de la tabla.',codigo:res.status},502);
 const rows=await res.json();if(!Array.isArray(rows)||rows.length!==1)return json({mensaje:'El reporte cambio o no existe. Actualiza los datos.'},409);
 return json({actualizado:true,reporte:rows[0]});
 }catch{return json({mensaje:'No se pudo completar la consulta. Verifica la base antes de reintentar.'},500)}
}};
