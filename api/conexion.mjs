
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
        `${url.replace(/\/$/, "")}/auth/v1/health`,
        {
          headers: { apikey: key },
          signal: AbortSignal.timeout(10000)
        }
      );

      return responder({
        proyecto: "EcoBattle Peru",
        conectado: respuesta.ok,
        codigo: respuesta.status,
        mensaje: respuesta.ok
          ? "Conexion exitosa con Supabase"
          : "Revisar URL y clave publicable"
      }, respuesta.ok ? 200 : 502);

    } catch {
      return responder({
        conectado: false,
        mensaje: "Error de conexion"
      }, 500);
    }
  }
};
