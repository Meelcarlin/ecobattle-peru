
import { timingSafeEqual } from "node:crypto";

export default {
  async fetch(request) {

    const responder = (datos, status = 200) =>
      Response.json(datos, {
        status,
        headers: {
          "Cache-Control": "private, no-store"
        }
      });

    if (request.method !== "GET") {
      return responder({
        mensaje: "Metodo no permitido"
      }, 405);
    }

    const url = process.env.SUPABASE_URL?.trim();
    const key = process.env.SUPABASE_SECRET_KEY?.trim();
    const token = process.env.ECOBATTLE_PILOT_TOKEN;

    if (!url || !key || !token ||
        token.length < 32 ||
        !key.startsWith("sb_secret_")) {

      return responder({
        mensaje: "Configuracion incompleta"
      }, 500);

    }

    const recibido =
      request.headers.get("x-pilot-token") || "";

    const a = Buffer.from(recibido);
    const b = Buffer.from(token);

    if (a.length !== b.length ||
        !timingSafeEqual(a, b)) {

      return responder({
        mensaje: "Acceso no autorizado"
      }, 401);

    }

    try {

      const parametros = new URL(request.url);
      const offset = Number(
        parametros.searchParams.get("offset") ?? "0"
      );

      if (!Number.isSafeInteger(offset) ||
          offset < 0) {

        return responder({
          mensaje: "Pagina no valida"
        }, 400);

      }

      const consulta = new URL(
        url.replace(/\/+$/, "") + "/rest/v1/reportes"
      );

      consulta.searchParams.set(
        "select",
        "id,fecha_reporte,distrito,zona,latitud,longitud,tipo_residuo,cantidad,estado,foto_url,fecha_atencion"
      );

      consulta.searchParams.set(
        "order",
        "fecha_reporte.desc,id.desc"
      );

      consulta.searchParams.set("limit", "201");
      consulta.searchParams.set("offset", String(offset));

      const respuesta = await fetch(consulta, {
        method: "GET",
        headers: {
          apikey: key,
          Accept: "application/json"
        }
      });

      if (!respuesta.ok) {

        return responder({
          mensaje: "No se pudieron consultar los reportes",
          codigo: respuesta.status
        }, 502);

      }

      const datos = await respuesta.json();

      const hayMas = datos.length > 200;

      const reportes = datos.slice(0, 200).map(
        ({ foto_url, ...reporte }) => ({
          ...reporte,
          tiene_foto: Boolean(foto_url)
        })
      );

      return responder({
        proyecto: "EcoBattle Peru",
        consultado: true,
        cantidad: reportes.length,
        siguiente_offset: hayMas ? offset + 200 : null,
        reportes
      });

    } catch {

      return responder({
        mensaje: "Error al consultar los reportes"
      }, 500);

    }

  }
};
