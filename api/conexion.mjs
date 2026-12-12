
export default {
  async fetch(request) {
    const responder = (datos, status = 200) =>
      Response.json(datos, {
        status,
        headers: { "Cache-Control": "no-store" }
      });

    if (request.method !== "GET") {
      return responder({ mensaje: "Metodo no permitido" }, 405);
    }

    const url = process.env.SUPABASE_URL?.trim();
    const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();

    if (!url || !key || !key.startsWith("sb_publishable_")) {
      return responder({
        conectado: false,
        mensaje: "Revisar variables de entorno"
      }, 500);
    }

    try {
      const respuesta = await fetch(
        `${url.replace(/\/$/, "")}/rest/v1/reportes?select=id&limit=0`,
        {
          headers: { apikey: key },
          signal: AbortSignal.timeout(10000)
        }
      );

      const datos = await respuesta.json();

      if (datos.code === "42501") {
        return responder({
          proyecto: "EcoBattle Peru",
          conectado: true,
          seguridad: "Acceso restringido",
          mensaje: "Conexion exitosa con Supabase"
        });
      }

      if (respuesta.ok) {
        return responder({
          conectado: true,
          mensaje: "Revisar permisos de lectura"
        });
      }

      return responder({
        conectado: false,
        mensaje: "Revisar conexion con Supabase",
        codigo: respuesta.status
      }, 502);

    } catch {
      return responder({
        conectado: false,
        mensaje: "Error de conexion"
      }, 500);
    }
  }
};
