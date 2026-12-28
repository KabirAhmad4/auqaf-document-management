import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { withRls } from "@/lib/prisma";
import { actorOf, rlsCtx, type SessionUser } from "@/lib/auth";
import { logAdmin, type Meta } from "@/lib/audit";
import { forbidden } from "@/lib/http";
import { fmtDateTime, fmtPlainDate } from "@/lib/time";
import { buildWhere, type DocQuery } from "./documents";

const STATUS_LABEL: Record<string, string> = {
  PENDING_REVIEW: "Pending Review", UNDER_REVIEW: "Under Review", APPROVED: "Approved",
  SIGNED: "Signed by Zonal Administrator", REJECTED: "Rejected", ARCHIVED: "Archived",
};

async function registerRows(user: SessionUser, q: DocQuery) {
  if (user.role !== "SUPER_ADMIN") throw forbidden();
  return withRls(rlsCtx(user), (tx) =>
    tx.document.findMany({
      where: buildWhere(user, q), orderBy: { createdAt: "asc" }, take: 20000,
      select: {
        documentNo: true, submissionRef: true, title: true, referenceNo: true, documentDate: true, department: true, officeLocation: true,
        status: true, createdAt: true, category: { select: { name: true } }, uploader: { select: { fullName: true, designation: true } },
        signings: { where: { revokedAt: null }, take: 1, orderBy: { signedAt: "desc" }, select: { signedAt: true, eventId: true } },
      },
    }),
  );
}

export async function exportExcel(user: SessionUser, q: DocQuery, meta: Meta): Promise<Buffer> {
  const rows = await registerRows(user, q);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Auqaf Rawalpindi DMS";
  wb.created = new Date();
  const ws = wb.addWorksheet("Document Register", { views: [{ state: "frozen", ySplit: 4 }] });
  ws.mergeCells("A1:N1");
  ws.getCell("A1").value = "AUQAF & RELIGIOUS AFFAIRS DEPARTMENT – RAWALPINDI ZONE";
  ws.getCell("A1").font = { bold: true, size: 14, color: { argb: "FF0B5D3B" } };
  ws.mergeCells("A2:N2");
  ws.getCell("A2").value = `Document Register — generated ${fmtDateTime(new Date())} (PKT) by ${user.fullName}`;
  const header = ["#", "Document ID", "Submission Ref", "Title", "Category", "Reference / Diary No", "Document Date", "Department", "Office / Location", "Uploaded By", "Uploaded (PKT)", "Status", "Signed (PKT)", "Signing Event"];
  ws.getRow(4).values = header;
  ws.getRow(4).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(4).eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B5D3B" } }));
  rows.forEach((r, i) =>
    ws.addRow([
      i + 1, r.documentNo, r.submissionRef, r.title, r.category?.name ?? "", r.referenceNo ?? "", r.documentDate ? fmtPlainDate(r.documentDate) : "",
      r.department ?? "", r.officeLocation ?? "", `${r.uploader.fullName} (${r.uploader.designation})`, fmtDateTime(r.createdAt),
      STATUS_LABEL[r.status], r.signings[0] ? fmtDateTime(r.signings[0].signedAt) : "", r.signings[0]?.eventId ?? "",
    ]),
  );
  [5, 18, 18, 45, 18, 20, 14, 18, 18, 30, 22, 26, 22, 18].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  await withRls(rlsCtx(user), (tx) => logAdmin(tx, "EXPORT_EXCEL", actorOf(user), null, { rows: rows.length, filters: q as never }, meta));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function exportPdf(user: SessionUser, q: DocQuery, meta: Meta): Promise<Buffer> {
  const rows = await registerRows(user, q);
  const pdf = await PDFDocument.create();
  pdf.setTitle("Auqaf Rawalpindi – Document Register");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let logo: Awaited<ReturnType<typeof pdf.embedPng>> | null = null;
  try {
    logo = await pdf.embedPng(await readFile(join(process.cwd(), "public", "auqaf-logo.png")));
  } catch {
    logo = null;
  }
  const green = rgb(0.043, 0.365, 0.231);
  const W = 842, H = 595; // A4 landscape
  const cols = [{ h: "#", w: 24 }, { h: "Document ID", w: 90 }, { h: "Title", w: 210 }, { h: "Category", w: 80 }, { h: "Ref / Diary No", w: 80 }, { h: "Uploaded By", w: 100 }, { h: "Uploaded (PKT)", w: 95 }, { h: "Status", w: 105 }];
  const clean = (s: string) => s.replace(/[^\x20-\x7E]/g, "?"); // WinAnsi-safe
  const fit = (s: string, w: number, f = font, size = 8) => {
    let t = clean(s);
    while (t.length > 1 && f.widthOfTextAtSize(t, size) > w - 4) t = t.slice(0, -2);
    return t;
  };

  let page = pdf.addPage([W, H]);
  let y = 0;
  let pageNo = 0;
  const newPage = (first: boolean) => {
    if (!first) page = pdf.addPage([W, H]);
    pageNo++;
    let top = H - 40;
    if (logo) {
      const s = 46 / logo.height;
      page.drawImage(logo, { x: 30, y: top - 38, width: logo.width * s, height: 46 });
    }
    page.drawText("AUQAF & RELIGIOUS AFFAIRS DEPARTMENT - RAWALPINDI ZONE", { x: 90, y: top, size: 13, font: bold, color: green });
    page.drawText("Digital Document Management System - Document Register", { x: 90, y: top - 16, size: 10, font });
    page.drawText(clean(`Generated ${fmtDateTime(new Date())} (PKT) by ${user.fullName}  |  Records: ${rows.length}  |  Page ${pageNo}`), { x: 90, y: top - 30, size: 8, font, color: rgb(0.3, 0.3, 0.3) });
    top -= 56;
    page.drawRectangle({ x: 30, y: top - 4, width: W - 60, height: 16, color: green });
    let x = 32;
    for (const c of cols) {
      page.drawText(c.h, { x, y: top, size: 8, font: bold, color: rgb(1, 1, 1) });
      x += c.w;
    }
    y = top - 16;
  };
  newPage(true);
  rows.forEach((r, i) => {
    if (y < 40) newPage(false);
    if (i % 2 === 0) page.drawRectangle({ x: 30, y: y - 4, width: W - 60, height: 14, color: rgb(0.95, 0.97, 0.95) });
    const vals = [String(i + 1), r.documentNo, r.title, r.category?.name ?? "", r.referenceNo ?? "", r.uploader.fullName, fmtDateTime(r.createdAt), STATUS_LABEL[r.status]];
    let x = 32;
    vals.forEach((v, j) => {
      page.drawText(fit(v, cols[j].w), { x, y, size: 8, font });
      x += cols[j].w;
    });
    y -= 14;
  });
  await withRls(rlsCtx(user), (tx) => logAdmin(tx, "EXPORT_PDF", actorOf(user), null, { rows: rows.length, filters: q as never }, meta));
  return Buffer.from(await pdf.save());
}
