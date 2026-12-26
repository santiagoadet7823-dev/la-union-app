# Librerías guardadas en el repo

`xlsx-0.20.3.tgz`: SheetJS, licencia Apache-2.0. Bajada el 26/12/2026 de `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, el sitio del
autor. En npm la última es la 0.18.5, que tiene dos fallas conocidas (CVE-2023-30533 y CVE-2024-22363). Está acá para que las publicaciones no
dependan de ese sitio. La huella está en `xlsx-0.20.3.tgz.sha256`.

Para actualizarla: bajar la nueva, anotar su huella, `npm install ./vendor/<archivo>` y correr `npm test`.
