import ExcelJS from "exceljs";
import { requireUser } from "@/server/auth/session";

/** Blank register with the columns the importer understands. */
export async function GET() {
  await requireUser("leases.manage");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Leases");
  ws.columns = [
    { header: "Company", width: 30 },
    { header: "Licence no", width: 16 },
    { header: "Name", width: 32 },
    { header: "Minerals", width: 26 },
    { header: "District", width: 18 },
    { header: "Area (ha)", width: 10 },
    { header: "Type", width: 22 },
    { header: "Status", width: 14 },
    { header: "Granted", width: 12 },
    { header: "Expires", width: 12 },
    { header: "Annual fee", width: 12 },
    { header: "Fee month", width: 10 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.addRow(["Zircon Mines", "ML-123/2021", "Shigar copper block", "Copper, Gold", "Shigar", 887, "mining_lease", "active", new Date("2021-03-01"), new Date("2031-02-28"), 250000, 7]);
  const buf = await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(buf as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="lease-register-template.xlsx"',
    },
  });
}
