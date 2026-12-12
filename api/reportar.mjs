
import { randomUUID, timingSafeEqual } from "node:crypto";

export default {
  async fetch(request) {

    const responder = (datos, status = 200) =>
      Response.json(datos, {
        status,
        headers: { "Cache-Control": "no-store" }
      });

    if (request.method !== "POST") {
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

    const base = url.replace(/\/+$/, "");

    try {

      const form = await request.formData();

      const texto = nombre =>
        String(form.get(nombre) ?? "").trim();

      const distrito = texto("distrito");
      const zona = texto("zona");
      const direccion = texto("direccion");
      const tipo = texto("tipo_residuo");
      const cantidad = texto("cantidad");
      const descripcion = texto("descripcion");

      const latitud = Number(texto("latitud"));
      const longitud = Number(texto("longitud"));

      const tipos = [
        "Residuos domésticos",
        "Plásticos y reciclables",
        "Residuos orgánicos",
        "Desmonte de construcción",
        "Muebles y objetos voluminosos",
        "Residuos mixtos",
        "Otros"
      ];

      if (
        distrito !== "Chorrillos" ||
        !zona || zona.length > 100 ||
        !direccion || direccion.length > 200 ||
        !texto("latitud") ||
        !texto("longitud") ||
        !Number.isFinite(latitud) ||
        !Number.isFinite(longitud) ||
        latitud < -90 || latitud > 90 ||
        longitud < -180 || longitud > 180 ||
        !tipos.includes(tipo) ||
        !["Baja", "Media", "Alta"].includes(cantidad) ||
        descripcion.length > 500
      ) {
        return responder({
          mensaje: "Revisa los datos del reporte"
        }, 400);
      }

      const id = randomUUID();
      const foto = form.get("foto");
      let rutaFoto = null;

      if (foto !== null && typeof foto === "string") {
        return responder({
          mensaje: "Archivo no valido"
        }, 400);
      }

      if (foto && foto.size > 0) {

        if (foto.size > 4 * 1024 * 1024) {
          return responder({
            mensaje: "La foto supera los 4 MB"
          }, 400);
        }

        const bytes = Buffer.from(
          await foto.arrayBuffer()
        );

        let extension = null;

        if (foto.type === "image/jpeg" &&
            bytes.subarray(0, 3).toString("hex") === "ffd8ff") {
          extension = "jpg";
        }

        if (foto.type === "image/png" &&
            bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") {
          extension = "png";
        }

        if (foto.type === "image/webp" &&
            bytes.subarray(0, 4).toString() === "RIFF" &&
            bytes.subarray(8, 12).toString() === "WEBP") {
          extension = "webp";
        }

        if (!extension) {
          return responder({
            mensaje: "Formato de imagen no permitido"
          }, 400);
        }

        rutaFoto = `${id}.${extension}`;

        const subida = await fetch(
          `${base}/storage/v1/object/fotos-reportes/${rutaFoto}`,
          {
            method: "POST",
            headers: {
              apikey: key,
              "Content-Type": foto.type,
              "x-upsert": "false"
            },
            body: bytes
          }
        );

        if (!subida.ok) {
          return responder({
            mensaje: "No se pudo guardar la fotografia",
            codigo: subida.status
          }, 502);
        }
      }

      const reporte = {
        id,
        distrito,
        zona,
        direccion,
        latitud,
        longitud,
        tipo_residuo: tipo,
        cantidad,
        descripcion,
        foto_url: rutaFoto,
        estado: "Pendiente"
      };

      const guardado = await fetch(
        `${base}/rest/v1/reportes`,
        {
          method: "POST",
          headers: {
            apikey: key,
            "Content-Type": "application/json",
            Prefer: "return=minimal"
          },
          body: JSON.stringify(reporte)
        }
      );

      if (!guardado.ok) {
        return responder({
          mensaje: "No se pudo registrar el reporte",
          codigo: guardado.status
        }, 502);
      }

      return responder({
        registrado: true,
        id,
        mensaje: "Reporte registrado correctamente"
      }, 201);

    } catch {
      return responder({
        mensaje: "Error al procesar el reporte"
      }, 500);
    }
  }
};
