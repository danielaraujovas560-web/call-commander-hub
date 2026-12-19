const MAX_RECORDS = 1000,
  MAX_BYTES = 8 * 1024 * 1024;
let activeExports = 0;
const headings = [
  "Data e hora",
  "Responsável",
  "ID do responsável",
  "Perfil",
  "Ação",
  "Tenant",
  "Recurso",
  "Resultado",
  "Erro",
  "Campos enviados (falha)",
  "Comparação",
  "IP de origem",
  "Origem",
  "Navegador / dispositivo",
];
const names = {
  success: "Concluído",
  failure: "Falha",
  unchanged: "Sem alteração",
  observed: "Alteração observada",
  unverified: "Não confirmado",
};
function row(item) {
  return [
    item.created_at,
    item.actor_name || "",
    item.actor_id || "",
    item.actor_role || "",
    item.action,
    item.tenant_id ?? "",
    item.resource_id || "",
    names[item.outcome] || item.outcome || "",
    item.error_code || "",
    (item.attempted || []).join(", "),
    item.changes ? JSON.stringify(item.changes) : "",
    item.source_ip || "",
    item.source_kind || "",
    item.user_agent || "",
  ];
}
function csvCell(v) {
  let s = String(v ?? "");
  if (/^[\s\p{Cf}]*[=+\-@]|^[\p{Cf} ]*[\t\r\n]/u.test(s.normalize("NFKC"))) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
async function exportAudit(audit, filters, format) {
  if (activeExports >= 2)
    throw Object.assign(Error("Exportações ocupadas. Tente novamente."), { status: 429 });
  activeExports++;
  try {
    return await buildExport(audit, filters, format);
  } finally {
    activeExports--;
  }
}
async function buildExport(audit, filters, format) {
  if (!["csv", "xlsx"].includes(format))
    throw Object.assign(Error("Formato inválido"), { status: 400 });
  const { before, items } = await audit.withExportSnapshot(async (before, list) => {
    const items = [];
    let total,
      bytes = 0;
    for (let page = 1; page <= MAX_RECORDS / 100; page++) {
      const result = await list({ ...filters, page, limit: 100 }, total);
      total = result.total;
      if (total > MAX_RECORDS)
        throw Object.assign(Error("Mais de 1000 registros. Reduza o período ou aplique filtros."), {
          status: 422,
        });
      for (const item of result.items) {
        bytes += Buffer.byteLength(JSON.stringify(item), "utf8");
        if (bytes > MAX_BYTES)
          throw Object.assign(Error("Arquivo grande demais. Reduza o período."), { status: 422 });
        items.push(item);
      }
      if (items.length >= total || result.items.length < 100) break;
    }
    if (items.length !== total) throw Error("Leitura de auditoria incompleta");
    return { before, items };
  });
  const rows = items.map(row);
  let buffer;
  if (format === "csv")
    buffer = Buffer.from(
      "\uFEFF" + [headings, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n"),
      "utf8",
    );
  else {
    const ExcelJS = require("exceljs"),
      book = new ExcelJS.Workbook(),
      sheet = book.addWorksheet("Auditoria");
    sheet.columns = headings.map((header, i) => ({
      header,
      key: String(i),
      width: [22, 28, 40, 15, 30, 12, 25, 24, 22, 35, 65, 24, 24, 60][i],
    }));
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: "A1", to: "N1" };
    rows.forEach((r) =>
      sheet.addRow(r.map((v) => (typeof v === "string" ? v.slice(0, 32767) : v))),
    );
    buffer = Buffer.from(await book.xlsx.writeBuffer());
  }
  if (buffer.length > 8 * 1024 * 1024)
    throw Object.assign(Error("Arquivo grande demais. Reduza o período."), { status: 422 });
  return {
    filename: "auditoria-" + before.slice(0, 10) + "." + format,
    content: buffer.toString("base64"),
    count: items.length,
  };
}
module.exports = { exportAudit, csvCell };
