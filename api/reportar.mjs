
import { randomUUID, createHmac } from "node:crypto";
import { isIP } from "node:net";

export default {
  async fetch(request) {

    const responder = (datos, status = 200) =>
      Response.json(datos, {
        status,
        headers: { "Cache-Control": "no-store" }
      });

    const siteKey = process.env.TURNSTILE_SITE_KEY?.trim();
    const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
    if (request.method === "GET") {
      if (!siteKey || !secret) return responder({mensaje: "Verificacion no configurada"}, 503);
      return responder({siteKey});
    }
    if (request.method !== "POST") {
      return responder({mensaje: "Metodo no permitido"}, 405);
    }
    const url = process.env.SUPABASE_URL?.trim();
    const key = process.env.SUPABASE_SECRET_KEY?.trim();
    if (!url || !key?.startsWith("sb_secret_") || !siteKey || !secret) {
      return responder({mensaje: "Configuracion incompleta"}, 503);
    }
    // Vercel sobreescribe X-Forwarded-For para conexiones directas.
    const ip = (request.headers.get("x-forwarded-for") || "").trim();
    if (!isIP(ip)) return responder({mensaje: "No se pudo verificar la conexion"}, 503);
    const largo = Number(request.headers.get("content-length"));
    if (largo > 4 * 1024 * 1024 + 65536) {
      return responder({mensaje: "El envio supera el tamano permitido"}, 413);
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

      const token = form.get("cf-turnstile-response");
      if (typeof token !== "string" || !token || token.length > 2048) {
        return responder({mensaje: "Completa la verificacion de seguridad"}, 403);
      }
      let verificado;
      try {
        const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({secret, response: token}),
          signal: AbortSignal.timeout(8000)
        });
        if (!r.ok) throw new Error("siteverify");
        verificado = await r.json();
      } catch {
        return responder({mensaje: "Verificacion temporalmente no disponible"}, 503);
      }
      if (verificado.success !== true ||
          verificado.hostname !== "ecobattle-peru.vercel.app" ||
          verificado.action !== "reportar_residuos") {
        return responder({mensaje: "Verificacion invalida o vencida. Intenta nuevamente"}, 403);
      }
      // No se almacena la IP en claro. El identificador rota diariamente.
      const huella = createHmac("sha256", secret)
        .update(new Date().toISOString().slice(0, 10) + "|" + ip).digest("hex");
      const limite = await fetch(`${base}/rest/v1/rpc/ecobattle_reservar_envio_v6`, {
        method: "POST",
        headers: {apikey: key, "Content-Type": "application/json"},
        body: JSON.stringify({p_clave: huella}),
        signal: AbortSignal.timeout(8000)
      });
      if (!limite.ok) return responder({mensaje: "Control de envios no disponible"}, 503);
      const permitido = await limite.json();
      if (permitido === false) return responder({mensaje: "Limite temporal de envios alcanzado. Intenta mas tarde"}, 429);
      if (permitido !== true) return responder({mensaje: "Control de envios no disponible"}, 503);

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
